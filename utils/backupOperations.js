const fs = require('fs');
const path = require('path');
const BACKUP_DATABASE_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,62}$/;
const DEFAULT_SUBPROCESS_TIMEOUT_MS = 120000;

function isValidBackupDatabaseName(value) {
    return typeof value === 'string' && BACKUP_DATABASE_NAME_PATTERN.test(value);
}

function isValidBackupConfirmation(databaseName, confirmation) {
    return isValidBackupDatabaseName(databaseName)
        && isValidBackupDatabaseName(confirmation)
        && databaseName === confirmation;
}

function requireBackupConfig(env) {
    const required = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
    const missing = required.filter(name => !String(env[name] || '').trim());

    if (missing.length > 0) {
        throw new Error(`Missing backup configuration: ${missing.join(', ')}`);
    }

    if (!isValidBackupDatabaseName(env.DB_NAME)) {
        throw new Error('Invalid backup database name');
    }
}

function databaseArguments(env) {
    return [
        '-h', env.DB_HOST,
        '-p', env.DB_PORT,
        '-U', env.DB_USER,
        '-d', env.DB_NAME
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

    const childEnv = {
        ...env,
        PGPASSWORD: env.DB_PASSWORD
    };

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

        if (identity.stdout.trim() !== env.DB_NAME) {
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
            await fsPromises.rm(tempDir, { force: true });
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
        ['copy', backupPath, remote, '--log-level', 'ERROR'],
        {
            timeout: subprocessTimeoutMs,
            killSignal: 'SIGTERM',
            windowsHide: true,
            ...(signal ? { signal } : {})
        }
    );
}

module.exports = {
    createValidatedBackup,
    isValidBackupDatabaseName,
    isValidBackupConfirmation,
    requireBackupConfig,
    uploadBackup
};
