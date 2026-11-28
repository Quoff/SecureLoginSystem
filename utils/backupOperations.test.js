const {
    createValidatedBackup,
    connectionConfig,
    isValidBackupDatabaseName,
    isValidBackupConfirmation,
    requireBackupConfig,
    uploadBackup
} = require('./backupOperations');
const path = require('path');

const validEnv = {
    DB_HOST: 'test-host',
    DB_PORT: '5432',
    DB_NAME: 'test_database',
    DB_USER: 'test-user',
    DB_PASSWORD: 'not-printed'
};

function fakeFs({ size = 10 } = {}) {
    return {
        mkdir: jest.fn(async () => {}),
        access: jest.fn(async () => {
            throw Object.assign(new Error('missing'), { code: 'ENOENT' });
        }),
        mkdtemp: jest.fn(async () => 'backup-dir/.secure-login-backup-test'),
        open: jest.fn(async () => ({
            stat: jest.fn(async () => ({ dev: 1, ino: 1 })),
            close: jest.fn(async () => {})
        })),
        lstat: jest.fn(async () => ({ dev: 1, ino: 1 })),
        stat: jest.fn(async () => ({ isFile: () => true, size })),
        copyFile: jest.fn(async () => {}),
        rm: jest.fn(async () => {})
    };
}

function successfulExec() {
    return jest.fn(async (command) => {
        if (command.includes('psql')) return { stdout: 'test_database\n' };
        return { stdout: '' };
    });
}

function expectStagingCleanup(fsPromises) {
    expect(fsPromises.rm).toHaveBeenCalledWith(
        expect.stringContaining('archive.backup'),
        { force: true }
    );
    expect(fsPromises.rm).toHaveBeenCalledWith(
        'backup-dir/.secure-login-backup-test',
        { force: true, recursive: true }
    );
}

