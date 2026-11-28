const mockPool = { query: jest.fn(), connect: jest.fn() };

jest.mock('../config/database', () => mockPool);
jest.mock('../utils/mail', () => ({
    sendOtpEmail: jest.fn(),
    sendVerificationEmail: jest.fn().mockResolvedValue(true)
}));
jest.mock('../config/runtime', () => ({ shouldUseDebugOtp: () => false }));
jest.mock('../utils/authTransactions', () => ({
    consumeEmailVerification: jest.fn(),
    consumeLoginOtp: jest.fn()
}));
jest.mock('../utils/password', () => ({
    ...jest.requireActual('../utils/password'),
    createPasswordSalt: jest.fn(() => 'fresh-app-salt'),
    hashSaltPassword: jest.fn().mockResolvedValue('fresh-salt-hash'),
    hashPepperPassword: jest.fn().mockResolvedValue('fresh-pepper-hash'),
    verifyPepperPassword: jest.fn().mockResolvedValue(true),
    verifySaltPassword: jest.fn().mockResolvedValue(true),
    verifyPassword: jest.fn().mockResolvedValue(true)
}));

const router = require('./auth');
const password = require('../utils/password');
const { sendOtpEmail, sendVerificationEmail } = require('../utils/mail');
const { consumeLoginOtp } = require('../utils/authTransactions');

const loginHandler = router.stack.find(
    layer => layer.route?.path === '/login' && layer.route.methods.post
).route.stack[0].handle;
const verifyOtpHandler = router.stack.find(
    layer => layer.route?.path === '/verify-otp' && layer.route.methods.post
).route.stack[0].handle;

function dualHashUser(overrides = {}) {
    return {
        user_id: 42,
        full_name: 'Test User',
        email: 'test@example.invalid',
        password_hash: 'pepper-hash',
        password_salt: null,
        salt_password_hash: 'existing-salt-hash',
        pepper_password_hash: 'pepper-hash',
        email_verified_at: null,
        role: 'student',
        ...overrides
    };
}

