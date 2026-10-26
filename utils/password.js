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

// Hash a password with explicit Argon2id settings and an Argon2-generated salt.
async function hashSaltPassword(password) {
    return argon2.hash(password, ARGON2_OPTIONS);
}

// Hash password + pepper with a separate Argon2-generated salt.
async function hashPepperPassword(password) {
    return argon2.hash(password + getPasswordPepper(), ARGON2_OPTIONS);
}

async function verifySaltPassword(password, passwordHash) {
    return argon2.verify(passwordHash, password);
}

async function verifyPepperPassword(password, passwordHash) {
    return argon2.verify(passwordHash, password + getPasswordPepper());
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
    hashSaltPassword,
    hashPepperPassword,
    verifySaltPassword,
    verifyPepperPassword,
    hashPassword,
    verifyPassword
};
