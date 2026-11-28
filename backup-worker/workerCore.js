'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');

const WORKER_ID = 'dymonite-library-backup-worker';
const WORKER_VERSION = '1.0.0';
const FORMAT = Buffer.from('DYMBKP01');
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const HEADER_BYTES = FORMAT.length + NONCE_BYTES;
const FILE_PATTERN = /^dymonite-([0-9a-f-]{36})\.backup\.enc$/i;

class BackupError extends Error {
    constructor(code, safeMessage) {
        super(safeMessage);
        this.name = 'BackupError';
        this.code = code;
    }
}

function fail(code, message) {
    throw new BackupError(code, message);
}

function requireConfig(config) {
    const required = [
        ['database.id', config.database?.id],
        ['database.expectedHost', config.database?.expectedHost],
        ['database.expectedPort', config.database?.expectedPort],
        ['database.expectedName', config.database?.expectedName],
        ['database.caFile', config.database?.caFile],
        ['storage.root', config.storage?.root],
        ['storage.expectedVolumeId', config.storage?.expectedVolumeId],
        ['storage.directory', config.storage?.directory],
        ['paths.pgBinDir', config.paths?.pgBinDir],
        ['paths.stagingDirectory', config.paths?.stagingDirectory],
        ['paths.keyFile', config.paths?.keyFile],
        ['paths.recoveryFile', config.paths?.recoveryFile],
        ['paths.lockFile', config.paths?.lockFile],
        ['paths.logFile', config.paths?.logFile],
        ['scheduleTime', config.scheduleTime]
    ];
    const missing = required.filter(([, value]) => typeof value !== 'string' || !value.trim());
    if (missing.length) fail('CONFIG_MISSING', `Required backup configuration is missing: ${missing.map(([name]) => name).join(', ')}`);
    if (!Number.isInteger(config.retentionDays) || config.retentionDays < 1 || config.retentionDays > 3650) {
        fail('CONFIG_RETENTION', 'Retention days must be an integer from 1 through 3650.');
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(config.database.id)
        || !/^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(config.database.expectedHost)
        || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/.test(config.database.expectedName)
        || !/^\d{1,5}$/.test(String(config.database.expectedPort))
        || Number(config.database.expectedPort) < 1 || Number(config.database.expectedPort) > 65535) {
        fail('CONFIG_DATABASE_IDENTITY', 'Database identity must use a non-secret label, host, port, and database name.');
    }
    if (!path.isAbsolute(config.storage.root) || !path.isAbsolute(config.storage.directory)
        || !path.isAbsolute(config.database.caFile)
        || !path.isAbsolute(config.paths.pgBinDir) || !path.isAbsolute(config.paths.stagingDirectory)
        || !path.isAbsolute(config.paths.keyFile) || !path.isAbsolute(config.paths.recoveryFile)
        || !path.isAbsolute(config.paths.lockFile) || !path.isAbsolute(config.paths.logFile)) {
        fail('CONFIG_PATH', 'Backup paths must be absolute Windows paths.');
    }
    if (process.platform === 'win32') {
        for (const value of [config.storage.root, config.storage.directory, config.paths.pgBinDir,
            config.paths.stagingDirectory, config.paths.keyFile, config.paths.recoveryFile,
            config.paths.lockFile, config.paths.logFile]) {
            if (!path.win32.isAbsolute(value)) fail('CONFIG_PATH', 'Backup paths must be absolute Windows paths.');
        }
        const stagingLower = path.resolve(config.paths.stagingDirectory).toLowerCase();
        const tempLower = path.resolve(os.tmpdir()).toLowerCase();
        if (isWithin(tempLower, stagingLower) || stagingLower.includes('\\windows\\temp')) {
            fail('CONFIG_STAGING', 'Plaintext staging cannot use the Windows temporary directory.');
        }
    }
    const root = path.resolve(config.storage.root);
    const destination = path.resolve(config.storage.directory);
    if (!isWithin(root, destination)) fail('CONFIG_DESTINATION', 'Backup directory must be inside the configured destination volume.');
    if (path.resolve(config.paths.stagingDirectory).toLowerCase() === destination.toLowerCase()
        || isWithin(destination, path.resolve(config.paths.stagingDirectory))) {
        fail('CONFIG_STAGING', 'Plaintext staging must be outside the backup destination.');
    }
    if (config.scheduleTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(config.scheduleTime)) {
        fail('CONFIG_SCHEDULE', 'Schedule time must use 24-hour HH:mm format.');
    }
    if (config.subprocessTimeoutMs !== undefined
        && (!Number.isInteger(config.subprocessTimeoutMs) || config.subprocessTimeoutMs < 1000 || config.subprocessTimeoutMs > 3600000)) {
        fail('CONFIG_TIMEOUT', 'Subprocess timeout must be from 1,000 through 3,600,000 milliseconds.');
    }
    return config;
}

