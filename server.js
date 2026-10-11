require('dotenv').config();

const express = require('express');
const session = require('express-session');
const path = require('path');

const app = express();

const authRoutes = require('./routes/auth');
const dashboardRoutes = require('./routes/dashboard');
const adminRoutes = require('./routes/admin');
const borrowingRoutes = require('./routes/borrowings');
const backupRoutes = require('./routes/backup');

app.use(express.json());

// Session configuration
app.use(
    session({
        secret: process.env.SESSION_SECRET,
        resave: false,
        saveUninitialized: false,

        cookie: {
            httpOnly: true,
            secure: false,
            sameSite: 'lax',
            maxAge: 60 * 60 * 1000
        }
    })
);

// Serve frontend files
app.use(express.static(path.join(__dirname, 'public')));

// API routes
app.use('/auth', authRoutes);
app.use('/dashboard', dashboardRoutes);
app.use('/admin', adminRoutes);
app.use('/borrowings', borrowingRoutes);
app.use('/admin-backup', backupRoutes);

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(process.env.PORT || 3000, () => {
    console.log(
        `Server running on http://localhost:${process.env.PORT || 3000}`
    );
});