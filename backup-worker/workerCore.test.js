'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const {
    WORKER_ID,
    acquireLock,
    databaseEnvironment,
    decryptBuffer,
    encryptBuffer,
    hashFile,
    publishNoOverwrite,
    requireConfig,
    resolveDatabaseConfig,
    runBackup,
    runRetention,
    verifyDestination,
    verifyEncryptedFile,
    writeLog
} = require('./workerCore');
const {
    createRecoveryEnvelope,
    getProtectedKey,
    initializeKey,
    recoverKey,
    unwrapRecoveryEnvelope
} = require('./keyManagement');

const root = path.join(__dirname, `.test-fixtures-${process.pid}`);
let fixture;

beforeAll(async () => fs.promises.mkdir(root, { recursive: true }));
beforeEach(async () => {
    fixture = path.join(root, crypto.randomUUID());
    await fs.promises.mkdir(fixture, { recursive: true });
});
afterEach(async () => fs.promises.rm(fixture, { recursive: true, force: true }));
afterAll(async () => fs.promises.rm(root, { recursive: true, force: true }));

function validConfig() {
    return {
        database: {
            id: 'supabase-production-project-ref', expectedHost: 'db.project-ref.supabase.co', expectedPort: '5432',
            expectedName: 'postgres', caFile: path.join(fixture, 'test-ca.crt')
        },
        storage: { root: path.join(fixture, 'volume'), expectedVolumeId: 'volume-id-123', directory: path.join(fixture, 'volume', 'backups') },
        paths: {
            pgBinDir: path.join(fixture, 'pgbin'),
            stagingDirectory: path.join(fixture, 'private-stage'),
            keyFile: path.join(fixture, 'key.dpapi'),
            recoveryFile: path.join(fixture, 'key.recovery.json'),
            lockFile: path.join(fixture, 'worker.lock'),
            logFile: path.join(fixture, 'worker.jsonl')
        },
        retentionDays: 14,
        scheduleTime: '02:00'
    };
}

const dbEnv = {
    DATABASE_URL: 'postgresql://worker:nonsecret-test-value@db.project-ref.supabase.co:5432/postgres?sslmode=require',
    DB_HOST: 'ignored-host', DB_PORT: '5432', DB_NAME: 'ignored-name', DB_USER: 'ignored-user', DB_PASSWORD: 'ignored-password'
};

test('accepts a fully pinned configuration', () => {
    expect(requireConfig(validConfig())).toBeDefined();
});

test('rejects missing target, storage, and encryption configuration', () => {
    expect(() => requireConfig({})).toThrow(/Required backup configuration is missing/);
});

test('DATABASE_URL takes precedence and target host/name are pinned', () => {
    const expected = { expectedHost: 'db.project-ref.supabase.co', expectedPort: '5432', expectedName: 'postgres' };
    const config = resolveDatabaseConfig(dbEnv, expected);
    expect(config.host).toBe('db.project-ref.supabase.co');
    expect(config.database).toBe('postgres');
    expect(() => resolveDatabaseConfig(dbEnv, { ...expected, expectedHost: 'wrong.example' }))
        .toThrow(/pinned backup target/);
    expect(() => resolveDatabaseConfig(dbEnv, { ...expected, expectedPort: '6543' }))
        .toThrow(/pinned backup target/);
});

test('falls back to DB_* values when DATABASE_URL is absent', () => {
    const config = resolveDatabaseConfig({ DB_HOST: 'db.project-ref.supabase.co', DB_PORT: '5432', DB_USER: 'worker', DB_PASSWORD: 'test', DB_NAME: 'postgres' },
        { expectedHost: 'db.project-ref.supabase.co', expectedPort: '5432', expectedName: 'postgres' });
    expect(config.host).toBe('db.project-ref.supabase.co');
});

