
require('dotenv').config();

const express = require('express');
const session = require('express-session');
const path = require('path');
const PgSession = require('connect-pg-simple')(session);
const pool = require('./config/database');

const app = express();

// Render runs behind a proxy, so trust its proxy headers.
if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

// Check required session secret before starting.
if (!process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET is not configured');
}

const authRoutes = require('./routes/auth');
const dashboardRoutes = require('./routes/dashboard');
const adminRoutes = require('./routes/admin');
const borrowingRoutes = require('./routes/borrowings');
const backupRoutes = require('./routes/backup');

app.use(express.json());

// Store sessions in PostgreSQL instead of temporary server memory.
app.use(
    session({
        store: new PgSession({
            pool: pool,
            tableName: 'user_sessions',
            createTableIfMissing: true
        }),
        name: 'securelogin.sid',
        secret: process.env.SESSION_SECRET,
        resave: false,
        saveUninitialized: false,
        cookie: {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            sameSite: 'lax',
            maxAge: 60 * 60 * 1000
        }
    })
);

// Serve frontend files.
app.use(express.static(path.join(__dirname, 'public')));

// API routes.
app.use('/auth', authRoutes);
app.use('/dashboard', dashboardRoutes);
app.use('/admin', adminRoutes);
app.use('/borrowings', borrowingRoutes);
app.use('/admin-backup', backupRoutes);

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