function makeResponse() {
    return {
        statusCode: 200,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

function setupLoginQueries(user, { repairRowCount = 1, repairError, onRepair } = {}) {
    mockPool.query.mockImplementation(async (sql, params) => {
        if (sql.includes('FROM users')) return { rows: [user] };
        if (sql.includes('SET password_salt = $1')) {
            if (repairError) throw repairError;
            onRepair?.(params);
            return { rowCount: repairRowCount };
        }
        if (sql.includes('UPDATE email_verification_codes')) return { rowCount: 1 };
        if (sql.includes('INSERT INTO email_verification_codes')) return { rowCount: 1 };
        if (sql.includes('UPDATE two_factor_codes')) return { rowCount: 1 };
        if (sql.includes('INSERT INTO two_factor_codes')) return { rowCount: 1 };
        throw new Error(`Unexpected query: ${sql}`);
    });
}

async function attemptLogin(user, options) {
    if (options?.configure !== false) setupLoginQueries(user, options);
    const response = makeResponse();

    await loginHandler({
        body: { email: user.email, password: options?.password || 'correct password' }
    }, response);
    return response;
}

describe('login with incomplete dual-hash records', () => {
    beforeEach(() => {
        mockPool.query.mockReset();
        mockPool.connect.mockReset();
        password.createPasswordSalt.mockClear();
        password.hashSaltPassword.mockClear();
        password.hashPepperPassword.mockClear();
        password.verifyPepperPassword.mockReset().mockResolvedValue(true);
        password.verifySaltPassword.mockReset().mockResolvedValue(true);
        password.verifyPassword.mockReset().mockResolvedValue(true);
        consumeLoginOtp.mockReset();
        sendOtpEmail.mockReset();
        sendVerificationEmail.mockClear();
    });

    test('repairs a missing application salt after the pepper hash verifies', async () => {
        const user = dualHashUser();
        const response = await attemptLogin(user);

        expect(password.verifyPepperPassword).toHaveBeenCalledWith('correct password', 'pepper-hash');
        expect(password.verifySaltPassword).not.toHaveBeenCalled();
        expect(password.createPasswordSalt).toHaveBeenCalledTimes(1);
        expect(password.hashSaltPassword).toHaveBeenCalledWith('correct password', 'fresh-app-salt');
        expect(mockPool.query).toHaveBeenCalledWith(
            expect.stringContaining('AND pepper_password_hash IS NOT DISTINCT FROM $7'),
            ['fresh-app-salt', 'fresh-salt-hash', 42, 'pepper-hash', null, 'existing-salt-hash', 'pepper-hash']
        );
        expect(response.statusCode).toBe(200);
        expect(response.body.verification_required).toBe(true);
        expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
    });

    test.each([
        ['empty', ''],
        ['whitespace-only', '   '],
        ['malformed non-empty', 'not-a-valid-salt']
    ])('repairs a %s application salt after pepper verification', async (_label, passwordSalt) => {
        const response = await attemptLogin(dualHashUser({ password_salt: passwordSalt }));

        expect(password.verifyPepperPassword).toHaveBeenCalledWith('correct password', 'pepper-hash');
        expect(password.verifySaltPassword).not.toHaveBeenCalled();
        expect(password.createPasswordSalt).toHaveBeenCalledTimes(1);
        expect(password.hashSaltPassword).toHaveBeenCalledWith('correct password', 'fresh-app-salt');
        expect(response.statusCode).toBe(200);
        expect(response.body.verification_required).toBe(true);
        expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
    });

    test('rejects login if the conditional repair finds a changed record', async () => {
        const response = await attemptLogin(dualHashUser(), { repairRowCount: 0 });

        expect(response.statusCode).toBe(401);
        expect(response.body.message).toBe('Invalid email or password');
        expect(sendVerificationEmail).not.toHaveBeenCalled();
        expect(mockPool.query).toHaveBeenCalledTimes(2);
    });

    test('does not repair when the pepper password is incorrect', async () => {
        password.verifyPepperPassword.mockResolvedValue(false);

        const response = await attemptLogin(dualHashUser());

        expect(response.statusCode).toBe(401);
        expect(password.createPasswordSalt).not.toHaveBeenCalled();
        expect(password.hashSaltPassword).not.toHaveBeenCalled();
        expect(sendVerificationEmail).not.toHaveBeenCalled();
        expect(mockPool.query).toHaveBeenCalledTimes(1);
    });

    test('fails closed when the pepper is not configured', async () => {
        password.verifyPepperPassword.mockRejectedValue(new Error('PASSWORD_PEPPER is not configured'));

        const response = await attemptLogin(dualHashUser());

        expect(response.statusCode).toBe(401);
        expect(password.createPasswordSalt).not.toHaveBeenCalled();
        expect(sendVerificationEmail).not.toHaveBeenCalled();
    });

    test('uses both hashes when the application salt is present', async () => {
        const response = await attemptLogin(dualHashUser({ password_salt: '0123456789abcdef0123456789abcdef' }));

        expect(response.statusCode).toBe(200);
        expect(password.verifyPepperPassword).toHaveBeenCalled();
        expect(password.verifySaltPassword).toHaveBeenCalledWith(
            'correct password',
            'existing-salt-hash',
            '0123456789abcdef0123456789abcdef'
        );
        expect(password.createPasswordSalt).not.toHaveBeenCalled();
        expect(mockPool.query).not.toHaveBeenCalledWith(
            expect.stringContaining('SET password_salt = $1'),
            expect.anything()
        );
    });

    test('rejects a valid-salt account when pepper verification fails', async () => {
        password.verifyPepperPassword.mockResolvedValue(false);

        const response = await attemptLogin(dualHashUser({ password_salt: '0123456789abcdef0123456789abcdef' }));

        expect(password.verifyPepperPassword).toHaveBeenCalledWith('correct password', 'pepper-hash');
        expect(password.verifySaltPassword).not.toHaveBeenCalled();
        expect(response.statusCode).toBe(401);
        expect(response.body.message).toBe('Invalid email or password');
        expect(password.createPasswordSalt).not.toHaveBeenCalled();
        expect(sendVerificationEmail).not.toHaveBeenCalled();
    });

    test('rejects a valid-salt account when application-salt verification fails', async () => {
        password.verifySaltPassword.mockResolvedValue(false);

        const response = await attemptLogin(dualHashUser({ password_salt: '0123456789abcdef0123456789abcdef' }));

        expect(password.verifyPepperPassword).toHaveBeenCalledWith('correct password', 'pepper-hash');
        expect(password.verifySaltPassword).toHaveBeenCalledWith(
            'correct password',
            'existing-salt-hash',
            '0123456789abcdef0123456789abcdef'
        );
        expect(response.statusCode).toBe(401);
        expect(response.body.message).toBe('Invalid email or password');
        expect(password.createPasswordSalt).not.toHaveBeenCalled();
        expect(sendVerificationEmail).not.toHaveBeenCalled();
    });

    test.each([
        { salt_password_hash: null, pepper_password_hash: 'pepper-hash' },
        { salt_password_hash: 'salt-hash', pepper_password_hash: null }
    ])('fails safely for incomplete password record %p', async overrides => {
        const response = await attemptLogin(dualHashUser(overrides));

        expect(response.statusCode).toBe(401);
        expect(password.verifyPepperPassword).not.toHaveBeenCalled();
        expect(password.verifySaltPassword).not.toHaveBeenCalled();
        expect(password.verifyPassword).not.toHaveBeenCalled();
        expect(sendVerificationEmail).not.toHaveBeenCalled();
    });

    test('stops authentication when the repair query fails', async () => {
        const response = await attemptLogin(dualHashUser(), {
            repairError: new Error('database unavailable')
        });

        expect(response.statusCode).toBe(401);
        expect(sendVerificationEmail).not.toHaveBeenCalled();
    });

    test('prevents concurrent repairs from both authenticating stale data', async () => {
        const storedRecord = dualHashUser();
        let repaired = false;
        const repairAttempts = [];
        mockPool.query.mockImplementation(async (sql, params) => {
            if (sql.includes('FROM users')) return { rows: [dualHashUser()] };
            if (sql.includes('SET password_salt = $1')) {
                repairAttempts.push(params);
                if (repaired) return { rowCount: 0 };
                repaired = true;
                return { rowCount: 1 };
            }
            if (sql.includes('UPDATE email_verification_codes')) return { rowCount: 1 };
            if (sql.includes('INSERT INTO email_verification_codes')) return { rowCount: 1 };
            throw new Error(`Unexpected query: ${sql}`);
        });

        const [first, second] = await Promise.all([
            attemptLogin(dualHashUser(), { configure: false }),
            attemptLogin(dualHashUser(), { configure: false })
        ]);

        expect(repairAttempts).toHaveLength(2);
        expect([first.statusCode, second.statusCode].sort()).toEqual([200, 401]);
        expect(sendVerificationEmail).toHaveBeenCalledTimes(1);
    });

    test('rejects a stale repair and preserves a concurrent password change', async () => {
        const originalRecord = dualHashUser();
        const newerRecord = dualHashUser({
            password_hash: 'new-pepper-hash',
            password_salt: 'new-app-salt',
            salt_password_hash: 'new-salt-hash',
            pepper_password_hash: 'new-pepper-hash'
        });
        let databaseRecord = { ...originalRecord };
        let readRecord;
        let repairParams;

        password.verifyPepperPassword.mockImplementation(async (submittedPassword, storedHash) => {
            expect(submittedPassword).toBe('correct password');
            expect(storedHash).toBe(originalRecord.pepper_password_hash);
            return true;
        });
        mockPool.query.mockImplementation(async (sql, params) => {
            if (sql.includes('FROM users')) {
                readRecord = { ...databaseRecord };
                return { rows: [readRecord] };
            }
            if (sql.includes('SET password_salt = $1')) {
                repairParams = params;
                databaseRecord = { ...newerRecord };

                const [, , userId, oldPasswordHash, oldPasswordSalt, oldSaltHash, oldPepperHash] = params;
                const matchesReadRecord = databaseRecord.user_id === userId
                    && databaseRecord.password_hash === oldPasswordHash
                    && databaseRecord.password_salt === oldPasswordSalt
                    && databaseRecord.salt_password_hash === oldSaltHash
                    && databaseRecord.pepper_password_hash === oldPepperHash;

                if (!matchesReadRecord) return { rowCount: 0 };
                databaseRecord.password_salt = params[0];
                databaseRecord.salt_password_hash = params[1];
                return { rowCount: 1 };
            }
            if (sql.includes('UPDATE email_verification_codes')) return { rowCount: 1 };
            if (sql.includes('INSERT INTO email_verification_codes')) return { rowCount: 1 };
            throw new Error(`Unexpected query: ${sql}`);
        });

        const response = await attemptLogin(originalRecord, { configure: false });

        expect(readRecord).toEqual(originalRecord);
        expect(password.verifyPepperPassword).toHaveBeenCalledWith(
            'correct password',
            originalRecord.pepper_password_hash
        );
        expect(repairParams).toEqual([
            'fresh-app-salt',
            'fresh-salt-hash',
            originalRecord.user_id,
            originalRecord.password_hash,
            originalRecord.password_salt,
            originalRecord.salt_password_hash,
            originalRecord.pepper_password_hash
        ]);
        expect(response.statusCode).toBe(401);
        expect(response.body.message).toBe('Invalid email or password');
        expect(sendVerificationEmail).not.toHaveBeenCalled();
        expect(databaseRecord).toEqual(newerRecord);
    });
});

describe('authentication flow after password verification', () => {
    beforeEach(() => {
        mockPool.query.mockReset();
        mockPool.connect.mockReset();
        password.verifyPepperPassword.mockReset().mockResolvedValue(true);
        password.verifySaltPassword.mockReset().mockResolvedValue(true);
        password.verifyPassword.mockReset().mockResolvedValue(true);
        consumeLoginOtp.mockReset();
        sendOtpEmail.mockReset();
        sendVerificationEmail.mockClear();
    });

    test('legacy-only accounts use the conditional migration path', async () => {
        const client = {
            query: jest.fn()
                .mockResolvedValueOnce({})
                .mockResolvedValueOnce({ rowCount: 1 })
                .mockResolvedValueOnce({}),
            release: jest.fn()
        };
        mockPool.connect.mockResolvedValue(client);
        const user = dualHashUser({
            password_hash: 'legacy-hash',
            password_salt: null,
            salt_password_hash: null,
            pepper_password_hash: null
        });
        setupLoginQueries(user);

        const response = await attemptLogin(user);

        expect(response.statusCode).toBe(200);
        expect(password.verifyPassword).toHaveBeenCalledWith('correct password', 'legacy-hash');
        expect(mockPool.connect).toHaveBeenCalledTimes(1);
        expect(client.query).toHaveBeenCalledWith(
            expect.stringContaining('AND salt_password_hash IS NULL'),
            expect.any(Array)
        );
    });

    test('NULL newer hash columns reject an incorrect legacy password without migration', async () => {
        password.verifyPassword.mockResolvedValue(false);
        const user = dualHashUser({
            password_salt: null,
            salt_password_hash: null,
            pepper_password_hash: null
        });

        const response = await attemptLogin(user, { password: 'incorrect password' });

        expect(password.verifyPassword).toHaveBeenCalledWith('incorrect password', 'pepper-hash');
        expect(response.statusCode).toBe(401);
        expect(mockPool.connect).not.toHaveBeenCalled();
        expect(sendVerificationEmail).not.toHaveBeenCalled();
    });

    test('populated newer hash columns verify both pepper and application-salt hashes', async () => {
        const user = dualHashUser({ password_salt: '0123456789abcdef0123456789abcdef' });

        const response = await attemptLogin(user);

        expect(password.verifyPepperPassword).toHaveBeenCalledWith('correct password', 'pepper-hash');
        expect(password.verifySaltPassword).toHaveBeenCalledWith(
            'correct password',
            'existing-salt-hash',
            '0123456789abcdef0123456789abcdef'
        );
        expect(response.statusCode).toBe(200);
    });

    test('legacy fallback cannot accept a partially migrated account', async () => {
        const response = await attemptLogin(dualHashUser({
            salt_password_hash: null,
            pepper_password_hash: 'pepper-hash'
        }));

        expect(response.statusCode).toBe(401);
        expect(password.verifyPassword).not.toHaveBeenCalled();
        expect(sendVerificationEmail).not.toHaveBeenCalled();
    });

    test.each([
        { ok: false, reason: 'invalid' },
        { ok: false, reason: 'expired' }
    ])('does not authenticate after OTP result %p', async result => {
        consumeLoginOtp.mockResolvedValue(result);
        const regenerate = jest.fn();
        const response = makeResponse();

        await verifyOtpHandler(
            { body: { user_id: 42, code: '123456' }, session: { regenerate } },
            response
        );

        expect(response.statusCode).toBe(401);
        expect(regenerate).not.toHaveBeenCalled();
    });

    test('regenerates and saves the session only after successful OTP verification', async () => {
        consumeLoginOtp.mockResolvedValue({
            ok: true,
            user: { user_id: 42, full_name: 'Test User', email: 'test@example.invalid', role: 'student' }
        });
        const save = jest.fn(callback => callback());
        const regenerate = jest.fn(callback => callback());
        const response = makeResponse();
        const session = { regenerate, save };

        await verifyOtpHandler({ body: { user_id: 42, code: '123456' }, session }, response);

        expect(regenerate).toHaveBeenCalledTimes(1);
        expect(save).toHaveBeenCalledTimes(1);
        expect(response.statusCode).toBe(200);
        expect(response.body.message).toBe('Two-factor authentication successful');
    });
});