test('forces full TLS hostname validation with the configured CA', () => {
    const connection = resolveDatabaseConfig(dbEnv, { expectedHost: 'db.project-ref.supabase.co', expectedPort: '5432', expectedName: 'postgres' });
    const environment = databaseEnvironment({ ...dbEnv, PRIVATE_TOKEN: 'not-passed' }, connection, { caFile: path.join(fixture, 'supabase-ca.crt') });
    expect(environment.PGSSLMODE).toBe('verify-full');
    expect(environment.PGSSLROOTCERT).toBe(path.join(fixture, 'supabase-ca.crt'));
    expect(environment).not.toHaveProperty('DATABASE_URL');
    expect(environment).not.toHaveProperty('DB_PASSWORD');
    expect(environment).not.toHaveProperty('PRIVATE_TOKEN');
});

test('rejects incomplete database environment without displaying its values', () => {
    expect(() => resolveDatabaseConfig({ DB_NAME: 'private-name' }, { expectedHost: 'db.example', expectedPort: '5432', expectedName: 'private-name' }))
        .toThrow('PostgreSQL connection configuration is incomplete.');
});

test('reports missing external volume and rejects changed volume identity before creating folders', async () => {
    const config = validConfig();
    const mkdir = jest.spyOn(fs.promises, 'mkdir');
    await expect(verifyDestination(config, async () => { throw new Error('not mounted'); }))
        .rejects.toThrow(/could not be verified|destination volume/);
    await expect(verifyDestination(config, async () => ({ root: config.storage.root, id: 'different-volume', ready: true })))
        .rejects.toThrow(/does not match/);
    expect(mkdir).not.toHaveBeenCalledWith(config.storage.directory, { recursive: true });
    mkdir.mockRestore();
});

test('accepts the intended destination volume and creates only its configured directory', async () => {
    const config = validConfig();
    const result = await verifyDestination(config, async rootPath => ({ root: rootPath, id: 'volume-id-123', ready: true }));
    expect(result).toBe(config.storage.directory);
    expect(fs.existsSync(result)).toBe(true);
});

test('encrypts with authenticated AES-256-GCM and decrypts intact content', () => {
    const key = crypto.randomBytes(32);
    const plaintext = Buffer.from('isolated archive fixture');
    const envelope = encryptBuffer(plaintext, key);
    expect(decryptBuffer(envelope, key)).toEqual(plaintext);
});

test('uses a different cryptographic nonce for every encrypted backup', () => {
    const key = crypto.randomBytes(32);
    const first = encryptBuffer(Buffer.from('same archive'), key);
    const second = encryptBuffer(Buffer.from('same archive'), key);
    expect(first.subarray(8, 20)).not.toEqual(second.subarray(8, 20));
});

test('rejects altered ciphertext or an invalid authentication tag', () => {
    const key = crypto.randomBytes(32);
    const envelope = encryptBuffer(Buffer.from('archive'), key);
    envelope[20] ^= 0x01;
    expect(() => decryptBuffer(envelope, key)).toThrow(/authentication failed/);
});

test('generates and verifies SHA-256 for source and authenticated encrypted files', async () => {
    const source = path.join(fixture, 'archive.dump');
    const encrypted = path.join(fixture, 'archive.enc');
    const bytes = Buffer.from('custom format fixture');
    const key = crypto.randomBytes(32);
    await fs.promises.writeFile(source, bytes, { flag: 'wx' });
    const checksum = await hashFile(source);
    await fs.promises.writeFile(encrypted, encryptBuffer(bytes, key), { flag: 'wx' });
    const verified = await verifyEncryptedFile(encrypted, key, checksum, bytes.length);
    expect(verified.encryptedHash).toMatch(/^[a-f0-9]{64}$/);
    expect(await hashFile(source)).toBe(checksum);
    await expect(verifyEncryptedFile(encrypted, key, '0'.repeat(64), bytes.length)).rejects.toThrow(/did not match/);
});

test('publishes by atomic no-overwrite hard link', async () => {
    const source = path.join(fixture, 'source.enc');
    const destination = path.join(fixture, 'published.enc');
    await fs.promises.writeFile(source, 'verified', { flag: 'wx' });
    await publishNoOverwrite(source, destination);
    expect(await fs.promises.readFile(destination, 'utf8')).toBe('verified');
    await expect(publishNoOverwrite(source, destination)).rejects.toMatchObject({ code: 'EEXIST' });
    expect(await fs.promises.readFile(destination, 'utf8')).toBe('verified');
});

