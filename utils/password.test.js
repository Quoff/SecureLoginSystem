const argon2 = require('argon2');
const {
    ARGON2_OPTIONS,
    MIN_PASSWORD_LENGTH,
    MAX_PASSWORD_LENGTH,
    isValidPassword,
    hashSaltPassword,
    hashPepperPassword,
    verifySaltPassword,
    verifyPepperPassword,
    verifyPassword
} = require('./password');

const TEST_PEPPER = 'controlled-test-pepper';
const TEST_PASSWORD = 'controlled test password';
const TEST_HASH_OPTIONS = {
    ...ARGON2_OPTIONS,
    memoryCost: 1024,
    timeCost: 1,
    parallelism: 1
};

async function createTestHash(value) {
    return argon2.hash(value, TEST_HASH_OPTIONS);
}

describe('dual password hashing', () => {
    const password = 'correct horse battery staple';

    beforeEach(() => {
        process.env.PASSWORD_PEPPER = TEST_PEPPER;
    });

    afterEach(() => {
        delete process.env.PASSWORD_PEPPER;
    });

    test('accepts passwords from 12 through 128 characters only', () => {
        expect(MIN_PASSWORD_LENGTH).toBe(12);
        expect(MAX_PASSWORD_LENGTH).toBe(128);
        expect(isValidPassword('a'.repeat(11))).toBe(false);
        expect(isValidPassword('a'.repeat(12))).toBe(true);
        expect(isValidPassword('a'.repeat(128))).toBe(true);
        expect(isValidPassword('a'.repeat(129))).toBe(false);
        expect(isValidPassword(123456789012)).toBe(false);
    });

    test('uses explicit Argon2id settings', () => {
        expect(ARGON2_OPTIONS.type).toBe(argon2.argon2id);
        expect(ARGON2_OPTIONS.memoryCost).toBe(65536);
        expect(ARGON2_OPTIONS.timeCost).toBe(3);
        expect(ARGON2_OPTIONS.parallelism).toBe(4);
        expect(ARGON2_OPTIONS.hashLength).toBe(32);
        expect(ARGON2_OPTIONS.version).toBe(0x13);
    });

    test('creates independent salt-only and peppered Argon2id hashes', async () => {
        const saltHash = await hashSaltPassword(password);
        const pepperHash = await hashPepperPassword(password);

        expect(saltHash).not.toBe(pepperHash);
        expect(saltHash).toMatch(/^\$argon2id\$/);
        expect(pepperHash).toMatch(/^\$argon2id\$/);
        await expect(verifySaltPassword(password, saltHash)).resolves.toBe(true);
        await expect(verifyPepperPassword(password, pepperHash)).resolves.toBe(true);
        await expect(verifySaltPassword('wrong password', saltHash)).resolves.toBe(false);
        await expect(verifyPepperPassword('wrong password', pepperHash)).resolves.toBe(false);
    }, 15000);

    test('requires the pepper for peppered hashing', async () => {
        delete process.env.PASSWORD_PEPPER;
        await expect(hashPepperPassword(password)).rejects.toThrow(
            'PASSWORD_PEPPER is not configured'
        );
    });

    test('verifies a legacy password-plus-pepper hash', async () => {
        const legacyHash = await createTestHash(`${TEST_PASSWORD}${TEST_PEPPER}`);

        await expect(verifyPassword(TEST_PASSWORD, legacyHash)).resolves.toBe(true);
    });

    test('rejects an incorrect legacy password', async () => {
        const legacyHash = await createTestHash(`${TEST_PASSWORD}${TEST_PEPPER}`);

        await expect(verifyPassword('incorrect controlled password', legacyHash)).resolves.toBe(false);
    });

    test('rejects a legacy password hash made with a different pepper', async () => {
        const legacyHash = await createTestHash(`${TEST_PASSWORD}different-controlled-pepper`);

        await expect(verifyPassword(TEST_PASSWORD, legacyHash)).resolves.toBe(false);
    });

    test('requires PASSWORD_PEPPER to verify legacy hashes', async () => {
        const legacyHash = await createTestHash(`${TEST_PASSWORD}${TEST_PEPPER}`);
        delete process.env.PASSWORD_PEPPER;

        await expect(verifyPassword(TEST_PASSWORD, legacyHash)).rejects.toThrow(
            'PASSWORD_PEPPER is not configured'
        );
    });

    test('verifies hashes created with the current pepper-plus-password format', async () => {
        const currentHash = await createTestHash(`${TEST_PEPPER}${TEST_PASSWORD}`);

        await expect(verifyPepperPassword(TEST_PASSWORD, currentHash)).resolves.toBe(true);
    });

    test('fails pepper verification when the stored value is invalid', async () => {
        await expect(verifyPepperPassword(password, 'not-a-password-hash')).rejects.toThrow();
    });
});