function isWithin(parent, candidate) {
    const relative = path.relative(parent, candidate);
    return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function resolveDatabaseConfig(env, expected) {
    let connection;
    if (String(env.DATABASE_URL || '').trim()) {
        let url;
        try { url = new URL(env.DATABASE_URL); } catch { fail('DATABASE_CONFIG', 'DATABASE_URL is invalid.'); }
        if (!['postgres:', 'postgresql:'].includes(url.protocol)) fail('DATABASE_CONFIG', 'DATABASE_URL must use PostgreSQL.');
        connection = {
            host: url.hostname,
            port: url.port || '5432',
            user: decodeURIComponent(url.username),
            password: decodeURIComponent(url.password),
            database: decodeURIComponent(url.pathname.replace(/^\/+/, '')),
            sslMode: url.searchParams.get('sslmode') || undefined
        };
    } else {
        connection = {
            host: env.DB_HOST,
            port: env.DB_PORT || '5432',
            user: env.DB_USER,
            password: env.DB_PASSWORD,
            database: env.DB_NAME,
            sslMode: env.PGSSLMODE
        };
    }
    const missing = ['host', 'port', 'user', 'password', 'database'].filter(key => !String(connection[key] || '').trim());
    if (missing.length) fail('DATABASE_CONFIG', 'PostgreSQL connection configuration is incomplete.');
    if (connection.host.toLowerCase().replace(/\.$/, '') !== expected.expectedHost.toLowerCase().replace(/\.$/, '')
        || String(connection.port) !== String(expected.expectedPort)
        || connection.database !== expected.expectedName) {
        fail('DATABASE_TARGET', 'Configured database does not match the pinned backup target.');
    }
    return connection;
}

function databaseEnvironment(env, connection, expected) {
    const childEnv = {};
    for (const name of ['PATH', 'SystemRoot', 'WINDIR', 'TEMP', 'TMP']) {
        if (env[name]) childEnv[name] = env[name];
    }
    childEnv.PGPASSWORD = connection.password;
    // Verify both TLS encryption and the certificate hostname against the pinned endpoint.
    childEnv.PGSSLMODE = 'verify-full';
    childEnv.PGSSLROOTCERT = expected.caFile;
    return childEnv;
}

function sha256(data) {
    return crypto.createHash('sha256').update(data).digest('hex');
}

function manifestHmac(manifest, key) {
    const unsigned = { ...manifest };
    delete unsigned.manifestHmac;
    return crypto.createHmac('sha256', key).update(JSON.stringify(unsigned)).digest('hex');
}

function equalHex(left, right) {
    if (typeof left !== 'string' || typeof right !== 'string' || !/^[a-f0-9]{64}$/i.test(left) || !/^[a-f0-9]{64}$/i.test(right)) return false;
    return crypto.timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

async function hashFile(filePath, fsPromises = fs.promises) {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    for await (const chunk of stream) hash.update(chunk);
    return hash.digest('hex');
}

function encryptBuffer(plaintext, key, nonce = crypto.randomBytes(NONCE_BYTES)) {
    if (!Buffer.isBuffer(key) || key.length !== 32) fail('KEY_INVALID', 'Backup encryption key is unavailable or invalid.');
    if (!Buffer.isBuffer(nonce) || nonce.length !== NONCE_BYTES) fail('NONCE_INVALID', 'Backup nonce is invalid.');
    const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return Buffer.concat([FORMAT, nonce, ciphertext, cipher.getAuthTag()]);
}

function decryptBuffer(envelope, key) {
    if (!Buffer.isBuffer(key) || key.length !== 32 || envelope.length < HEADER_BYTES + TAG_BYTES
        || !envelope.subarray(0, FORMAT.length).equals(FORMAT)) {
        fail('ENCRYPTED_FORMAT', 'Encrypted backup format is invalid.');
    }
    try {
        const nonce = envelope.subarray(FORMAT.length, HEADER_BYTES);
        const tag = envelope.subarray(envelope.length - TAG_BYTES);
        const ciphertext = envelope.subarray(HEADER_BYTES, envelope.length - TAG_BYTES);
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, nonce);
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
        fail('ENCRYPTED_AUTH', 'Encrypted backup authentication failed.');
    }
}

async function encryptFile(inputPath, outputPath, key, { reserved = false } = {}) {
    if (!Buffer.isBuffer(key) || key.length !== 32) fail('KEY_INVALID', 'Backup encryption key is unavailable or invalid.');
    const nonce = crypto.randomBytes(NONCE_BYTES);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
    const output = fs.createWriteStream(outputPath, { flags: reserved ? 'r+' : 'wx', mode: 0o600 });
    output.write(Buffer.concat([FORMAT, nonce]));
    await pipeline(fs.createReadStream(inputPath), cipher, output);
    await fs.promises.appendFile(outputPath, cipher.getAuthTag(), { mode: 0o600 });
}

async function verifyEncryptedFile(encryptedPath, key, expectedArchiveHash, expectedArchiveSize) {
    const fileHandle = await fs.promises.open(encryptedPath, 'r');
    try {
        const stat = await fileHandle.stat();
        if (stat.size < HEADER_BYTES + TAG_BYTES) fail('ENCRYPTED_FORMAT', 'Encrypted backup format is invalid.');
        const header = Buffer.alloc(HEADER_BYTES);
        const tag = Buffer.alloc(TAG_BYTES);
        await fileHandle.read(header, 0, header.length, 0);
        await fileHandle.read(tag, 0, tag.length, stat.size - TAG_BYTES);
        if (!header.subarray(0, FORMAT.length).equals(FORMAT)) fail('ENCRYPTED_FORMAT', 'Encrypted backup format is invalid.');
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, header.subarray(FORMAT.length));
        decipher.setAuthTag(tag);
        const plaintextHash = crypto.createHash('sha256');
        let plaintextSize = 0;
        const verifier = new Transform({
            transform(chunk, encoding, callback) {
                plaintextSize += chunk.length;
                plaintextHash.update(chunk);
                callback(null, chunk);
            }
        });
        // The sink consumes decrypted chunks without writing plaintext to disk.
        const sink = new Transform({ transform(_chunk, _encoding, callback) { callback(); } });
        await pipeline(
            fs.createReadStream(encryptedPath, { start: HEADER_BYTES, end: stat.size - TAG_BYTES - 1 }),
            decipher,
            verifier,
            sink
        );
        const archiveSha256 = plaintextHash.digest('hex');
        if (archiveSha256 !== expectedArchiveHash || plaintextSize !== expectedArchiveSize) {
            fail('ENCRYPTED_VERIFY', 'Encrypted backup verification did not match the source archive.');
        }
        return { encryptedSize: stat.size, encryptedHash: await hashFile(encryptedPath) };
    } catch (error) {
        if (error instanceof BackupError) throw error;
        fail('ENCRYPTED_AUTH', 'Encrypted backup authentication failed.');
    } finally {
        await fileHandle.close();
    }
}

