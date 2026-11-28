const backupRouter = require('./backup');

const { safeBackupFailureMessage } = backupRouter;

describe('backup route failure messages', () => {
    test('does not expose subprocess details for missing tools', () => {
        expect(safeBackupFailureMessage(Object.assign(new Error('private path'), { code: 'ENOENT' }), 'local backup'))
            .toBe('A required backup tool or configured path was not found.');
    });

    test('reports remote integrity failures accurately', () => {
        expect(safeBackupFailureMessage(new Error('Uploaded backup failed integrity verification'), 'cloud backup'))
            .toBe('The cloud upload completed, but integrity verification failed.');
    });

    test('reports archive validation failures without subprocess output', () => {
        expect(safeBackupFailureMessage(new Error('private pg_restore stderr'), 'local backup'))
            .toBe('The PostgreSQL archive failed validation.');
    });

    test('reports duplicate publication as a conflict', () => {
        expect(safeBackupFailureMessage(Object.assign(new Error('exists'), { code: 'EEXIST' }), 'cloud backup'))
            .toBe('A backup with that filename already exists. Try again.');
    });
});
