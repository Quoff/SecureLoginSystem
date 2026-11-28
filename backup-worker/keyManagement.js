'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { promisify } = require('util');

const scrypt = promisify(crypto.scrypt);
const RECOVERY_VERSION = 1;
const RECOVERY_SALT_BYTES = 16;
const RECOVERY_NONCE_BYTES = 12;
const RECOVERY_KEY_BYTES = 32;

function runDpapi(mode, keyFile, input, { spawnProcess = spawn, scriptPath = path.join(__dirname, 'dpapi.ps1') } = {}) {
    return new Promise((resolve, reject) => {
        const child = spawnProcess('powershell.exe', [
            '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
            '-File', scriptPath, '-Mode', mode, '-KeyFile', keyFile
        ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
        const stdout = [];
        let failed = false;
        child.stdout.on('data', chunk => stdout.push(chunk));
        child.stderr.on('data', () => { failed = true; }); // Never retain or print PowerShell diagnostics.
        child.on('error', () => reject(Object.assign(new Error('Windows DPAPI helper could not start.'), { code: 'DPAPI_UNAVAILABLE' })));
        child.on('close', code => {
            if (code !== 0 || failed) return reject(Object.assign(new Error('Windows DPAPI operation failed.'), { code: 'DPAPI_FAILED' }));
            resolve(Buffer.concat(stdout).toString('utf8').trim());
        });
        if (input) child.stdin.end(input);
        else child.stdin.end();
    });
}

function deriveRecoveryKey(passphrase, salt) {
    return scrypt(passphrase, salt, RECOVERY_KEY_BYTES, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}

async function createRecoveryEnvelope(masterKey, passphrase) {
    if (typeof passphrase !== 'string' || passphrase.length < 16) {
        throw Object.assign(new Error('Recovery passphrase must be at least 16 characters.'), { code: 'RECOVERY_PASSPHRASE' });
    }
    const salt = crypto.randomBytes(RECOVERY_SALT_BYTES);
    const nonce = crypto.randomBytes(RECOVERY_NONCE_BYTES);
    const wrappingKey = await deriveRecoveryKey(passphrase, salt);
    try {
        const cipher = crypto.createCipheriv('aes-256-gcm', wrappingKey, nonce);
        cipher.setAAD(Buffer.from(`DymoniteLibraryBackupKey:v${RECOVERY_VERSION}`));
        const encryptedKey = Buffer.concat([cipher.update(masterKey), cipher.final()]);
        return {
            format: 'dymonite-backup-key-recovery',
            version: RECOVERY_VERSION,
            kdf: 'scrypt-N32768-r8-p1',
            cipher: 'AES-256-GCM',
            salt: salt.toString('base64'),
            nonce: nonce.toString('base64'),
            tag: cipher.getAuthTag().toString('base64'),
            encryptedKey: encryptedKey.toString('base64')
        };
    } finally { wrappingKey.fill(0); }
}

async function unwrapRecoveryEnvelope(envelope, passphrase) {
    if (envelope?.format !== 'dymonite-backup-key-recovery' || envelope.version !== RECOVERY_VERSION
        || envelope.cipher !== 'AES-256-GCM' || envelope.kdf !== 'scrypt-N32768-r8-p1') {
        throw Object.assign(new Error('Recovery key file format is not supported.'), { code: 'RECOVERY_FORMAT' });
    }
    const salt = Buffer.from(envelope.salt || '', 'base64');
    const nonce = Buffer.from(envelope.nonce || '', 'base64');
    const tag = Buffer.from(envelope.tag || '', 'base64');
    const encryptedKey = Buffer.from(envelope.encryptedKey || '', 'base64');
    if (salt.length !== RECOVERY_SALT_BYTES || nonce.length !== RECOVERY_NONCE_BYTES
        || tag.length !== 16 || encryptedKey.length !== 32) {
        throw Object.assign(new Error('Recovery key file is malformed.'), { code: 'RECOVERY_FORMAT' });
    }
    const wrappingKey = await deriveRecoveryKey(passphrase, salt);
    try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', wrappingKey, nonce);
        decipher.setAAD(Buffer.from(`DymoniteLibraryBackupKey:v${RECOVERY_VERSION}`));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(encryptedKey), decipher.final()]);
    } catch {
        throw Object.assign(new Error('Recovery passphrase is incorrect or the recovery file was altered.'), { code: 'RECOVERY_AUTH' });
    } finally { wrappingKey.fill(0); }
}