function safeErrorCode(error) {
    return typeof error?.code === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.code) ? error.code : 'UNEXPECTED_ERROR';
}

async function writeLog(logFile, event, logger = fs.promises) {
    const record = {
        timestamp: new Date().toISOString(),
        worker: WORKER_ID,
        version: WORKER_VERSION,
        event: event.event,
        outcome: event.outcome,
        backupId: event.backupId || null,
        durationMs: event.durationMs ?? null,
        validation: event.validation || null,
        cleanup: event.cleanup || null,
        retention: event.retention || null,
        errorCode: event.errorCode || null
    };
    await logger.mkdir(path.dirname(logFile), { recursive: true });
    await logger.appendFile(logFile, `${JSON.stringify(record)}\n`, { encoding: 'utf8', mode: 0o600 });
}

async function acquireLock(lockFile, fsPromises = fs.promises) {
    await fsPromises.mkdir(path.dirname(lockFile), { recursive: true });
    let handle;
    try { handle = await fsPromises.open(lockFile, 'wx', 0o600); }
    catch (error) {
        if (error.code === 'EEXIST') fail('WORKER_LOCKED', 'Another backup may be running; the worker lock already exists.');
        throw error;
    }
    let stat;
    try {
        stat = await handle.stat();
        await handle.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }));
    } catch (error) {
        await handle.close().catch(() => {});
        const current = await fsPromises.lstat(lockFile).catch(() => null);
        if (stat && current && current.dev === stat.dev && current.ino === stat.ino) {
            await fsPromises.unlink(lockFile).catch(() => {});
        }
        throw error;
    }
    return async () => {
        await handle.close();
        try {
            const current = await fsPromises.lstat(lockFile);
            if (current.dev === stat.dev && current.ino === stat.ino) await fsPromises.unlink(lockFile);
        } catch (error) { if (error.code !== 'ENOENT') throw error; }
    };
}

