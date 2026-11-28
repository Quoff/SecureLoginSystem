const fs = require('fs');
const path = require('path');
const { createHash } = require('crypto');
const BACKUP_DATABASE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/;
const DEFAULT_SUBPROCESS_TIMEOUT_MS = 120000;

async function getBackupMetadata(filePath) {
    const stat = await fs.promises.stat(filePath);

    if (!stat.isFile() || stat.size <= 0) {
        throw new Error('Backup archive is missing or empty');
    }

    const hash = createHash('sha256');
    const stream = fs.createReadStream(filePath);

    for await (const chunk of stream) {
        hash.update(chunk);
    }

    return {
        file_name: path.basename(filePath),
        size_bytes: stat.size,
        created_at: stat.mtime.toISOString(),
        sha256: hash.digest('hex')
    };
}

function connectionConfig(env) {
    if (String(env.DATABASE_URL || '').trim()) {
        let databaseUrl;

        try {
            databaseUrl = new URL(env.DATABASE_URL);
        } catch {
            throw new Error('Invalid DATABASE_URL');
        }

        if (!['postgres:', 'postgresql:'].includes(databaseUrl.protocol)) {
            throw new Error('DATABASE_URL must use the postgres protocol');
        }

        const database = decodeURIComponent(databaseUrl.pathname.replace(/^\/+/, ''));
        const config = {
            host: databaseUrl.hostname,
            port: databaseUrl.port || '5432',
            user: decodeURIComponent(databaseUrl.username),
            password: decodeURIComponent(databaseUrl.password),
            database
        };

        const sslMode = databaseUrl.searchParams.get('sslmode');
        if (sslMode) config.sslMode = sslMode;

        return config;
    }

    return {
        host: env.DB_HOST,
        port: env.DB_PORT,
        user: env.DB_USER,
        password: env.DB_PASSWORD,
        database: env.DB_NAME
    };
}

function isValidBackupDatabaseName(value) {
    return typeof value === 'string' && BACKUP_DATABASE_NAME_PATTERN.test(value);
}

function isValidBackupConfirmation(databaseName, confirmation) {
    return isValidBackupDatabaseName(databaseName)
        && isValidBackupDatabaseName(confirmation)
        && databaseName === confirmation;
}

function requireBackupConfig(env) {
    const config = connectionConfig(env);
    const required = ['host', 'port', 'database', 'user', 'password'];
    const missing = required.filter(name => !String(config[name] || '').trim());

    if (missing.length > 0) {
        const names = String(env.DATABASE_URL || '').trim()
            ? 'DATABASE_URL'
            : 'DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD';
        throw new Error(`Missing backup configuration: ${names}`);
    }

    if (!isValidBackupDatabaseName(config.database)) {
        throw new Error('Invalid backup database name');
    }
}

function databaseArguments(env) {
    const config = connectionConfig(env);
    return [
        '-h', config.host,
        '-p', config.port,
        '-U', config.user,
        '-d', config.database
    ];
}

function hasSameFileIdentity(left, right) {
    return left && right
        && left.dev === right.dev
        && left.ino === right.ino;
}

