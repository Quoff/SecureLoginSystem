const express = require('express');
const pool = require('../config/database');
const {
    hashSaltPassword,
    hashPepperPassword,
    createPasswordSalt,
    isValidPasswordSalt,
    isValidPassword,
    verifySaltPassword,
    verifyPepperPassword,
    verifyPassword
} = require('../utils/password');
const { generateOtp } = require('../utils/otp');
const {
    sendOtpEmail,
    sendVerificationEmail
} = require('../utils/mail');
const { shouldUseDebugOtp } = require('../config/runtime');
const {
    consumeEmailVerification,
    consumeLoginOtp
} = require('../utils/authTransactions');
const { safeLogError } = require('../utils/safeLog');
const { requireAuth } = require('../middleware/authMiddleware');


const router = express.Router();

// Let an authenticated member change their own password after proving the current one.
// The password is stored as two independent Argon2id hashes; the pepper stays server-side.
router.post('/change-password', requireAuth, async (req, res) => {
    const { current_password: currentPassword, new_password: newPassword } = req.body || {};

    if (typeof currentPassword !== 'string' || currentPassword.length > 128 || !isValidPassword(newPassword)) {
        return res.status(400).json({ message: 'Enter your current password and a new password of 12 to 128 characters' });
    }

    let client;
    try {
        const currentResult = await pool.query(
            `SELECT password_hash, password_salt, salt_password_hash, pepper_password_hash
             FROM users WHERE user_id = $1`,
            [req.session.user_id]
        );
        if (!currentResult.rows.length) {
            return res.status(401).json({ message: 'Account not found' });
        }

        const stored = currentResult.rows[0];
        let valid = false;
        if (stored.salt_password_hash && stored.pepper_password_hash) {
            const [saltOk, pepperOk] = await Promise.all([
                verifySaltPassword(currentPassword, stored.salt_password_hash, stored.password_salt),
                verifyPepperPassword(currentPassword, stored.pepper_password_hash)
            ]);
            valid = saltOk && pepperOk;
        } else if (!stored.salt_password_hash && !stored.pepper_password_hash && stored.password_hash) {
            valid = await verifyPassword(currentPassword, stored.password_hash);
        }
        if (!valid) return res.status(401).json({ message: 'Current password is incorrect' });

        const passwordSalt = createPasswordSalt();
        const [saltHash, pepperHash] = await Promise.all([
            hashSaltPassword(newPassword, passwordSalt),
            hashPepperPassword(newPassword)
        ]);

        client = await pool.connect();
        await client.query('BEGIN');
        const updated = await client.query(
            `UPDATE users
             SET password_hash = $1, password_salt = $2, salt_password_hash = $3, pepper_password_hash = $1
             WHERE user_id = $4
               AND password_hash IS NOT DISTINCT FROM $5
               AND password_salt IS NOT DISTINCT FROM $6
               AND salt_password_hash IS NOT DISTINCT FROM $7
               AND pepper_password_hash IS NOT DISTINCT FROM $8`,
            [pepperHash, passwordSalt, saltHash, req.session.user_id, stored.password_hash, stored.password_salt, stored.salt_password_hash, stored.pepper_password_hash]
        );
        if (updated.rowCount !== 1) {
            await client.query('ROLLBACK');
            return res.status(409).json({ message: 'Password changed elsewhere. Sign in again and retry.' });
        }
        // Keep this verified session so the user can continue; revoke the account's other sessions.
        await client.query(
            `DELETE FROM public.user_sessions
             WHERE sess->>'user_id' = $1 AND sid <> $2`,
            [String(req.session.user_id), req.sessionID]
        );
        await client.query('COMMIT');
        return res.json({ message: 'Password updated. Other signed-in sessions have been ended.' });
    } catch (error) {
        if (client) {
            try { await client.query('ROLLBACK'); } catch (rollbackError) { safeLogError('PASSWORD UPDATE ROLLBACK ERROR', rollbackError); }
        }
        safeLogError('CHANGE PASSWORD ERROR', error);
        return res.status(500).json({ message: 'Could not update password' });
    } finally {
        client?.release();
    }
});

