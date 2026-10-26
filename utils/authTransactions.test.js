const {
    consumeEmailVerification,
    consumeLoginOtp
} = require('./authTransactions');
const { safeLogError } = require('./safeLog');

function fakePool({ expired = false, failUserUpdate = false } = {}) {
    const state = { code: '123456', used: false, verified: false, locked: false, commits: 0, rollbacks: 0, userReads: 0, events: [] };

    async function acquireLock() {
        while (state.locked) await new Promise(resolve => setTimeout(resolve, 0));
        state.locked = true;
    }

    return {
        state,
        connect: async () => ({
            async query(sql) {
                const query = sql.toLowerCase();
                if (query === 'begin') { state.events.push('BEGIN'); return {}; }
                if (query.includes('for update')) {
                    state.events.push('SELECT_FOR_UPDATE');
                    await acquireLock();
                    return state.used ? { rows: [] } : { rows: [{ id: 1, code: state.code, expires_at: expired ? new Date(Date.now() - 1) : new Date(Date.now() + 60_000) }] };
                }
                if (query.startsWith('update email_verification_codes') || query.startsWith('update two_factor_codes')) {
                    state.events.push('UPDATE_CODE');
                    if (state.used) return { rowCount: 0, rows: [] };
                    state.used = true;
                    return { rowCount: 1, rows: [] };
                }
                if (query.startsWith('update users')) {
                    state.events.push('UPDATE_USER');
                    if (failUserUpdate) throw new Error('raw PASSWORD_HASH database detail');
                    state.verified = true;
                    return { rowCount: 1, rows: [{ user_id: 1, full_name: 'Test', email: 'test@example.invalid', role: 'student' }] };
                }
                if (query.startsWith('select user_id')) { state.userReads += 1; return { rows: [{ user_id: 1, full_name: 'Test', email: 'test@example.invalid', role: 'student' }] }; }
                if (query === 'commit') { state.events.push('COMMIT'); state.commits += 1; state.locked = false; return {}; }
                if (query === 'rollback') { state.events.push('ROLLBACK'); state.rollbacks += 1; state.used = false; state.verified = false; state.locked = false; return {}; }
                throw new Error(`Unexpected test query: ${sql}`);
            },
            release() { state.locked = false; }
        })
    };
}

describe('transactional authentication code consumption', () => {
    test('only one concurrent email verification succeeds', async () => {
        const pool = fakePool();
        const results = await Promise.all([
            consumeEmailVerification(pool, 1, pool.state.code),
            consumeEmailVerification(pool, 1, pool.state.code)
        ]);
        expect(results.filter(result => result.ok)).toHaveLength(1);
        expect(pool.state.commits).toBe(1);
        expect(pool.state.events.filter(event => event === 'COMMIT')).toHaveLength(1);
    });

    test('email verification rolls back on user update failure', async () => {
        const pool = fakePool({ failUserUpdate: true });
        await expect(consumeEmailVerification(pool, 1, pool.state.code)).rejects.toThrow();
        expect(pool.state.used).toBe(false);
        expect(pool.state.verified).toBe(false);
        expect(pool.state.commits).toBe(0);
        expect(pool.state.rollbacks).toBe(1);
        expect(pool.state.events).toEqual(['BEGIN', 'SELECT_FOR_UPDATE', 'UPDATE_CODE', 'UPDATE_USER', 'ROLLBACK']);
    });

    test('only one concurrent OTP consumption succeeds', async () => {
        const pool = fakePool();
        const results = await Promise.all([
            consumeLoginOtp(pool, 1, pool.state.code),
            consumeLoginOtp(pool, 1, pool.state.code)
        ]);
        expect(results.filter(result => result.ok)).toHaveLength(1);
        expect(pool.state.commits).toBe(1);
        expect(pool.state.events.filter(event => event === 'COMMIT')).toHaveLength(1);
    });

    test('expired and reused OTPs cannot be consumed', async () => {
        const expired = fakePool({ expired: true });
        await expect(consumeLoginOtp(expired, 1, expired.state.code)).resolves.toEqual({ ok: false, reason: 'expired' });
        expect(expired.state.userReads).toBe(0);
        const reused = fakePool();
        await consumeLoginOtp(reused, 1, reused.state.code);
        await expect(consumeLoginOtp(reused, 1, reused.state.code)).resolves.toEqual({ ok: false, reason: 'missing' });
        expect(reused.state.userReads).toBe(1);
    });

    test('safe logging does not include raw error details', () => {
        const original = console.error;
        console.error = jest.fn();
        try {
            safeLogError('AUTH TEST', new Error('raw PASSWORD_HASH detail'));
            expect(console.error).toHaveBeenCalledWith('AUTH TEST [ERROR]');
        } finally {
            console.error = original;
        }
    });
});
