const express = require('express');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { safeLogError } = require('../utils/safeLog');
const {
    createValidatedBackup,
    uploadBackup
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
    return backupPath;
}


// ==============================
// LOCAL DATABASE BACKUP
// ==============================
// Only administrators can run pg_dump; the resulting file stays on the app server.
router.post('/local', requireRole('admin'), async (req, res) => {

    try {

        // Make sure backup folder exists
        await fs.promises.mkdir(BACKUP_DIR, {
            recursive: true
        });

        const backupPath = await createBackup();
        const fileName = path.basename(backupPath);

        res.status(201).json({
            message: 'Local database backup created successfully',
            backup: {
                file_name: fileName,
                created_at: new Date().toISOString()
            }
        });

    } catch (error) {

        safeLogError('LOCAL BACKUP ERROR', error);

        res.status(500).json({
            message: 'Could not create local database backup'
        });
    }
});

router.post('/cloud', requireRole('admin'), async (req, res) => {
    try {
        const remote = String(BACKUP_REMOTE || '').trim();
        if (!remote) {
            return res.status(503).json({
                message: 'Cloud backup is not configured. Set BACKUP_CLOUD_REMOTE and configure rclone.'
            });
        }

        const backupPath = await createBackup();
        await uploadBackup({
            execFileAsync,
            rclonePath: RCLONE_PATH,
            backupPath,
            remote
        });

        return res.status(201).json({
            message: 'Cloud database backup uploaded successfully',
            backup: {
                file_name: path.basename(backupPath),
                remote,
                created_at: new Date().toISOString()
            }
        });
    } catch (error) {
        safeLogError('CLOUD BACKUP ERROR', error);
        return res.status(500).json({ message: 'Could not upload cloud database backup' });
    }
});


module.exports = router;
