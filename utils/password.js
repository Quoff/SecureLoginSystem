const argon2 = require('argon2');

async function hashPassword(password) {
    const pepper = process.env.PASSWORD_PEPPER;

    if (!pepper) {
        throw new Error('PASSWORD_PEPPER is not configured');
    }

    return await argon2.hash(password + pepper);
}

async function verifyPassword(password, passwordHash) {
    const pepper = process.env.PASSWORD_PEPPER;

    if (!pepper) {
        throw new Error('PASSWORD_PEPPER is not configured');
    }

    return await argon2.verify(passwordHash, password + pepper);
}

module.exports = {
    hashPassword,
    verifyPassword
};