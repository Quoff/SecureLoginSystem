const express = require('express');
const path = require('path');
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');

const { requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

const execFileAsync = promisify(execFile);

// PostgreSQL pg_dump location on your computer
const PG_DUMP_PATH =
    'C:\\Program Files\\PostgreSQL\\18\\bin\\pg_dump.exe';

// Local backup folder
const BACKUP_DIR =
    path.join(__dirname, '..', 'backups');


// ==============================
// LOCAL DATABASE BACKUP
// ==============================
router.post('/local', requireRole('admin'), async (req, res) => {

    try {

        // Make sure backup folder exists
        await fs.promises.mkdir(BACKUP_DIR, {
            recursive: true
        });

        const now = new Date();

        const timestamp =
            now.toISOString()
                .replace(/[:.]/g, '-')
                .replace('T', '_')
                .replace('Z', '');

        const fileName =
            `secure_login_${timestamp}.dump`;

        const backupPath =
            path.join(BACKUP_DIR, fileName);

        await execFileAsync(
            PG_DUMP_PATH,
            [
                '-U',
                process.env.DB_USER,

                '-h',
                process.env.DB_HOST,

                '-p',
                process.env.DB_PORT || '5432',

                '-d',
                process.env.DB_NAME,

                '-F',
                'c',

                '-b',

                '-f',
                backupPath
            ],
            {
                env: {
                    ...process.env,
                    PGPASSWORD: process.env.DB_PASSWORD
                }
            }
        );

        res.status(201).json({
            message: 'Local database backup created successfully',
            backup: {
                file_name: fileName,
                created_at: new Date().toISOString()
            }
        });

    } catch (error) {

        console.error('LOCAL BACKUP ERROR:', error);

        res.status(500).json({
            message: 'Could not create local database backup'
        });
    }
});


module.exports = router;