async function readSecret(prompt, input = process.stdin, output = process.stdout) {
    if (!input.isTTY || typeof input.setRawMode !== 'function') {
        throw Object.assign(new Error('Key setup requires an interactive Windows terminal.'), { code: 'INTERACTIVE_REQUIRED' });
    }
    output.write(prompt);
    input.setRawMode(true);
    input.resume();
    let value = '';
    return new Promise((resolve, reject) => {
        const finish = (error) => {
            input.removeListener('data', onData);
            input.setRawMode(false);
            input.pause();
            output.write('\n');
            if (error) reject(error);
            else resolve(value);
        };
        const onData = chunk => {
            for (const byte of chunk) {
                if (byte === 3) return finish(Object.assign(new Error('Cancelled.'), { code: 'CANCELLED' }));
                if (byte === 13 || byte === 10) return finish();
                if (byte === 8 || byte === 127) value = value.slice(0, -1);
                else if (byte >= 32) value += Buffer.from([byte]).toString('utf8');
            }
        };
        input.on('data', onData);
    });
}

async function publishNoOverwrite(source, destination) {
    await fs.promises.link(source, destination);
}

async function initializeKey({ keyFile, recoveryFile, passphrase, spawnProcess = spawn }) {
    await fs.promises.mkdir(path.dirname(keyFile), { recursive: true });
    await fs.promises.mkdir(path.dirname(recoveryFile), { recursive: true });
    const keyStage = `${keyFile}.${crypto.randomUUID()}.stage`;
    const recoveryStage = `${recoveryFile}.${crypto.randomUUID()}.stage`;
    const masterKey = crypto.randomBytes(32);
    let keyPublished = false;
    let recoveryPublished = false;
    let keyIdentity;
    let recoveryIdentity;
    try {
        const envelope = await createRecoveryEnvelope(masterKey, passphrase);
        const recoveryHandle = await fs.promises.open(recoveryStage, 'wx', 0o600);
        await recoveryHandle.writeFile(JSON.stringify(envelope, null, 2));
        await recoveryHandle.sync();
        await recoveryHandle.close();
        await runDpapi('protect', keyStage, masterKey.toString('base64'), { spawnProcess });
        await publishNoOverwrite(keyStage, keyFile);
        keyPublished = true;
        keyIdentity = await fs.promises.lstat(keyFile);
        await publishNoOverwrite(recoveryStage, recoveryFile);
        recoveryPublished = true;
        recoveryIdentity = await fs.promises.lstat(recoveryFile);
    } catch (error) {
        if (recoveryPublished) {
            const current = await fs.promises.lstat(recoveryFile).catch(() => null);
            if (current && current.dev === recoveryIdentity?.dev && current.ino === recoveryIdentity?.ino) {
                await fs.promises.unlink(recoveryFile).catch(() => {});
            }
        }
        if (keyPublished) {
            const current = await fs.promises.lstat(keyFile).catch(() => null);
            if (current && current.dev === keyIdentity?.dev && current.ino === keyIdentity?.ino) {
                await fs.promises.unlink(keyFile).catch(() => {});
            }
        }
        throw error;
    } finally {
        masterKey.fill(0);
        await fs.promises.unlink(keyStage).catch(() => {});
        await fs.promises.unlink(recoveryStage).catch(() => {});
    }
}

async function recoverKey({ keyFile, recoveryFile, passphrase, spawnProcess = spawn }) {
    const envelope = JSON.parse(await fs.promises.readFile(recoveryFile, 'utf8'));
    const masterKey = await unwrapRecoveryEnvelope(envelope, passphrase);
    const stagedKey = `${keyFile}.${crypto.randomUUID()}.stage`;
    await fs.promises.mkdir(path.dirname(keyFile), { recursive: true });
    try {
        await runDpapi('protect', stagedKey, masterKey.toString('base64'), { spawnProcess });
        await publishNoOverwrite(stagedKey, keyFile);
    } finally {
        masterKey.fill(0);
        await fs.promises.unlink(stagedKey).catch(() => {});
    }
}

async function getProtectedKey(keyFile, spawnProcess = spawn) {
    const encoded = await runDpapi('unprotect', keyFile, undefined, { spawnProcess });
    const key = Buffer.from(encoded, 'base64');
    if (key.length !== 32) {
        key.fill(0);
        throw Object.assign(new Error('Protected backup key is invalid.'), { code: 'KEY_INVALID' });
    }
    return key;
}

module.exports = {
    createRecoveryEnvelope,
    getProtectedKey,
    initializeKey,
    readSecret,
    recoverKey,
    runDpapi,
    unwrapRecoveryEnvelope
};