test('rejects incorrect live database identity before pg_dump and cleans staging', async () => {
    const config = validConfig();
    const stage = config.paths.stagingDirectory;
    const calls = [];
    const tools = getTools(config);
    await fs.promises.mkdir(stage, { recursive: true });
    await fs.promises.mkdir(config.paths.pgBinDir, { recursive: true });
    await fs.promises.writeFile(config.database.caFile, 'isolated test CA');
    for (const file of Object.values(tools)) await fs.promises.writeFile(file, 'tool');
    const deps = makeDeps(config, {
        queryIdentity: async () => ({ database: 'wrong', host: config.database.expectedHost }),
        execFileAsync: async (...args) => calls.push(args)
    });
    await expect(runBackup({ config, env: dbEnv, deps })).rejects.toThrow(/identity does not match/);
    expect(calls.some(call => call[0] === tools.pgDump)).toBe(false);
    expect(await fs.promises.readdir(stage)).toHaveLength(0);
});

test('runs validated custom-format archive through encryption, publication, manifest, and retention', async () => {
    const config = validConfig();
    const tools = getTools(config);
    await fs.promises.mkdir(config.paths.pgBinDir, { recursive: true });
    await fs.promises.writeFile(config.database.caFile, 'isolated test CA');
    for (const file of Object.values(tools)) await fs.promises.writeFile(file, 'tool');
    const result = await runBackup({ config, env: dbEnv, deps: makeDeps(config) });
    const manifest = JSON.parse(await fs.promises.readFile(path.join(config.storage.directory, result.manifestName), 'utf8'));
    expect(manifest.archiveFormat).toBe('postgresql-custom');
    expect(manifest.validationStatus).toBe('pg_restore_list_passed');
    expect(manifest.encryption.algorithm).toBe('AES-256-GCM');
    expect(manifest.databaseIdentity).toEqual({
        id: config.database.id, host: config.database.expectedHost, port: '5432', database: 'postgres'
    });
    expect(await fs.promises.readFile(path.join(config.storage.directory, result.encryptedFileName))).toBeDefined();
    const log = await fs.promises.readFile(config.paths.logFile, 'utf8');
    expect(log).toContain('backup_complete');
    expect(log).not.toContain('nonsecret-test-value');
});

test('rejects invalid archive validation and publishes no destination files', async () => {
    const config = validConfig();
    const tools = getTools(config);
    await fs.promises.mkdir(config.paths.pgBinDir, { recursive: true });
    await fs.promises.writeFile(config.database.caFile, 'isolated test CA');
    for (const file of Object.values(tools)) await fs.promises.writeFile(file, 'tool');
    const deps = makeDeps(config, {
        execFileAsync: async (executable, args) => {
            if (executable === tools.pgDump) await fs.promises.writeFile(args[args.indexOf('-f') + 1], 'archive bytes');
            if (executable === tools.pgRestore) throw Object.assign(new Error('private subprocess output'), { code: 'RESTORE_INVALID' });
        }
    });
    await expect(runBackup({ config, env: dbEnv, deps })).rejects.toMatchObject({ code: 'RESTORE_INVALID' });
    expect(await fs.promises.readdir(config.storage.directory).catch(() => [])).toHaveLength(0);
    expect(await fs.promises.readdir(config.paths.stagingDirectory)).toHaveLength(0);
});

test('cleans only the current interrupted operation staging directory', async () => {
    const config = validConfig();
    const tools = getTools(config);
    await fs.promises.mkdir(config.paths.pgBinDir, { recursive: true });
    await fs.promises.writeFile(config.database.caFile, 'isolated test CA');
    for (const file of Object.values(tools)) await fs.promises.writeFile(file, 'tool');
    const unrelated = path.join(config.paths.stagingDirectory, 'unrelated.keep');
    await fs.promises.mkdir(config.paths.stagingDirectory, { recursive: true });
    await fs.promises.writeFile(unrelated, 'keep');
    const deps = makeDeps(config, { execFileAsync: async (executable) => {
        if (executable === tools.pgDump) throw Object.assign(new Error('interrupted'), { code: 'DUMP_FAILED' });
    } });
    await expect(runBackup({ config, env: dbEnv, deps })).rejects.toMatchObject({ code: 'DUMP_FAILED' });
    expect(await fs.promises.readFile(unrelated, 'utf8')).toBe('keep');
    expect((await fs.promises.readdir(config.paths.stagingDirectory))).toEqual(['unrelated.keep']);
});

