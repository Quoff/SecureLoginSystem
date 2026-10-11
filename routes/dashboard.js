const express = require('express');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const router = express.Router();

router.get('/', requireAuth, (req, res) => {
    res.json({
        message: 'Welcome to your dashboard',
        user: {
            user_id: req.session.user_id,
            full_name: req.session.full_name,
            email: req.session.email,
            role: req.session.role
        }
    });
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