const { randomBytes } = require('crypto');
const argon2 = require('argon2');

const ARGON2_OPTIONS = Object.freeze({
    type: argon2.argon2id,
    memoryCost: 65536,
    timeCost: 3,
    parallelism: 4,
    hashLength: 32,
    version: 0x13
});

const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 128;

function isValidPassword(password) {
    return typeof password === 'string'
        && password.length >= MIN_PASSWORD_LENGTH
        && password.length <= MAX_PASSWORD_LENGTH;
}

function getPasswordPepper() {
    const pepper = process.env.PASSWORD_PEPPER;

    if (!pepper) {
        throw new Error('PASSWORD_PEPPER is not configured');
    }

    return pepper;
}

function createPasswordSalt() {
    return randomBytes(16).toString('hex');
}

function isValidPasswordSalt(passwordSalt) {
    return typeof passwordSalt === 'string'
        && /^[0-9a-f]{32}$/.test(passwordSalt);
}

// Hash the explicit application-salt + password input with Argon2id.
async function hashSaltPassword(password, passwordSalt) {
    return argon2.hash(`${passwordSalt || ''}${password}`, ARGON2_OPTIONS);
}

// Hash the explicit server-pepper + password input with a separate Argon2id hash.
async function hashPepperPassword(password) {
    return argon2.hash(`${getPasswordPepper()}${password}`, ARGON2_OPTIONS);
}

async function verifySaltPassword(password, passwordHash, passwordSalt) {
    return argon2.verify(passwordHash, `${passwordSalt || ''}${password}`);
}

async function verifyPepperPassword(password, passwordHash) {
    const pepper = getPasswordPepper();
    const currentFormatMatches = await argon2.verify(passwordHash, `${pepper}${password}`);

    if (currentFormatMatches) {
        return true;
    }

    // Existing accounts may have been created before the pepper input order was corrected.
    return argon2.verify(passwordHash, `${password}${pepper}`);
}

// Legacy helper retained for existing callers and password_hash compatibility.
async function hashPassword(password) {
    return hashPepperPassword(password);
}

async function verifyPassword(password, passwordHash) {
    return verifyPepperPassword(password, passwordHash);
}

module.exports = {
    ARGON2_OPTIONS,
    MIN_PASSWORD_LENGTH,
    MAX_PASSWORD_LENGTH,
    isValidPassword,
    createPasswordSalt,
    isValidPasswordSalt,
    hashSaltPassword,
    hashPepperPassword,
    verifySaltPassword,
    verifyPepperPassword,
    hashPassword,
    verifyPassword
};
