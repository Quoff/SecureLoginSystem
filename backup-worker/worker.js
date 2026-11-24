'use strict';

const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const { execFile } = require('child_process');
const { runBackup, verifyDestination, requireConfig, safeErrorCode } = require('./workerCore');
const { getProtectedKey, initializeKey, readSecret, recoverKey } = require('./keyManagement');

const execFileAsync = promisify(execFile);

function parseArguments(args) {
    const [command, ...rest] = args;
    const configIndex = rest.indexOf('--config');
    const configPath = configIndex >= 0 ? rest[configIndex + 1] : null;
    if (!command || !configPath || configIndex + 1 >= rest.length || !path.isAbsolute(configPath)) {
        throw Object.assign(new Error('Provide a command and an absolute --config path.'), { code: 'CLI_USAGE' });
    }
    return { command, configPath };
}

async function readConfig(configPath) {
    try { return JSON.parse(await fs.promises.readFile(configPath, 'utf8')); }
    catch { throw Object.assign(new Error('Worker configuration could not be read.'), { code: 'CONFIG_READ' }); }
}

function requireKeyPaths(config) {
    if (!path.isAbsolute(config.paths?.keyFile || '') || !path.isAbsolute(config.paths?.recoveryFile || '')) {
        throw Object.assign(new Error('Absolute keyFile and recoveryFile paths are required.'), { code: 'CONFIG_KEY_PATH' });
    }
}

async function getVolumeIdentity(root) {
    const script = path.join(__dirname, 'volume-identity.ps1');
    try {
        const { stdout } = await execFileAsync('powershell.exe', [
            '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Root', root
        ], { windowsHide: true, timeout: 15000, maxBuffer: 4096 });
        return JSON.parse(stdout);
    } catch {
        throw Object.assign(new Error('Configured backup volume could not be verified.'), { code: 'DESTINATION_IDENTITY' });
    }
}

function getTools(pgBinDir) {
    return {
        psql: path.join(pgBinDir, 'psql.exe'),
        pgDump: path.join(pgBinDir, 'pg_dump.exe'),
        pgRestore: path.join(pgBinDir, 'pg_restore.exe')
    };
}

async function queryIdentity({ tools, connection, env }) {
    try {
        const { stdout } = await execFileAsync(tools.psql, [
            '-h', connection.host, '-p', connection.port, '-U', connection.user, '-d', connection.database,
            '-At', '-c', 'SELECT current_database()'
        ], { env, windowsHide: true, timeout: 30000, maxBuffer: 4096 });
        return { database: stdout.trim(), host: connection.host };
    } catch {
        throw Object.assign(new Error('Database identity query failed.'), { code: 'DATABASE_IDENTITY' });
    }
}

async function loadDatabaseEnvironment(config) {
    if (!config.databaseEnvFile) return;
    if (!path.isAbsolute(config.databaseEnvFile)) {
        throw Object.assign(new Error('databaseEnvFile must be an absolute path.'), { code: 'CONFIG_ENV_PATH' });
    }
    try {
        const dotenv = require('dotenv');
        const result = dotenv.config({ path: config.databaseEnvFile, override: false, quiet: true });
        if (result.error) throw result.error;
    } catch {
        throw Object.assign(new Error('Configured worker environment file could not be loaded.'), { code: 'DATABASE_ENV' });
    }
}

async function main(args = process.argv.slice(2)) {
    try {
        const { command, configPath } = parseArguments(args);
        const config = await readConfig(configPath);
        if (command === 'init-key') {
            requireKeyPaths(config);
            const first = await readSecret('Enter recovery passphrase (16+ characters): ');
            const second = await readSecret('Confirm recovery passphrase: ');
            if (first !== second) throw Object.assign(new Error('Recovery passphrases do not match.'), { code: 'RECOVERY_MISMATCH' });
            await initializeKey({ keyFile: config.paths.keyFile, recoveryFile: config.paths.recoveryFile, passphrase: first });
            return 'Encryption key initialized for this Windows account. Store a copy of the encrypted recovery file off this PC and keep its passphrase separately.';
        }
        if (command === 'recover-key') {
            requireKeyPaths(config);
            const passphrase = await readSecret('Enter recovery passphrase: ');
            await recoverKey({ keyFile: config.paths.keyFile, recoveryFile: config.paths.recoveryFile, passphrase });
            return 'Encryption key was protected for this Windows account. Keep the recovery file and passphrase in separate safe locations.';
        }
        requireConfig(config);
        if (command === 'inspect-volume') {
            const volume = await getVolumeIdentity(config.storage.root);
            return `Verified volume root: ${volume.root}\nVolume identity (copy to config): ${volume.id}`;
        }
        if (command !== 'run') throw Object.assign(new Error('Supported commands: run, init-key, recover-key, inspect-volume.'), { code: 'CLI_USAGE' });

        await loadDatabaseEnvironment(config);
        const deps = {
            fsPromises: fs.promises,
            getVolumeIdentity,
            getTools,
            queryIdentity,
            getEncryptionKey: keyFile => getProtectedKey(keyFile),
            encryptFile: require('./workerCore').encryptFile,
            verifyEncryptedFile: require('./workerCore').verifyEncryptedFile,
            execFileAsync,
            publish: require('./workerCore').publishNoOverwrite,
            runRetention: require('./workerCore').runRetention
        };
        const result = await runBackup({ config, deps });
        return `Backup complete: ${result.backupId}`;
    } catch (error) {
        const safeCode = safeErrorCode(error);
        const message = error?.name === 'BackupError'
            ? error.message
            : safeCode === 'DPAPI_FAILED'
                ? 'Windows DPAPI could not access the key. Confirm the designated account profile is loaded.'
                : safeCode === 'DPAPI_UNAVAILABLE'
                    ? 'Windows PowerShell or DPAPI is unavailable.'
            : safeCode === 'ENOENT'
                ? 'A required worker file or executable is missing.'
                : 'The backup worker operation failed.';
        throw Object.assign(new Error(`${message} [${safeCode}]`), { code: safeCode });
    }
}

if (require.main === module) {
    main().then(message => {
        process.stdout.write(`${message}\n`);
    }).catch(error => {
        // Messages are fixed safe strings; never print raw subprocess or environment data.
        process.stderr.write(`Backup worker failed: ${error.message}\n`);
        process.exitCode = 1;
    });
}

module.exports = { getTools, getVolumeIdentity, loadDatabaseEnvironment, main, parseArguments, queryIdentity, readConfig };
