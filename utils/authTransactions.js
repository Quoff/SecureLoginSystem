const { safeLogError } = require('./safeLog');

async function rollback(client) {
    try {
        await client.query('ROLLBACK');
    } catch (error) {
        safeLogError('AUTH TRANSACTION ROLLBACK ERROR', error);
    }
}

async function consumeEmailVerification(pool, userId, submittedCode) {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');
        const codeResult = await client.query(
            `SELECT id, expires_at
             FROM email_verification_codes
             WHERE user_id = $1 AND code = $2 AND used = FALSE
             ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
            [userId, submittedCode]
        );

        if (codeResult.rows.length === 0) {
            await rollback(client);
            return { ok: false, reason: 'invalid_code' };
        }

        if (new Date() > new Date(codeResult.rows[0].expires_at)) {
            await rollback(client);
            return { ok: false, reason: 'expired' };
        }

        const consumeResult = await client.query(
            `UPDATE email_verification_codes SET used = TRUE
             WHERE id = $1 AND used = FALSE`,
            [codeResult.rows[0].id]
        );

        if (consumeResult.rowCount !== 1) {
            await rollback(client);
            return { ok: false, reason: 'invalid_code' };
        }

        const userResult = await client.query(
            `UPDATE users SET email_verified_at = CURRENT_TIMESTAMP
             WHERE user_id = $1
             RETURNING user_id, full_name, email, role`,
            [userId]
        );

        if (userResult.rows.length === 0) {
            await rollback(client);
            return { ok: false, reason: 'user_not_found' };
        }

        await client.query('COMMIT');
        return { ok: true, user: userResult.rows[0] };
    } catch (error) {
        await rollback(client);
        throw error;
    } finally {
        client.release();
    }
}

async function consumeLoginOtp(pool, userId, submittedCode) {
    const client = await pool.connect();

    try {
        await client.query('BEGIN');
        const otpResult = await client.query(
            `SELECT id, code, expires_at
             FROM two_factor_codes
             WHERE user_id = $1 AND used = FALSE
             ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
            [userId]
        );

        if (otpResult.rows.length === 0) {
            await rollback(client);
            return { ok: false, reason: 'missing' };
        }

        const otp = otpResult.rows[0];
        if (String(otp.code).trim() !== submittedCode) {
            await rollback(client);
            return { ok: false, reason: 'invalid' };
        }
        if (new Date() > new Date(otp.expires_at)) {
            await rollback(client);
            return { ok: false, reason: 'expired' };
        }

        const consumeResult = await client.query(
            `UPDATE two_factor_codes SET used = TRUE
             WHERE id = $1 AND used = FALSE`,
            [otp.id]
        );

        if (consumeResult.rowCount !== 1) {
            await rollback(client);
            return { ok: false, reason: 'invalid' };
        }

        const userResult = await client.query(
            `SELECT user_id, full_name, email, role
             FROM users WHERE user_id = $1`,
            [userId]
        );

        if (userResult.rows.length === 0) {
            await rollback(client);
            return { ok: false, reason: 'user_not_found' };
        }

        await client.query('COMMIT');
        return { ok: true, user: userResult.rows[0] };
    } catch (error) {
        await rollback(client);
        throw error;
    } finally {
        client.release();
    }
}

module.exports = {
    consumeEmailVerification,
    consumeLoginOtp
};
