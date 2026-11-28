const express = require('express');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { safeLogError } = require('../utils/safeLog');
const {
    createValidatedBackup,
    getBackupMetadata,
    uploadBackup,
    verifyRemoteBackup
} = require('../utils/backupOperations');

const { requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

const execFileAsync = promisify(execFile);

// PostgreSQL pg_dump location on your computer
const PG_BIN_DIR = process.env.BACKUP_PG_BIN;
const PG_DUMP_PATH = process.env.PG_DUMP_PATH
    || (PG_BIN_DIR ? path.join(PG_BIN_DIR, 'pg_dump.exe') : 'pg_dump');
const PGSQL_PATH = process.env.PGSQL_PATH
    || (PG_BIN_DIR ? path.join(PG_BIN_DIR, 'psql.exe') : 'psql');
const PG_RESTORE_PATH = process.env.PG_RESTORE_PATH
    || (PG_BIN_DIR ? path.join(PG_BIN_DIR, 'pg_restore.exe') : 'pg_restore');

// Local backup folder
const BACKUP_DIR =
    process.env.BACKUP_DIR || path.join(__dirname, '..', 'backups');
const RCLONE_PATH = process.env.RCLONE_PATH || process.env.BACKUP_RCLONE || 'rclone';
const BACKUP_REMOTE = process.env.BACKUP_REMOTE || process.env.BACKUP_CLOUD_REMOTE;
const BACKUP_ISOLATED_ONLY = /^true$/i.test(String(process.env.BACKUP_ISOLATED_ONLY || ''));
const BACKUP_ALLOWED_REMOTE = String(process.env.BACKUP_ALLOWED_REMOTE || '').trim();
const PRODUCTION_REMOTE = 'gdrive:SecureLoginSystemBackups';
let activeBackupOperation = false;

function createBackupPath() {
    const timestamp = new Date().toISOString()
        .replace(/[:.]/g, '-')
        .replace('T', '_')
        .replace('Z', '');
    return path.join(BACKUP_DIR, `secure_login_${timestamp}.dump`);
}

async function createBackup() {
    const backupPath = createBackupPath();
    await createValidatedBackup({
        execFileAsync,
        psqlPath: PGSQL_PATH,
        pgDumpPath: PG_DUMP_PATH,
        pgRestorePath: PG_RESTORE_PATH,
        backupDir: BACKUP_DIR,
        backupPath
    });
    return {
        path: backupPath,
        metadata: await getBackupMetadata(backupPath)
    };
}

function normalizeRemote(remote) {
    return remote.replace(/\/+$/, '').toLowerCase();
}

function isRemoteInside(parent, candidate) {
    const normalizedParent = normalizeRemote(parent);
    const normalizedCandidate = normalizeRemote(candidate);
    return normalizedCandidate === normalizedParent
        || normalizedCandidate.startsWith(`${normalizedParent}/`);
}

function validateCloudRemote(remote) {
    if (BACKUP_ISOLATED_ONLY) {
        if (!BACKUP_ALLOWED_REMOTE || normalizeRemote(remote) !== normalizeRemote(BACKUP_ALLOWED_REMOTE)) {
            throw new Error('Cloud backup is restricted to the approved isolated destination');
        }

        if (isRemoteInside(PRODUCTION_REMOTE, remote)) {
            throw new Error('Production cloud backup destinations are disabled in isolated mode');
        }
    }
}

async function assertRemoteTargetAbsent({ remote, filename }) {
    const result = await execFileAsync(
        RCLONE_PATH,
        ['lsf', remote, '--files-only', '--format', 'p', '--log-level', 'ERROR'],
        {
            timeout: 120000,
            killSignal: 'SIGTERM',
            windowsHide: true
        }
    );

    const existingNames = String(result.stdout || '')
        .split(/\r?\n/)
        .map(value => value.trim())
        .filter(Boolean);

    if (existingNames.includes(filename)) {
        throw new Error('A backup with this filename already exists at the destination');
    }
}

function acquireBackupOperation() {
    if (activeBackupOperation) return false;
    activeBackupOperation = true;
    return true;
}

function safeBackupFailureMessage(error, operation) {
    if (error?.code === 'EEXIST') {
        return 'A backup with that filename already exists. Try again.';
    }

    if (error?.code === 'ENOENT') {
        return 'A required backup tool or configured path was not found.';
    }

    if (error?.code === 'ETIMEDOUT' || error?.killed) {
        return `${operation} timed out before it completed.`;
    }

    if (error?.message === 'Uploaded backup failed integrity verification') {
        return 'The cloud upload completed, but integrity verification failed.';
    }

    if (error?.message === 'Connected database does not match configured database') {
        return 'The configured database target could not be confirmed.';
    }

    if (error?.message === 'Backup archive is missing or empty') {
        return 'PostgreSQL produced an empty or missing backup archive.';
    }

    if (error?.message && /pg_restore|restore listing|custom format/i.test(error.message)) {
        return 'The PostgreSQL archive failed validation.';
    }

    return `Could not complete ${operation.toLowerCase()}. Check the backup configuration and server logs.`;
}


// ==============================
// LOCAL DATABASE BACKUP
// ==============================
// Only administrators can run pg_dump; the resulting file stays on the app server.
router.post('/local', requireRole('admin'), async (req, res) => {
    if (!acquireBackupOperation()) {
        return res.status(409).json({ message: 'Another backup operation is already running' });
    }

    try {

        // Make sure backup folder exists
        await fs.promises.mkdir(BACKUP_DIR, {
            recursive: true
        });

        const backup = await createBackup();

        res.status(201).json({
            message: 'Local database backup created successfully',
            backup: {
                ...backup.metadata,
                archive_validated: true
            }
        });

    } catch (error) {

        safeLogError('LOCAL BACKUP ERROR', error);

        res.status(error?.code === 'EEXIST' ? 409 : 500).json({
            message: safeBackupFailureMessage(error, 'local backup')
        });
    } finally {
        activeBackupOperation = false;
    }
});

router.post('/cloud', requireRole('admin'), async (req, res) => {
    if (!acquireBackupOperation()) {
        return res.status(409).json({ message: 'Another backup operation is already running' });
    }

    try {
        const remote = String(BACKUP_REMOTE || '').trim();
        if (!remote) {
            return res.status(503).json({
                message: 'Cloud backup is not configured. Set BACKUP_CLOUD_REMOTE and configure rclone.'
            });
        }

        validateCloudRemote(remote);

        const backup = await createBackup();
        const remotePath = `${remote.replace(/\/+$/, '')}/${backup.metadata.file_name}`;

        await assertRemoteTargetAbsent({
            remote,
            filename: backup.metadata.file_name
        });

        await uploadBackup({
            execFileAsync,
            rclonePath: RCLONE_PATH,
            backupPath: backup.path,
            remote: remotePath
        });

        const remoteMetadata = await verifyRemoteBackup({
            execFileAsync,
            rclonePath: RCLONE_PATH,
            remotePath,
            localMetadata: backup.metadata,
            tempRoot: BACKUP_DIR
        });

        return res.status(201).json({
            message: 'Cloud database backup uploaded successfully',
            backup: {
                ...backup.metadata,
                remote,
                remote_size_bytes: remoteMetadata.size_bytes,
                remote_sha256: remoteMetadata.sha256,
                integrity_verified: true
            }
        });
    } catch (error) {
        safeLogError('CLOUD BACKUP ERROR', error);
        return res.status(error?.code === 'EEXIST' ? 409 : 500).json({
            message: safeBackupFailureMessage(error, 'cloud backup')
        });
    } finally {
        activeBackupOperation = false;
    }
});


module.exports = router;
module.exports.safeBackupFailureMessage = safeBackupFailureMessage;
