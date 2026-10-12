const express = require('express');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');
const pool = require('../config/database');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
    try {
        const user = {
            user_id: req.session.user_id,
            full_name: req.session.full_name,
            email: req.session.email,
            role: req.session.role
        };
        const isStaff = user.role !== 'student';
        const result = await pool.query(
            `SELECT
                (SELECT COALESCE(SUM(available_quantity), 0)::int FROM books) AS books_available,
                (SELECT COUNT(*)::int FROM borrowings
                 WHERE status = 'borrowed' AND ($1::boolean OR user_id = $2)) AS active_borrowings,
                (SELECT COUNT(*)::int FROM borrowings
                 WHERE status = 'borrowed' AND due_at <= CURRENT_TIMESTAMP + INTERVAL '3 days'
                         AND ($1::boolean OR user_id = $2)) AS due_soon`,
            [isStaff, user.user_id]
        );

        res.json({
            message: 'Welcome to your dashboard',
            user,
            stats: result.rows[0]
        });
    } catch (error) {
        console.error('DASHBOARD SUMMARY ERROR:', error);
        res.status(500).json({ message: 'Could not load dashboard information' });
    }
});

router.get('/student', requireRole('student'), (req, res) => {
    res.json({
        message: 'Welcome to the student dashboard',
        role: req.session.role
    });
});

router.get('/librarian', requireRole('librarian'), (req, res) => {
    res.json({
        message: 'Welcome to the librarian dashboard',
        role: req.session.role
    });
});

router.get('/admin', requireRole('admin'), (req, res) => {
    res.json({
        message: 'Welcome to the admin dashboard',
        role: req.session.role
    });
});

module.exports = router;