const buildDebugOtpResponse = (message, code, extra = {}) => ({
    ...extra,
    message,
    debug_code: code,
    dev_mode: true
});

async function migrateLegacyPassword(userId, legacyHash, password) {
    const passwordSalt = createPasswordSalt();
    const saltPasswordHash = await hashSaltPassword(password, passwordSalt);
    const pepperPasswordHash = await hashPepperPassword(password);
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const result = await client.query(
            `UPDATE users
             SET password_salt = $1,
                 salt_password_hash = $2,
                 pepper_password_hash = $3
             WHERE user_id = $4
             AND password_hash = $5
             AND salt_password_hash IS NULL
             AND pepper_password_hash IS NULL`,
            [passwordSalt, saltPasswordHash, pepperPasswordHash, userId, legacyHash]
        );

        await client.query('COMMIT');
        return result.rowCount === 1;
    } catch (error) {
        try {
            await client.query('ROLLBACK');
        } catch (rollbackError) {
            safeLogError('PASSWORD MIGRATION ROLLBACK ERROR', rollbackError);
        }

        safeLogError('PASSWORD MIGRATION ERROR', error);
        return false;
    } finally {
        client.release();
    }
}

// Create the account first, then require the owner to verify their email.
router.post('/register', async (req, res) => {
    try {

        const {
            full_name,
            email,
            password
        } = req.body;

        if (!full_name || !email || !password) {
            return res.status(400).json({
                message: 'All fields are required'
            });
        }

        if (!isValidPassword(password)) {
            return res.status(400).json({
                message: 'Password must be between 12 and 128 characters'
            });
        }

        const normalizedEmail =
            email.trim().toLowerCase();

        // Check email format
        const emailPattern =
            /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailPattern.test(normalizedEmail)) {
            return res.status(400).json({
                message: 'Please enter a valid email address'
            });
        }

        // Check whether email already exists
        const existingUser = await pool.query(
            `SELECT user_id, email_verified_at
             FROM users
             WHERE email = $1`,
            [normalizedEmail]
        );

        if (existingUser.rows.length > 0) {
            return res.status(409).json({
                message: 'Email already registered'
            });
        }

        // Store two independent encoded Argon2id hashes, never the original password.
        const passwordSalt = createPasswordSalt();
        const saltPasswordHash = await hashSaltPassword(password, passwordSalt);
        const pepperPasswordHash = await hashPepperPassword(password);

        const client = await pool.connect();
        let user;
        const verificationCode = generateOtp();

        try {
            await client.query('BEGIN');

            // Keep user creation and its verification code atomic.
            const userResult = await client.query(
                `INSERT INTO users
                 (full_name, email, password_hash, password_salt, salt_password_hash, pepper_password_hash)
                 VALUES ($1, $2, $3, $4, $5, $3)
                 RETURNING user_id, full_name, email, role`,
                [
                    full_name.trim(),
                    normalizedEmail,
                    pepperPasswordHash,
                    passwordSalt,
                    saltPasswordHash
                ]
            );

            user = userResult.rows[0];

            await client.query(
                `INSERT INTO email_verification_codes
                 (user_id, code, expires_at)
                 VALUES
                 ($1, $2, CURRENT_TIMESTAMP + INTERVAL '10 minutes')`,
                [user.user_id, verificationCode]
            );

            await client.query('COMMIT');
        } catch (error) {
            try {
                await client.query('ROLLBACK');
            } catch (rollbackError) {
                safeLogError('REGISTRATION ROLLBACK ERROR', rollbackError);
            }
            throw error;
        } finally {
            client.release();
        }

        // Send code to real email
        const registrationEmailSent = await sendVerificationEmail(
            user.email,
            verificationCode
        );

        if (!registrationEmailSent) {
            if (shouldUseDebugOtp()) {
                return res.status(200).json(buildDebugOtpResponse(
                    'Development mode: use this code to verify your email.',
                    verificationCode,
                    { user_id: user.user_id, verification_required: true }
                ));
            }

            return res.status(503).json({
                message: 'Unable to send the verification email right now. Please try again in a moment.'
            });
        }

        res.status(201).json({
            message:
                'Registration successful. Please verify your email.',
            user_id: user.user_id
        });

    } catch (error) {

        safeLogError('REGISTRATION ERROR', error);

        res.status(500).json({
            message: 'Registration failed'
        });
    }
});