async function verifyDestination(config, getVolumeIdentity, fsPromises = fs.promises) {
    const root = path.resolve(config.storage.root);
    const directory = path.resolve(config.storage.directory);
    if (!isWithin(root, directory)) fail('DESTINATION_PATH', 'Configured backup directory is outside the approved destination.');
    let volume;
    try { volume = await getVolumeIdentity(root); }
    catch { fail('DESTINATION_IDENTITY', 'Backup destination is missing or could not be verified.'); }
    if (!volume || volume.ready !== true || !volume.id || !volume.root
        || volume.root.toLowerCase() !== root.toLowerCase()
        || volume.id !== config.storage.expectedVolumeId) {
        fail('DESTINATION_IDENTITY', 'Backup destination is missing or does not match the configured volume identity.');
    }
    await fsPromises.mkdir(directory, { recursive: true });
    const resolved = await fsPromises.realpath(directory);
    if (!isWithin(root, resolved)) fail('DESTINATION_PATH', 'Resolved backup directory is outside the approved destination.');
    return resolved;
}

async function publishNoOverwrite(source, destination, fsPromises = fs.promises) {
    // Hard-link publication is atomic and fails if the destination already exists.
    // It intentionally fails closed on filesystems that do not support hard links.
    await fsPromises.link(source, destination);
}

async function removeOwnedDirectory(directory, identity, ownedFiles, fsPromises = fs.promises) {
    if (!directory || !identity) return false;
    const current = await fsPromises.lstat(directory).catch(() => null);
    if (!current || !current.isDirectory() || current.isSymbolicLink()
        || current.dev !== identity.dev || current.ino !== identity.ino) return false;
    const ownedByName = new Map(ownedFiles.filter(item => item.identity).map(item => [item.name, item.identity]));
    for (const name of await fsPromises.readdir(directory)) {
        const expected = ownedByName.get(name);
        if (!expected) return false;
        const filePath = path.join(directory, name);
        const file = await fsPromises.lstat(filePath);
        if (!file.isFile() || file.isSymbolicLink() || file.dev !== expected.dev || file.ino !== expected.ino) return false;
        await fsPromises.unlink(filePath);
    }
    await fsPromises.rmdir(directory);
    return true;
}

