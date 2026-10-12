const express = require('express');
const pool = require('../config/database');
const { hashPassword, verifyPassword } = require('../utils/password');
const { generateOtp } = require('../utils/otp');
const {
    sendOtpEmail,
    sendVerificationEmail
} = require('../utils/mail');


const router = express.Router();

const shouldUseDebugOtp = () => {
    return process.env.ALLOW_DEBUG_OTP === 'true' || process.env.NODE_ENV !== 'production';
};

const buildDebugOtpResponse = (message, code, extra = {}) => ({
    ...extra,
    message,
    debug_code: code,
    dev_mode: true
});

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

// Hash password using Argon2 and PASSWORD_PEPPER
const passwordHash = await hashPassword(password);

        // Create unverified user
        const userResult = await pool.query(
            `INSERT INTO users
             (full_name, email, password_hash)
             VALUES ($1, $2, $3)
             RETURNING user_id, full_name, email, role`,
            [
                full_name.trim(),
                normalizedEmail,
                passwordHash
            ]
        );

        const user = userResult.rows[0];

        // Generate email verification code
        const verificationCode =
            generateOtp();

        // Store verification code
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

        console.error(
            'REGISTRATION ERROR:',
            error
        );

        res.status(500).json({
            message: 'Registration failed'
        });
    }
});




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
            `SELECT *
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

        // Check password FIRST
        const passwordCorrect = await verifyPassword(
            password,
            user.password_hash
        );

        if (!passwordCorrect) {
            return res.status(401).json({
                message: 'Invalid email or password'
            });
        }

        // ==========================================
        // EMAIL VERIFICATION CHECK
        // ==========================================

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

        // ==========================================
        // LOGIN 2FA
        // ==========================================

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

        console.error('LOGIN ERROR:', error);

        res.status(500).json({
            message: 'Unable to complete login'
        });
    }
});





router.post('/verify-otp', async (req, res) => {
    try {
        const { user_id, code } = req.body;

        if (!user_id || !code) {
            return res.status(400).json({
                message: 'User ID and OTP code are required'
            });
        }

        const submittedCode = String(code).trim();

        // Get the latest unused OTP for this user
        const result = await pool.query(
            `SELECT *
             FROM two_factor_codes
             WHERE user_id = $1
             AND used = FALSE
             ORDER BY created_at DESC
             LIMIT 1`,
            [user_id]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                message: 'No active OTP found'
            });
        }

        const otp = result.rows[0];

   const storedCode = String(otp.code).trim();

if (storedCode !== submittedCode) {
    return res.status(401).json({
        message: 'Invalid OTP'
    });
}

        // Check OTP expiry
        if (new Date() > new Date(otp.expires_at)) {
            return res.status(401).json({
                message: 'OTP has expired'
            });
        }

        // Mark OTP as used
        await pool.query(
            `UPDATE two_factor_codes
             SET used = TRUE
             WHERE id = $1`,
            [otp.id]
        );

   // Get the user's role
const userResult = await pool.query(
    `SELECT user_id, full_name, email, role
     FROM users
     WHERE user_id = $1`,
    [user_id]
);

if (userResult.rows.length === 0) {
    return res.status(404).json({
        message: 'User not found'
    });
}

const user = userResult.rows[0];

// Create a new session after successful 2FA
req.session.regenerate((err) => {
    if (err) {
        console.error('SESSION ERROR:', err);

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
            console.error('SESSION SAVE ERROR:', err);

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
        console.error('OTP VERIFICATION ERROR:', error);

        res.status(500).json({
            message: 'OTP verification failed'
        });
    }
});


// ==============================
// RESEND EMAIL VERIFICATION
// ==============================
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

        console.error(
            'RESEND VERIFICATION ERROR:',
            error
        );

        res.status(500).json({
            message:
                'Could not resend verification code'
        });
    }
});


//Session test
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
router.post('/verify-email', async (req, res) => {
    try {
        const { user_id, code } = req.body;

        if (!user_id || !code) {
            return res.status(400).json({
                message: 'User ID and verification code are required'
            });
        }

        const result = await pool.query(
            `SELECT *
             FROM email_verification_codes
             WHERE user_id = $1
             AND code = $2
             AND used = FALSE
             ORDER BY created_at DESC
             LIMIT 1`,
            [user_id, String(code).trim()]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                message: 'Invalid verification code'
            });
        }

        const verification = result.rows[0];

        // Check whether the code has expired
        if (new Date() > new Date(verification.expires_at)) {
            return res.status(401).json({
                message: 'Verification code has expired'
            });
        }

        // Mark the verification code as used
        await pool.query(
            `UPDATE email_verification_codes
             SET used = TRUE
             WHERE id = $1`,
            [verification.id]
        );

        // Mark the user's email as verified
        const userResult = await pool.query(
            `UPDATE users
             SET email_verified_at = CURRENT_TIMESTAMP
             WHERE user_id = $1
             RETURNING user_id, full_name, email, role`,
            [user_id]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        res.json({
            message: 'Email verified successfully',
            user: userResult.rows[0]
        });

    } catch (error) {
        console.error('EMAIL VERIFICATION ERROR:', error);

        res.status(500).json({
            message: 'Email verification failed'
        });
    }
});




/* ============================
   LOGOUT
   ============================ */

router.post('/logout', (req, res) => {
    if (!req.session) {
        return res.json({
            message: 'Logged out successfully'
        });
    }

    req.session.destroy((err) => {
        if (err) {
            console.error('LOGOUT ERROR:', err);

            return res.status(500).json({
                message: 'Could not log out'
            });
        }

        res.clearCookie('connect.sid');

        return res.json({
            message: 'Logged out successfully'
        });
    });
});



module.exports = router;