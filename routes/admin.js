const express = require('express');
const { createHash } = require('crypto');
const { requireRole } = require('../middleware/authMiddleware');
const pool = require('../config/database');
const { safeLogError } = require('../utils/safeLog');

const router = express.Router();

router.get('/password-security', requireRole('admin'), async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT user_id, email, password_salt, salt_password_hash, pepper_password_hash
             FROM users
             WHERE password_salt IS NOT NULL
                OR salt_password_hash IS NOT NULL
                OR pepper_password_hash IS NOT NULL
             ORDER BY user_id`
        );

        res.json({
            pepper_hash: createHash('sha256').update(process.env.PASSWORD_PEPPER || '', 'utf8').digest('hex'),
            pepper_hash_algorithm: 'SHA-256',
            password_hash_algorithm: 'Argon2id',
            salts: result.rows.map((user) => ({
                user_id: user.user_id,
                email: user.email,
                salt: user.password_salt || 'Unavailable',
                salt_password_hash: user.salt_password_hash || 'Unavailable',
                pepper_password_hash: user.pepper_password_hash || 'Unavailable'
            }))
        });
    } catch (error) {
        safeLogError('PASSWORD SECURITY ERROR', error);
        res.status(500).json({ message: 'Could not retrieve password security information' });
    }
});


// ==============================
// GET ALL USERS
// ==============================
// Return account details needed by the administrator's user table.
router.get('/users', requireRole('admin'), async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT user_id, full_name, email, role, two_factor_enabled, created_at
             FROM users
             ORDER BY user_id`
        );

        res.json({
            message: 'User list retrieved successfully',
            users: result.rows
        });

    } catch (error) {
        safeLogError('ADMIN USERS ERROR', error);

        res.status(500).json({
            message: 'Could not retrieve users'
        });
    }
});


// ==============================
// CHANGE USER ROLE
// ==============================
// Change another account's role, then remove its old sessions so permissions refresh.
router.put('/users/:user_id/role', requireRole('admin'), async (req, res) => {
    try {
        const targetUserId = Number(req.params.user_id);
        const { role } = req.body;

        // Validate user ID
        if (!Number.isInteger(targetUserId)) {
            return res.status(400).json({
                message: 'Invalid user ID'
            });
        }

        // Validate role
        const allowedRoles = ['student', 'librarian', 'admin'];

        if (!allowedRoles.includes(role)) {
            return res.status(400).json({
                message: 'Invalid role. Allowed roles: student, librarian, admin'
            });
        }

        // Prevent admin from changing their own role
        if (targetUserId === req.session.user_id) {
            return res.status(403).json({
                message: 'You cannot change your own role'
            });
        }

        // Check that target user exists
        const userResult = await pool.query(
            `SELECT user_id, full_name, email, role
             FROM users
             WHERE user_id = $1`,
            [targetUserId]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        // Update role
        const updateResult = await pool.query(
            `WITH updated_user AS (
                UPDATE users
                SET role = $1
                WHERE user_id = $2
                RETURNING user_id, full_name, email, role
             ), revoked_sessions AS (
                DELETE FROM public.user_sessions
                WHERE sess->>'user_id' = $2::text
             )
             SELECT * FROM updated_user`,
            [role, targetUserId]
        );

        if (updateResult.rows.length === 0) {
            return res.status(404).json({ message: 'User not found' });
        }

        res.json({
            message: 'User role updated successfully',
            user: updateResult.rows[0]
        });

    } catch (error) {
        safeLogError('ROLE UPDATE ERROR', error);

        res.status(500).json({
            message: 'Could not update user role'
        });
    }
});


module.exports = router;