async function createValidatedBackup({
    env = process.env,
    execFileAsync,
    fsPromises = fs.promises,
    psqlPath,
    pgDumpPath,
    pgRestorePath,
    backupDir,
    backupPath,
    subprocessTimeoutMs = DEFAULT_SUBPROCESS_TIMEOUT_MS,
    signal
}) {
    requireBackupConfig(env);
    const config = connectionConfig(env);

    const childEnv = {
        ...env,
        PGPASSWORD: config.password
    };

    if (config.sslMode) childEnv.PGSSLMODE = config.sslMode;

    await fsPromises.mkdir(backupDir, { recursive: true });

    try {
        await fsPromises.access(backupPath);
        throw Object.assign(new Error('Backup destination already exists'), { code: 'EEXIST' });
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
    }

    const tempDir = await fsPromises.mkdtemp(
        path.join(backupDir, '.secure-login-backup-')
    );
    const stagingPath = path.join(tempDir, 'archive.backup');
    let stagingIdentity;
    let originalError;

    try {
        const reservation = await fsPromises.open(stagingPath, 'wx');
        stagingIdentity = await reservation.stat();
        await reservation.close();

        const subprocessOptions = {
            env: childEnv,
            timeout: subprocessTimeoutMs,
            killSignal: 'SIGTERM',
            windowsHide: true,
            ...(signal ? { signal } : {})
        };

        const identity = await execFileAsync(
            psqlPath,
            [...databaseArguments(env), '-At', '-c', 'SELECT current_database()'],
            subprocessOptions
        );

        if (identity.stdout.trim() !== config.database) {
            throw new Error('Connected database does not match configured database');
        }

        await execFileAsync(
            pgDumpPath,
            [...databaseArguments(env), '-F', 'c', '-b', '-f', stagingPath],
            subprocessOptions
        );

        const stat = await fsPromises.stat(stagingPath);
        if (!stat.isFile() || stat.size <= 0) {
            throw new Error('Backup archive is missing or empty');
        }

        await execFileAsync(
            pgRestorePath,
            ['--list', stagingPath],
            subprocessOptions
        );

        await fsPromises.copyFile(stagingPath, backupPath, fs.constants.COPYFILE_EXCL);
        return backupPath;
    } catch (error) {
        originalError = error;
        throw error;
    } finally {
        try {
            const currentIdentity = await fsPromises.lstat(stagingPath);
            if (hasSameFileIdentity(stagingIdentity, currentIdentity)) {
                await fsPromises.rm(stagingPath, { force: true });
            }
            await fsPromises.rm(tempDir, { force: true, recursive: true });
        } catch (cleanupError) {
            if (!originalError) throw cleanupError;
        }
    }
}

async function uploadBackup({
    execFileAsync,
    rclonePath,
    backupPath,
    remote,
    subprocessTimeoutMs = DEFAULT_SUBPROCESS_TIMEOUT_MS,
    signal
}) {
    await execFileAsync(
        rclonePath,
        ['copyto', backupPath, remote, '--immutable', '--log-level', 'ERROR'],
        {
            timeout: subprocessTimeoutMs,
            killSignal: 'SIGTERM',
            windowsHide: true,
            ...(signal ? { signal } : {})
        }
    );
}

async function verifyRemoteBackup({
    execFileAsync,
    rclonePath,
    remotePath,
    localMetadata,
    tempRoot,
    subprocessTimeoutMs = DEFAULT_SUBPROCESS_TIMEOUT_MS,
    signal
}) {
    const tempDir = await fs.promises.mkdtemp(
        path.join(tempRoot, '.secure-login-remote-')
    );
    const remoteCopy = path.join(tempDir, localMetadata.file_name);

    try {
        await execFileAsync(
            rclonePath,
            ['copyto', remotePath, remoteCopy, '--log-level', 'ERROR'],
            {
                timeout: subprocessTimeoutMs,
                killSignal: 'SIGTERM',
                windowsHide: true,
                ...(signal ? { signal } : {})
            }
        );

        const remoteMetadata = await getBackupMetadata(remoteCopy);

        if (
            remoteMetadata.size_bytes !== localMetadata.size_bytes
            || remoteMetadata.sha256 !== localMetadata.sha256
        ) {
            throw new Error('Uploaded backup failed integrity verification');
        }

        return remoteMetadata;
    } finally {
        await fs.promises.rm(tempDir, { recursive: true, force: true });
    }
}

module.exports = {
    createValidatedBackup,
    connectionConfig,
    getBackupMetadata,
    isValidBackupDatabaseName,
    isValidBackupConfirmation,
    requireBackupConfig,
    uploadBackup,
    verifyRemoteBackup
};