async function runRetention({ directory, retentionDays, key, pgRestorePath, execFileAsync, fsPromises = fs.promises, now = Date.now() }) {
    const names = await fsPromises.readdir(directory);
    const manifests = names.filter(name => name.endsWith('.manifest.json'));
    const valid = [];
    for (const name of manifests) {
        const manifestPath = path.join(directory, name);
        try {
            const manifestBytes = await fsPromises.readFile(manifestPath);
            const manifest = JSON.parse(manifestBytes.toString('utf8'));
            const match = typeof manifest.encryptedFileName === 'string' && FILE_PATTERN.exec(manifest.encryptedFileName);
            if (manifest.worker !== WORKER_ID || manifest.validationStatus !== 'pg_restore_list_passed'
                || !match || match[1] !== manifest.backupId || name !== `${manifest.backupId}.manifest.json`
                || manifest.archiveFormat !== 'postgresql-custom'
                || manifest.encryption?.algorithm !== 'AES-256-GCM'
                || manifest.encryption?.formatVersion !== 1
                || !Number.isInteger(manifest.archiveSize) || manifest.archiveSize <= 0
                || !Number.isInteger(manifest.encryptedFileSize) || manifest.encryptedFileSize <= 0
                || !/^[a-f0-9]{64}$/i.test(manifest.archiveSha256 || '')
                || !/^[a-f0-9]{64}$/i.test(manifest.encryptedSha256 || '')
                || !equalHex(manifest.manifestHmac, manifestHmac(manifest, key))
                || !manifest.databaseIdentity?.id || !manifest.databaseIdentity?.host || !manifest.databaseIdentity?.database
                || !Number.isFinite(Date.parse(manifest.timestamp))) continue;
            const encryptedPath = path.join(directory, manifest.encryptedFileName);
            const encryptedStat = await fsPromises.lstat(encryptedPath);
            const manifestStat = await fsPromises.lstat(manifestPath);
            if (!encryptedStat.isFile() || encryptedStat.isSymbolicLink()
                || !manifestStat.isFile() || manifestStat.isSymbolicLink()) continue;
            const encryptedHash = await hashFile(encryptedPath);
            if (encryptedHash !== manifest.encryptedSha256 || encryptedStat.size !== manifest.encryptedFileSize) continue;
            await verifyEncryptedFile(encryptedPath, key, manifest.archiveSha256, manifest.archiveSize);
            valid.push({
                manifest, manifestPath, encryptedPath, timestamp: Date.parse(manifest.timestamp),
                manifestSha256: sha256(manifestBytes),
                encryptedIdentity: { dev: encryptedStat.dev, ino: encryptedStat.ino },
                manifestIdentity: { dev: manifestStat.dev, ino: manifestStat.ino }
            });
        } catch { /* Unknown, malformed, or unauthenticated files are never deleted. */ }
    }
    valid.sort((a, b) => b.timestamp - a.timestamp);
    if (valid.length <= 1) return { deleted: 0, preservedLastGood: true };
    const cutoff = now - retentionDays * 24 * 60 * 60 * 1000;
    const lastGood = valid[0];
    let deleted = 0;
    for (const item of valid) {
        if (item === lastGood || item.timestamp >= cutoff) continue;
        const currentEncrypted = await fsPromises.lstat(item.encryptedPath).catch(() => null);
        const currentManifest = await fsPromises.lstat(item.manifestPath).catch(() => null);
        const currentManifestBytes = currentManifest
            ? await fsPromises.readFile(item.manifestPath).catch(() => null)
            : null;
        if (!currentEncrypted || !currentManifest || currentEncrypted.isSymbolicLink() || currentManifest.isSymbolicLink()
            || currentEncrypted.dev !== item.encryptedIdentity.dev || currentEncrypted.ino !== item.encryptedIdentity.ino
            || currentManifest.dev !== item.manifestIdentity.dev || currentManifest.ino !== item.manifestIdentity.ino
            || !currentManifestBytes || sha256(currentManifestBytes) !== item.manifestSha256
            || await hashFile(item.encryptedPath) !== item.manifest.encryptedSha256) continue;
        await fsPromises.unlink(item.encryptedPath);
        await fsPromises.unlink(item.manifestPath);
        deleted += 1;
    }
    return { deleted, preservedLastGood: true };
}