describe('validated backup operations', () => {
    test('reads a Render-style DATABASE_URL without exposing its password in arguments', () => {
        const config = connectionConfig({
            DATABASE_URL: 'postgresql://backup-user:secret%40password@db.example.com:6543/library?sslmode=require'
        });

        expect(config).toEqual({
            host: 'db.example.com',
            port: '6543',
            user: 'backup-user',
            password: 'secret@password',
            database: 'library',
            sslMode: 'require'
        });
    });

    test('uses DATABASE_URL credentials for the backup subprocess', async () => {
        const execFileAsync = jest.fn(async command => command.includes('psql')
            ? { stdout: 'library\n' }
            : { stdout: '' });
        const fsPromises = fakeFs();

        await createValidatedBackup({
            env: {
                DATABASE_URL: 'postgres://backup-user:secret@db.example.com:5432/library?sslmode=require'
            },
            execFileAsync,
            fsPromises,
            psqlPath: 'psql',
            pgDumpPath: 'pg_dump',
            pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir',
            backupPath: 'backup-file'
        });

        expect(execFileAsync).toHaveBeenNthCalledWith(
            1,
            'psql',
            ['-h', 'db.example.com', '-p', '5432', '-U', 'backup-user', '-d', 'library', '-At', '-c', 'SELECT current_database()'],
            expect.objectContaining({
                env: expect.objectContaining({ PGPASSWORD: 'secret', PGSSLMODE: 'require' })
            })
        );
    });

    test.each([
        'postgres',
        'secure_login',
        'backup-db-01',
        'a1',
        'a'.repeat(63)
    ])('accepts supported database name %s', name => {
        expect(isValidBackupDatabaseName(name)).toBe(true);
    });

    test.each([
        '',
        '..',
        '../backup',
        '..\\backup',
        'C:\\backup',
        'db.name',
        'db name',
        'db;drop',
        'db|backup',
        'db\tname',
        'a'.repeat(64),
        '-database',
        '_database'
    ])('rejects unsupported database name %s', name => {
        expect(isValidBackupDatabaseName(name)).toBe(false);
    });

    test('accepts an exact supported database confirmation', () => {
        expect(isValidBackupConfirmation('secure_login', 'secure_login')).toBe(true);
    });

    test.each([
        ['secure_login', 'postgres'],
        ['secure_login', undefined],
        ['secure_login', 'secure/login'],
        ['secure_login', 'secure login'],
        ['secure_login', 'secure_login"']
    ])('rejects unsafe or mismatched confirmation %s / %s', (name, confirmation) => {
        expect(isValidBackupConfirmation(name, confirmation)).toBe(false);
    });

    test('rejects invalid database configuration before filesystem setup', async () => {
        const fsPromises = fakeFs();
        const execFileAsync = jest.fn();

        await expect(createValidatedBackup({
            env: { ...validEnv, DB_NAME: '../outside' },
            execFileAsync, fsPromises,
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'backup-file'
        })).rejects.toThrow('Invalid backup database name');
        expect(fsPromises.mkdir).not.toHaveBeenCalled();
        expect(execFileAsync).not.toHaveBeenCalled();
    });

    test('rejects missing configuration', () => {
        expect(() => requireBackupConfig({ DB_NAME: 'test_database' }))
            .toThrow('Missing backup configuration');
    });

    test('rejects a database identity mismatch', async () => {
        const execFileAsync = jest.fn(async command => command.includes('psql')
            ? { stdout: 'wrong_database\n' }
            : {});
        const fsPromises = fakeFs();

        await expect(createValidatedBackup({
            env: validEnv,
            execFileAsync,
            fsPromises,
            psqlPath: 'psql',
            pgDumpPath: 'pg_dump',
            pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir',
            backupPath: 'backup-file'
        })).rejects.toThrow('does not match');
        expectStagingCleanup(fsPromises);
    });

    test('rejects an existing backup destination without deleting it', async () => {
        const fsPromises = fakeFs();
        fsPromises.access.mockResolvedValueOnce(undefined);
        const execFileAsync = successfulExec();

        await expect(createValidatedBackup({
            env: validEnv, execFileAsync, fsPromises,
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'existing-backup'
        })).rejects.toMatchObject({ code: 'EEXIST' });
        expect(fsPromises.rm).not.toHaveBeenCalled();
        expect(fsPromises.access).toHaveBeenCalledWith('existing-backup');
        expect(execFileAsync).not.toHaveBeenCalled();
    });

    test('passes the configured database arguments and custom format to pg_dump', async () => {
        const fsPromises = fakeFs();
        const execFileAsync = successfulExec();

        await createValidatedBackup({
            env: validEnv, execFileAsync, fsPromises,
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'backup-file'
        });

        expect(execFileAsync).toHaveBeenNthCalledWith(
            1,
            'psql',
            ['-h', 'test-host', '-p', '5432', '-U', 'test-user', '-d', 'test_database', '-At', '-c', 'SELECT current_database()'],
            expect.objectContaining({
                env: expect.objectContaining({ PGPASSWORD: 'not-printed' }),
                timeout: 120000,
                windowsHide: true
            })
        );
        expect(execFileAsync).toHaveBeenNthCalledWith(
            2,
            'pg_dump',
            ['-h', 'test-host', '-p', '5432', '-U', 'test-user', '-d', 'test_database', '-F', 'c', '-b', '-f', expect.stringContaining('archive.backup')],
            expect.objectContaining({
                env: expect.objectContaining({ PGPASSWORD: 'not-printed' }),
                timeout: 120000,
                windowsHide: true
            })
        );
    });

    test('does not expose the configured password outside child-process environment', async () => {
        const execFileAsync = successfulExec();
        await createValidatedBackup({
            env: validEnv, execFileAsync, fsPromises: fakeFs(),
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'backup-file'
        });

        for (const [, args, options] of execFileAsync.mock.calls) {
            expect(args).not.toContain('not-printed');
            expect(options.env.PGPASSWORD).toBe('not-printed');
        }
    });

    test('passes a bounded timeout and cancellation settings to database subprocesses', async () => {
        const fsPromises = fakeFs();
        const execFileAsync = successfulExec();
        const controller = new AbortController();

        await createValidatedBackup({
            env: validEnv, execFileAsync, fsPromises,
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'backup-file',
            subprocessTimeoutMs: 5000,
            signal: controller.signal
        });

        for (const [, , options] of execFileAsync.mock.calls) {
            expect(options.timeout).toBe(5000);
            expect(options.killSignal).toBe('SIGTERM');
            expect(options.signal).toBe(controller.signal);
        }
    });

    test('removes partial output after pg_dump failure', async () => {
        const fsPromises = fakeFs();
        const execFileAsync = jest.fn(async command => {
            if (command === 'psql') return { stdout: 'test_database\n' };
            throw new Error('pg_dump failed');
        });

        await expect(createValidatedBackup({
            env: validEnv, execFileAsync, fsPromises,
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'backup-file'
        })).rejects.toThrow('pg_dump failed');
        expectStagingCleanup(fsPromises);
    });

    test('removes only an archive reserved by the current operation', async () => {
        const fsPromises = fakeFs();
        const execFileAsync = jest.fn(async command => {
            if (command === 'psql') return { stdout: 'test_database\n' };
            throw new Error('pg_dump failed');
        });

        await expect(createValidatedBackup({
            env: validEnv, execFileAsync, fsPromises,
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'owned-backup'
        })).rejects.toThrow('pg_dump failed');
        expect(fsPromises.open).toHaveBeenCalledWith(
            path.join('backup-dir', '.secure-login-backup-test', 'archive.backup'),
            'wx'
        );
        expectStagingCleanup(fsPromises);
    });

    test('rejects empty output and removes it', async () => {
        const fsPromises = fakeFs({ size: 0 });

        await expect(createValidatedBackup({
            env: validEnv, execFileAsync: successfulExec(), fsPromises,
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'backup-file'
        })).rejects.toThrow('missing or empty');
        expectStagingCleanup(fsPromises);
    });

    test('rejects a missing archive and removes the expected path', async () => {
        const fsPromises = fakeFs();
        fsPromises.stat.mockRejectedValueOnce(Object.assign(new Error('missing archive'), { code: 'ENOENT' }));

        await expect(createValidatedBackup({
            env: validEnv, execFileAsync: successfulExec(), fsPromises,
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'backup-file'
        })).rejects.toMatchObject({ code: 'ENOENT' });
        expectStagingCleanup(fsPromises);
    });

    test('preserves the original failure when cleanup also fails', async () => {
        const fsPromises = fakeFs();
        const originalError = new Error('pg_dump failed');
        fsPromises.rm.mockRejectedValueOnce(new Error('cleanup failed'));
        const execFileAsync = jest.fn(async command => {
            if (command === 'psql') return { stdout: 'test_database\n' };
            throw originalError;
        });

        await expect(createValidatedBackup({
            env: validEnv, execFileAsync, fsPromises,
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'backup-file'
        })).rejects.toBe(originalError);
    });

    test('cleans the operation-owned staging directory when publishing fails', async () => {
        const fsPromises = fakeFs();
        fsPromises.copyFile.mockRejectedValueOnce(new Error('destination changed'));

        await expect(createValidatedBackup({
            env: validEnv, execFileAsync: successfulExec(), fsPromises,
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'backup-file'
        })).rejects.toThrow('destination changed');

        expectStagingCleanup(fsPromises);
        expect(fsPromises.rm).not.toHaveBeenCalledWith(
            'backup-file',
            expect.anything()
        );
    });

    test('does not remove a staging file after its identity changes', async () => {
        const fsPromises = fakeFs();
        fsPromises.lstat.mockResolvedValueOnce({ dev: 2, ino: 99 });

        await expect(createValidatedBackup({
            env: validEnv, execFileAsync: successfulExec(), fsPromises,
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'backup-file'
        })).resolves.toBe('backup-file');

        expect(fsPromises.rm).not.toHaveBeenCalledWith(
            expect.stringContaining('archive.backup'),
            { force: true }
        );
        expect(fsPromises.rm).toHaveBeenCalledWith(
            'backup-dir/.secure-login-backup-test',
            { force: true, recursive: true }
        );
    });

    test('rejects pg_restore validation failure and removes the archive', async () => {
        const fsPromises = fakeFs();
        const execFileAsync = jest.fn(async command => {
            if (command === 'psql') return { stdout: 'test_database\n' };
            if (command === 'pg_restore') throw new Error('restore listing failed');
            return {};
        });

        await expect(createValidatedBackup({
            env: validEnv, execFileAsync, fsPromises,
            psqlPath: 'psql', pgDumpPath: 'pg_dump', pgRestorePath: 'pg_restore',
            backupDir: 'backup-dir', backupPath: 'backup-file'
        })).rejects.toThrow('restore listing failed');
        expectStagingCleanup(fsPromises);
    });

    test('preserves a valid local archive when upload fails', async () => {
        const execFileAsync = jest.fn(async () => {
            throw new Error('cloud upload failed');
        });

        await expect(uploadBackup({
            execFileAsync,
            rclonePath: 'rclone',
            backupPath: 'valid-backup',
            remote: 'approved-remote'
        })).rejects.toThrow('cloud upload failed');
        expect(execFileAsync).toHaveBeenCalledWith(
            'rclone',
            ['copyto', 'valid-backup', 'approved-remote', '--immutable', '--log-level', 'ERROR'],
            expect.objectContaining({ timeout: 120000, windowsHide: true })
        );
    });
});