test('rejects a second worker while the exclusive lock is held', async () => {
    const lockPath = path.join(fixture, 'worker.lock');
    const release = await acquireLock(lockPath);
    await expect(acquireLock(lockPath)).rejects.toMatchObject({ code: 'WORKER_LOCKED' });
    await release();
    expect(fs.existsSync(lockPath)).toBe(false);
});

test('retention deletes only expired, authenticated worker backups and preserves newest good backup', async () => {
    const directory = path.join(fixture, 'retention');
    const key = crypto.randomBytes(32);
    await fs.promises.mkdir(directory);
    const now = Date.now();
    const expiredId = await createRetentionFixture(directory, key, 'expired-id', now - 30 * 86400000);
    const currentId = await createRetentionFixture(directory, key, 'current-id', now - 2 * 86400000);
    await fs.promises.writeFile(path.join(directory, 'unrelated.txt'), 'keep');
    const outcome = await runRetention({ directory, retentionDays: 14, key, now });
    expect(outcome.deleted).toBe(1);
    expect(fs.existsSync(path.join(directory, `${expiredId}.manifest.json`))).toBe(false);
    expect(fs.existsSync(path.join(directory, `${currentId}.manifest.json`))).toBe(true);
    expect(await fs.promises.readFile(path.join(directory, 'unrelated.txt'), 'utf8')).toBe('keep');
});

test('retention preserves the last known good backup even beyond its retention window', async () => {
    const directory = path.join(fixture, 'retention-last-good');
    const key = crypto.randomBytes(32);
    await fs.promises.mkdir(directory);
    const backupId = await createRetentionFixture(directory, key, 'only-good-id', Date.now() - 60 * 86400000);
    const outcome = await runRetention({ directory, retentionDays: 14, key });
    expect(outcome).toEqual({ deleted: 0, preservedLastGood: true });
    expect(fs.existsSync(path.join(directory, `${backupId}.manifest.json`))).toBe(true);
});

test('retention leaves backups with tampered manifest metadata untouched', async () => {
    const directory = path.join(fixture, 'retention-tampered');
    const key = crypto.randomBytes(32);
    await fs.promises.mkdir(directory);
    const oldId = await createRetentionFixture(directory, key, 'old-fixture', Date.now() - 40 * 86400000);
    const currentId = await createRetentionFixture(directory, key, 'current-fixture', Date.now() - 1 * 86400000);
    const manifestPath = path.join(directory, `${oldId}.manifest.json`);
    const manifest = JSON.parse(await fs.promises.readFile(manifestPath, 'utf8'));
    manifest.timestamp = new Date().toISOString();
    await fs.promises.writeFile(manifestPath, JSON.stringify(manifest));
    const outcome = await runRetention({ directory, retentionDays: 14, key });
    expect(outcome.deleted).toBe(0);
    expect(fs.existsSync(path.join(directory, `${oldId}.manifest.json`))).toBe(true);
    expect(fs.existsSync(path.join(directory, `dymonite-${oldId}.backup.enc`))).toBe(true);
    expect(fs.existsSync(path.join(directory, `${currentId}.manifest.json`))).toBe(true);
});

test('safe logs exclude thrown errors and arbitrary secret-like fields', async () => {
    const logPath = path.join(fixture, 'safe.jsonl');
    await writeLog(logPath, { event: 'backup_failure', outcome: 'failure', errorCode: 'DUMP_FAILED', password: 'must-not-log', secret: 'must-not-log' });
    const text = await fs.promises.readFile(logPath, 'utf8');
    expect(text).not.toContain('must-not-log');
    expect(JSON.parse(text).errorCode).toBe('DUMP_FAILED');
});