//LOGIN

// Check the password before issuing either an email-verification or login code.
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        if (!email || !password) {
            return res.status(400).json({
                message: 'Email and password are required'
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        // Find user
        const result = await pool.query(
            `SELECT user_id, full_name, email, password_hash, password_salt,
                    salt_password_hash, pepper_password_hash,
                    email_verified_at, role
             FROM users
             WHERE email = $1`,
            [normalizedEmail]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                message: 'Invalid email or password'
            });
        }

        const user = result.rows[0];

        let passwordCorrect = false;
        let legacyPassword = false;

        if (user.salt_password_hash && user.pepper_password_hash) {
            try {
                const pepperPasswordCorrect = await verifyPepperPassword(password, user.pepper_password_hash);
                const hasValidApplicationSalt = isValidPasswordSalt(user.password_salt);

                if (pepperPasswordCorrect && !hasValidApplicationSalt) {
                    const passwordSalt = createPasswordSalt();
                    const saltPasswordHash = await hashSaltPassword(password, passwordSalt);
                    const repaired = await pool.query(
                        `UPDATE users
                         SET password_salt = $1,
                             salt_password_hash = $2
                         WHERE user_id = $3
                           AND password_hash IS NOT DISTINCT FROM $4
                           AND password_salt IS NOT DISTINCT FROM $5
                           AND salt_password_hash IS NOT DISTINCT FROM $6
                           AND pepper_password_hash IS NOT DISTINCT FROM $7`,
                        [passwordSalt, saltPasswordHash, user.user_id, user.password_hash, user.password_salt, user.salt_password_hash, user.pepper_password_hash]
                    );
                    passwordCorrect = repaired.rowCount === 1;
                } else if (pepperPasswordCorrect) {
                    passwordCorrect = await verifySaltPassword(
                        password,
                        user.salt_password_hash,
                        user.password_salt
                    );
                }
            } catch (error) {
                passwordCorrect = false;
            }
        } else if (!user.salt_password_hash && !user.pepper_password_hash) {
            try {
                passwordCorrect = await verifyPassword(password, user.password_hash);
                legacyPassword = passwordCorrect;
            } catch (error) {
                passwordCorrect = false;
            }
        }

        if (!passwordCorrect) {
            return res.status(401).json({
                message: 'Invalid email or password'
            });
        }

        if (legacyPassword) {
            await migrateLegacyPassword(user.user_id, user.password_hash, password);
        }

        // Unverified accounts must verify their email before they can complete login.

        if (!user.email_verified_at) {

            // Disable previous verification codes
            await pool.query(
                `UPDATE email_verification_codes
                 SET used = TRUE
                 WHERE user_id = $1
                 AND used = FALSE`,
                [user.user_id]
            );

            // Generate new verification code
            const verificationCode = generateOtp();

            // Store new verification code
            await pool.query(
                `INSERT INTO email_verification_codes
                 (user_id, code, expires_at)
                 VALUES
                 ($1, $2, CURRENT_TIMESTAMP + INTERVAL '10 minutes')`,
                [
                    user.user_id,
                    verificationCode
                ]
            );

            // Send verification code
            const verificationEmailSent = await sendVerificationEmail(
                user.email,
                verificationCode
            );

            if (!verificationEmailSent) {
                if (shouldUseDebugOtp()) {
                    return res.status(200).json(buildDebugOtpResponse(
                        'Development mode: use this code to verify your email.',
                        verificationCode,
                        { verification_required: true, user_id: user.user_id }
                    ));
                }

                return res.status(503).json({
                    message: 'Unable to send the verification email right now. Please try again in a moment.'
                });
            }

            return res.json({
                message: 'A verification code has been sent to your email.',
                verification_required: true,
                user_id: user.user_id
            });
        }

        // A verified account must also enter a fresh, short-lived second-factor code.

        // Disable previous login OTPs
        await pool.query(
            `UPDATE two_factor_codes
             SET used = TRUE
             WHERE user_id = $1
             AND used = FALSE`,
            [user.user_id]
        );

        // Generate login OTP
        const otp = generateOtp();

        // Store login OTP
        await pool.query(
            `INSERT INTO two_factor_codes
             (user_id, code, expires_at)
             VALUES
             ($1, $2, CURRENT_TIMESTAMP + INTERVAL '60 seconds')`,
            [
                user.user_id,
                otp
            ]
        );

        // Send login OTP
        const otpEmailSent = await sendOtpEmail(
            user.email,
            otp
        );

        if (!otpEmailSent) {
            if (shouldUseDebugOtp()) {
                return res.status(200).json(buildDebugOtpResponse(
                    'Development mode: use this code to complete login.',
                    otp,
                    { verification_required: false, user_id: user.user_id }
                ));
            }

            return res.status(503).json({
                message: 'Unable to send the verification code right now. Please try again in a moment.'
            });
        }

        return res.json({
            message: 'A verification code has been sent to your email.',
            verification_required: false,
            user_id: user.user_id
        });

    } catch (error) {

        safeLogError('LOGIN ERROR', error);

        res.status(500).json({
            message: 'Unable to complete login'
        });
    }
});