async function runBackup({ config, env = process.env, deps, now = () => new Date() }) {
    requireConfig(config);
    const started = now();
    let backupId;
    let tempDirectory;
    let encryptedTempDirectory;
    let tempDirectoryIdentity;
    let encryptedTempDirectoryIdentity;
    let archiveIdentity;
    let encryptedStageIdentity;
    let manifestStageIdentity;
    let publishedPath;
    let publishedManifest;
    let publishedPathIdentity;
    let publishedManifestIdentity;
    let publishedPathCreated = false;
    let publishedManifestCreated = false;
    let fullyPublished = false;
    let cleanup = 'not_needed';
    let validation = 'not_started';
    let retention = 'not_run';
    let lockRelease;
    let encryptionKey;
    let outcome = 'failure';
    let errorCode = null;
    const duration = () => Math.max(0, now().getTime() - started.getTime());

    await writeLog(config.paths.logFile, { event: 'backup_start', outcome: 'started' });
    try {
        lockRelease = await acquireLock(config.paths.lockFile, deps.fsPromises);
        const connection = resolveDatabaseConfig(env, config.database);
        const destination = await verifyDestination(config, deps.getVolumeIdentity, deps.fsPromises);
        const tools = deps.getTools(config.paths.pgBinDir);
        for (const executable of Object.values(tools)) await deps.fsPromises.access(executable);
        await deps.fsPromises.access(config.database.caFile);
        await deps.fsPromises.mkdir(config.paths.stagingDirectory, { recursive: true });
        const stageRealPath = await deps.fsPromises.realpath(config.paths.stagingDirectory);
        if (path.resolve(stageRealPath).toLowerCase() !== path.resolve(config.paths.stagingDirectory).toLowerCase()) {
            fail('STAGING_PATH', 'Plaintext staging directory cannot be a link or redirected path.');
        }
        if (isWithin(destination, stageRealPath)) fail('STAGING_PATH', 'Plaintext staging must be outside the backup destination.');
        tempDirectory = await deps.fsPromises.mkdtemp(path.join(stageRealPath, 'dymonite-backup-'));
        tempDirectoryIdentity = await deps.fsPromises.lstat(tempDirectory);
        const archivePath = path.join(tempDirectory, 'archive.dump');
        encryptedTempDirectory = await deps.fsPromises.mkdtemp(path.join(destination, '.dymonite-publish-'));
        encryptedTempDirectoryIdentity = await deps.fsPromises.lstat(encryptedTempDirectory);
        const encryptedStage = path.join(encryptedTempDirectory, 'archive.dymenc');
        const archiveReservation = await deps.fsPromises.open(archivePath, 'wx', 0o600);
        archiveIdentity = await archiveReservation.stat();
        await archiveReservation.close();
        const encryptedReservation = await deps.fsPromises.open(encryptedStage, 'wx', 0o600);
        encryptedStageIdentity = await encryptedReservation.stat();
        await encryptedReservation.close();
        encryptionKey = await deps.getEncryptionKey(config.paths.keyFile);
        if (!Buffer.isBuffer(encryptionKey) || encryptionKey.length !== 32) fail('KEY_INVALID', 'Protected backup encryption key is unavailable.');

        const identity = await deps.queryIdentity({
            tools, connection, expected: config.database,
            env: databaseEnvironment(env, connection, config.database)
        });
        if (!identity || identity.database !== config.database.expectedName
            || String(identity.host || '').toLowerCase().replace(/\.$/, '')
                !== config.database.expectedHost.toLowerCase().replace(/\.$/, '')
            || (identity.databaseId && identity.databaseId !== config.database.id)) {
            fail('DATABASE_IDENTITY', 'Connected database identity does not match the configured production target.');
        }

        const childEnv = databaseEnvironment(env, connection, config.database);
        await deps.execFileAsync(tools.pgDump, [
            '-h', connection.host, '-p', connection.port, '-U', connection.user, '-d', connection.database,
            '-F', 'c', '-b', '-f', archivePath
        ], { env: childEnv, windowsHide: true, timeout: config.subprocessTimeoutMs || 120000 });
        const archiveStat = await deps.fsPromises.stat(archivePath);
        const archiveCurrentIdentity = await deps.fsPromises.lstat(archivePath);
        if (!archiveStat.isFile() || archiveStat.size <= 0) fail('ARCHIVE_EMPTY', 'PostgreSQL archive is missing or empty.');
        if (archiveCurrentIdentity.dev !== archiveIdentity.dev || archiveCurrentIdentity.ino !== archiveIdentity.ino
            || archiveCurrentIdentity.isSymbolicLink()) fail('ARCHIVE_IDENTITY', 'PostgreSQL archive file identity changed during creation.');
        const archiveHashBeforeValidation = await hashFile(archivePath);
        await deps.execFileAsync(tools.pgRestore, ['--list', archivePath], {
            env: childEnv, windowsHide: true, timeout: config.subprocessTimeoutMs || 120000
        });
        validation = 'pg_restore_list_passed';
        const archiveSha256 = await hashFile(archivePath);
        const validatedArchiveIdentity = await deps.fsPromises.lstat(archivePath);
        if (validatedArchiveIdentity.dev !== archiveIdentity.dev || validatedArchiveIdentity.ino !== archiveIdentity.ino
            || validatedArchiveIdentity.isSymbolicLink() || archiveSha256 !== archiveHashBeforeValidation) {
            fail('ARCHIVE_IDENTITY', 'Archive changed during validation.');
        }
        await deps.encryptFile(archivePath, encryptedStage, encryptionKey, { reserved: true });
        const encryptedCurrentIdentity = await deps.fsPromises.lstat(encryptedStage);
        if (!encryptedCurrentIdentity?.isFile() || encryptedCurrentIdentity.isSymbolicLink()
            || encryptedCurrentIdentity.dev !== encryptedStageIdentity.dev
            || encryptedCurrentIdentity.ino !== encryptedStageIdentity.ino) {
            fail('ENCRYPTED_FILE', 'Encrypted backup file was not created safely.');
        }
        const encryptedHandle = await deps.fsPromises.open(encryptedStage, 'r+');
        await encryptedHandle.sync();
        await encryptedHandle.close();
        const encrypted = await deps.verifyEncryptedFile(encryptedStage, encryptionKey, archiveSha256, archiveStat.size);
        backupId = crypto.randomUUID();
        const timestamp = now().toISOString();
        const encryptedFileName = `dymonite-${backupId}.backup.enc`;
        const manifestName = `${backupId}.manifest.json`;
        const manifest = {
            worker: WORKER_ID,
            workerVersion: WORKER_VERSION,
            backupId,
            timestamp,
            databaseIdentity: {
                id: config.database.id,
                host: connection.host,
                port: connection.port,
                database: connection.database
            },
            archiveFormat: 'postgresql-custom',
            encryptedFileName,
            archiveSize: archiveStat.size,
            encryptedFileSize: encrypted.encryptedSize,
            archiveSha256,
            encryptedSha256: encrypted.encryptedHash,
            encryption: { algorithm: 'AES-256-GCM', formatVersion: 1 },
            validationStatus: validation
        };
        manifest.manifestHmac = manifestHmac(manifest, encryptionKey);
        const manifestStage = path.join(encryptedTempDirectory, 'manifest.json');
        const manifestHandle = await deps.fsPromises.open(manifestStage, 'wx', 0o600);
        manifestStageIdentity = await manifestHandle.stat();
        try {
            await manifestHandle.writeFile(JSON.stringify(manifest, null, 2));
            await manifestHandle.sync();
        } finally { await manifestHandle.close(); }

        const verifiedDestination = await verifyDestination(config, deps.getVolumeIdentity, deps.fsPromises);
        if (verifiedDestination.toLowerCase() !== destination.toLowerCase()) {
            fail('DESTINATION_IDENTITY', 'Backup destination changed during the operation.');
        }
        publishedPath = path.join(destination, encryptedFileName);
        await deps.publish(encryptedStage, publishedPath);
        publishedPathCreated = true;
        publishedPathIdentity = await deps.fsPromises.lstat(publishedPath);
        publishedManifest = path.join(destination, manifestName);
        await deps.publish(manifestStage, publishedManifest);
        publishedManifestCreated = true;
        publishedManifestIdentity = await deps.fsPromises.lstat(publishedManifest);
        fullyPublished = true;
        const retentionDestination = await verifyDestination(config, deps.getVolumeIdentity, deps.fsPromises);
        if (retentionDestination.toLowerCase() !== destination.toLowerCase()) {
            fail('DESTINATION_IDENTITY', 'Backup destination changed during the operation.');
        }
        retention = await deps.runRetention({
            directory: destination,
            retentionDays: config.retentionDays,
            key: encryptionKey,
            pgRestorePath: tools.pgRestore,
            execFileAsync: deps.execFileAsync,
            fsPromises: deps.fsPromises,
            now: now().getTime()
        });
        outcome = 'success';
        return { backupId, archiveFormat: manifest.archiveFormat, encryptedFileName, manifestName, retention };
    } catch (error) {
        errorCode = safeErrorCode(error);
        // Only remove final paths created by this operation. Never touch an existing destination.
        if (!fullyPublished) {
            let stillSameVolume = false;
            try {
                const currentVolume = await deps.getVolumeIdentity(config.storage.root);
                stillSameVolume = currentVolume?.ready === true
                    && currentVolume.id === config.storage.expectedVolumeId
                    && currentVolume.root.toLowerCase() === path.resolve(config.storage.root).toLowerCase();
            } catch { /* If the volume cannot be verified, leave paths untouched. */ }
            if (stillSameVolume && publishedManifestCreated) {
                const current = await deps.fsPromises.lstat(publishedManifest).catch(() => null);
                if (current && current.dev === publishedManifestIdentity?.dev && current.ino === publishedManifestIdentity?.ino) {
                    await deps.fsPromises.unlink(publishedManifest).catch(() => {});
                }
            }
            if (stillSameVolume && publishedPathCreated) {
                const current = await deps.fsPromises.lstat(publishedPath).catch(() => null);
                if (current && current.dev === publishedPathIdentity?.dev && current.ino === publishedPathIdentity?.ino) {
                    await deps.fsPromises.unlink(publishedPath).catch(() => {});
                }
            }
        }
        throw error;
    } finally {
        if (tempDirectory) {
            try {
                if (!await removeOwnedDirectory(tempDirectory, tempDirectoryIdentity,
                    [{ name: 'archive.dump', identity: archiveIdentity }], deps.fsPromises)) throw new Error('staging identity changed');
                cleanup = 'complete';
            }
            catch { cleanup = 'failed'; }
        }
        if (encryptedTempDirectory) {
            try {
                const currentVolume = await deps.getVolumeIdentity(config.storage.root);
                const stillSameVolume = currentVolume?.ready === true
                    && currentVolume.id === config.storage.expectedVolumeId
                    && currentVolume.root.toLowerCase() === path.resolve(config.storage.root).toLowerCase();
                if (!stillSameVolume || !await removeOwnedDirectory(encryptedTempDirectory, encryptedTempDirectoryIdentity, [
                    { name: 'archive.dymenc', identity: encryptedStageIdentity },
                    { name: 'manifest.json', identity: manifestStageIdentity }
                ], deps.fsPromises)) {
                    throw new Error('destination staging identity changed');
                }
            }
            catch { cleanup = 'failed'; }
        }
        if (encryptionKey) encryptionKey.fill(0);
        if (lockRelease) {
            try { await lockRelease(); }
            catch { cleanup = 'failed'; }
        }
        if (cleanup === 'failed' && outcome === 'success') {
            outcome = 'failure';
            errorCode = 'CLEANUP_FAILED';
        }
        try {
            await writeLog(config.paths.logFile, {
            event: outcome === 'success' ? 'backup_complete' : 'backup_failure',
            outcome,
            backupId,
            durationMs: duration(),
            validation,
            cleanup,
            retention,
            errorCode
            });
        } catch {
            if (outcome === 'success') {
                outcome = 'failure';
                errorCode = 'LOG_WRITE_FAILED';
                fail('LOG_WRITE_FAILED', 'Backup completed, but its completion record could not be written. Inspect the destination before retrying.');
            }
        }
        if (cleanup === 'failed' && outcome === 'failure' && !errorCode) {
            errorCode = 'CLEANUP_FAILED';
        }
        if (cleanup === 'failed' && errorCode === 'CLEANUP_FAILED') {
            fail('CLEANUP_FAILED', 'Backup files were validated, but temporary cleanup failed. Inspect the worker log before retrying.');
        }
    }
}

module.exports = {
    BackupError,
    WORKER_ID,
    WORKER_VERSION,
    acquireLock,
    databaseEnvironment,
    decryptBuffer,
    encryptBuffer,
    encryptFile,
    hashFile,
    isWithin,
    manifestHmac,
    publishNoOverwrite,
    requireConfig,
    resolveDatabaseConfig,
    runBackup,
    runRetention,
    safeErrorCode,
    sha256,
    verifyDestination,
    verifyEncryptedFile,
    writeLog
};