test('recovery envelope wraps the master key and authenticates passphrase', async () => {
    const key = crypto.randomBytes(32);
    const envelope = await createRecoveryEnvelope(key, 'long-test-recovery-passphrase');
    expect(await unwrapRecoveryEnvelope(envelope, 'long-test-recovery-passphrase')).toEqual(key);
    await expect(unwrapRecoveryEnvelope(envelope, 'wrong-test-recovery-passphrase'))
        .rejects.toMatchObject({ code: 'RECOVERY_AUTH' });
});

// The current managed test process has no loaded DPAPI user profile; the command was attempted and failed closed.
test.skip('Windows DPAPI key setup and recovery round-trip in an interactive designated-account profile', async () => {
    if (process.platform !== 'win32') return;
    const keyFile = path.join(fixture, 'test-key.dpapi');
    const recoveredKeyFile = path.join(fixture, 'recovered-key.dpapi');
    const recoveryFile = path.join(fixture, 'test-key.recovery.json');
    const passphrase = 'isolated-test-recovery-passphrase';
    await initializeKey({ keyFile, recoveryFile, passphrase });
    const original = await getProtectedKey(keyFile);
    await fs.promises.unlink(keyFile);
    await recoverKey({ keyFile: recoveredKeyFile, recoveryFile, passphrase });
    const recovered = await getProtectedKey(recoveredKeyFile);
    expect(recovered).toEqual(original);
    original.fill(0);
    recovered.fill(0);
});

function makeDeps(config, overrides = {}) {
    const tools = getTools(config);
    return {
        fsPromises: fs.promises,
        getVolumeIdentity: async rootPath => ({ root: rootPath, id: 'volume-id-123', ready: true }),
        getTools: () => tools,
        queryIdentity: async () => ({ database: 'postgres', host: config.database.expectedHost }),
        getEncryptionKey: async () => Buffer.alloc(32, 7),
        encryptFile: require('./workerCore').encryptFile,
        verifyEncryptedFile: require('./workerCore').verifyEncryptedFile,
        execFileAsync: async (executable, args) => {
            if (executable === tools.pgDump) await fs.promises.writeFile(args[args.indexOf('-f') + 1], 'test custom archive payload');
            return { stdout: '' };
        },
        publishNoOverwrite: async (...args) => publishNoOverwrite(...args),
        publish: (...args) => publishNoOverwrite(...args),
        runRetention: async () => ({ deleted: 0, preservedLastGood: true }),
        ...overrides
    };
}

async function createRetentionFixture(directory, key, backupId, timestampMs) {
    const archive = Buffer.from(`archive:${backupId}`);
    // UUID-shaped IDs are required by the worker's ownership pattern.
    const uuid = crypto.randomUUID();
    const finalFileName = `dymonite-${uuid}.backup.enc`;
    const envelope = encryptBuffer(archive, key);
    const encryptedPath = path.join(directory, finalFileName);
    await fs.promises.writeFile(encryptedPath, envelope, { flag: 'wx' });
    const manifest = {
        worker: WORKER_ID,
        workerVersion: '1.0.0',
        backupId: uuid,
        timestamp: new Date(timestampMs).toISOString(),
        databaseIdentity: { id: 'test-project', host: 'db.test', database: 'test_db' },
        archiveFormat: 'postgresql-custom',
        encryptedFileName: finalFileName,
        archiveSize: archive.length,
        encryptedFileSize: envelope.length,
        archiveSha256: require('./workerCore').sha256(archive),
        encryptedSha256: require('./workerCore').sha256(envelope),
        encryption: { algorithm: 'AES-256-GCM', formatVersion: 1 },
        validationStatus: 'pg_restore_list_passed'
    };
    manifest.manifestHmac = require('./workerCore').manifestHmac(manifest, key);
    await fs.promises.writeFile(path.join(directory, `${uuid}.manifest.json`), JSON.stringify(manifest), { flag: 'wx' });
    return uuid;
}

function getTools(config) {
    return {
        psql: path.join(config.paths.pgBinDir, 'psql.exe'),
        pgDump: path.join(config.paths.pgBinDir, 'pg_dump.exe'),
        pgRestore: path.join(config.paths.pgBinDir, 'pg_restore.exe')
    };
}