// Validate the latest unused login code, then create the authenticated session.
router.post('/verify-otp', async (req, res) => {
    try {
        const { user_id, code } = req.body;

        if (!user_id || !code) {
            return res.status(400).json({
                message: 'User ID and OTP code are required'
            });
        }

        const result = await consumeLoginOtp(
            pool,
            user_id,
            String(code).trim()
        );

        if (!result.ok && result.reason === 'missing') {
            return res.status(401).json({
                message: 'No active OTP found'
            });
        }

        if (!result.ok && result.reason === 'expired') {
            return res.status(401).json({
                message: 'OTP has expired'
            });
        }

        if (!result.ok && result.reason === 'user_not_found') {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        if (!result.ok) {
            return res.status(401).json({
                message: 'Invalid OTP'
            });
        }

        const user = result.user;

// Give each successful login a new session ID so an old one cannot be reused.
req.session.regenerate((err) => {
    if (err) {
        safeLogError('SESSION ERROR', err);

        return res.status(500).json({
            message: 'Could not create login session'
        });
    }

    req.session.user_id = user.user_id;
    req.session.full_name = user.full_name;
    req.session.email = user.email;
    req.session.role = user.role;

    req.session.save((err) => {
        if (err) {
            safeLogError('SESSION SAVE ERROR', err);

            return res.status(500).json({
                message: 'Could not save login session'
            });
        }

        res.json({
            message: 'Two-factor authentication successful',
            user: {
                user_id: user.user_id,
                full_name: user.full_name,
                email: user.email,
                role: user.role
            }
        });
    });
});

    } catch (error) {
        safeLogError('OTP VERIFICATION ERROR', error);

        res.status(500).json({
            message: 'OTP verification failed'
        });
    }
});


// ==============================
// RESEND EMAIL VERIFICATION
// ==============================
// Send a new code without revealing whether an email address has an account.
router.post('/resend-email-verification', async (req, res) => {
    try {

        const {
            email
        } = req.body;

        if (!email) {
            return res.status(400).json({
                message: 'Email is required'
            });
        }

        const normalizedEmail =
            email.trim().toLowerCase();

        const userResult = await pool.query(
            `SELECT user_id, email, email_verified_at
             FROM users
             WHERE email = $1`,
            [normalizedEmail]
        );

        // Generic response prevents revealing too much
        if (userResult.rows.length === 0) {
            return res.json({
                message:
                    'If the account exists and needs verification, a new code has been sent.'
            });
        }

        const user =
            userResult.rows[0];

        if (user.email_verified_at) {
            return res.json({
                message: 'Email is already verified.'
            });
        }

        // Invalidate older codes
        await pool.query(
            `UPDATE email_verification_codes
             SET used = TRUE
             WHERE user_id = $1
             AND used = FALSE`,
            [user.user_id]
        );

        const verificationCode =
            generateOtp();

        await pool.query(
            `INSERT INTO email_verification_codes
             (user_id, code, expires_at)
             VALUES
             ($1, $2, CURRENT_TIMESTAMP + INTERVAL '10 minutes')`,
            [
                user.user_id,
                verificationCode
            ]
        );

        const resendEmailSent = await sendVerificationEmail(
            user.email,
            verificationCode
        );

        if (!resendEmailSent) {
            if (shouldUseDebugOtp()) {
                return res.status(200).json(buildDebugOtpResponse(
                    'Development mode: use this code to verify your email.',
                    verificationCode,
                    { message: 'If the account needs verification, a new code has been sent.' }
                ));
            }

            return res.status(503).json({
                message: 'Unable to send the verification email right now. Please try again in a moment.'
            });
        }

        res.json({
            message:
                'If the account needs verification, a new code has been sent.'
        });

    } catch (error) {

        safeLogError('RESEND VERIFICATION ERROR', error);

        res.status(500).json({
            message:
                'Could not resend verification code'
        });
    }
});


// Return the current session profile so browser pages can check login status.
router.get('/me', (req, res) => {
    if (!req.session.user_id) {
        return res.status(401).json({
            message: 'Not logged in'
        });
    }

    res.json({
        message: 'You are logged in',
        user: {
            user_id: req.session.user_id,
            full_name: req.session.full_name,
            email: req.session.email,
            role: req.session.role
        }
    });
});

// ==============================
// VERIFY EMAIL
// ==============================
// Mark the account's email as verified only after an active code is confirmed.
router.post('/verify-email', async (req, res) => {
    try {
        const { user_id, code } = req.body;

        if (!user_id || !code) {
            return res.status(400).json({
                message: 'User ID and verification code are required'
            });
        }

        const result = await consumeEmailVerification(
            pool,
            user_id,
            String(code).trim()
        );

        if (!result.ok && result.reason === 'invalid_code') {
            return res.status(401).json({
                message: 'Invalid verification code'
            });
        }

        if (!result.ok && result.reason === 'expired') {
            return res.status(401).json({
                message: 'Verification code has expired'
            });
        }

        if (!result.ok && result.reason === 'user_not_found') {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        if (!result.ok) {
            return res.status(401).json({
                message: 'Invalid verification code'
            });
        }

        res.json({
            message: 'Email verified successfully',
            user: result.user
        });

    } catch (error) {
        safeLogError('EMAIL VERIFICATION ERROR', error);

        res.status(500).json({
            message: 'Email verification failed'
        });
    }
});




/* ============================
   LOGOUT
   ============================ */

// Destroy server-side session data and clear the browser's session cookie.
router.post('/logout', (req, res) => {
    if (!req.session) {
        return res.json({
            message: 'Logged out successfully'
        });
    }

    req.session.destroy((err) => {
        if (err) {
            safeLogError('LOGOUT ERROR', err);

            return res.status(500).json({
                message: 'Could not log out'
            });
        }

        res.clearCookie('securelogin.sid');

        return res.json({
            message: 'Logged out successfully'
        });
    });
});



module.exports = router;
