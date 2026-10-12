
require('dotenv').config();

const express = require('express');
const session = require('express-session');
const path = require('path');
const PgSession = require('connect-pg-simple')(session);
const pool = require('./config/database');

const app = express();

if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

if (!process.env.SESSION_SECRET) {
    throw new Error('SESSION_SECRET is not configured');
}

const authRoutes = require('./routes/auth');
const dashboardRoutes = require('./routes/dashboard');
const adminRoutes = require('./routes/admin');
const borrowingRoutes = require('./routes/borrowings');
const bookRoutes = require('./routes/books');
const backupRoutes = require('./routes/backup');

async function ensureSessionTable() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.user_sessions (
                sid varchar(255) NOT NULL,
                sess json NOT NULL,
                expire timestamp(6) NOT NULL
            );
        `);

        await pool.query(`
            ALTER TABLE public.user_sessions
            DROP CONSTRAINT IF EXISTS user_sessions_pkey;
        `);

        await pool.query(`
            ALTER TABLE public.user_sessions
            DROP CONSTRAINT IF EXISTS session_pkey;
        `);

        await pool.query(`
            ALTER TABLE public.user_sessions
            ADD CONSTRAINT user_sessions_pkey PRIMARY KEY (sid);
        `);

        await pool.query(`
            CREATE INDEX IF NOT EXISTS idx_user_sessions_expire
            ON public.user_sessions (expire);
        `);
    } catch (error) {
        console.error('SESSION TABLE SETUP ERROR:', error.message);
        throw error;
    }
}

async function startApp() {
    try {
        await ensureSessionTable();

        app.use(express.json());

        app.use(
            session({
                store: new PgSession({
                    pool: pool,
                    tableName: 'user_sessions',
                    createTableIfMissing: false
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

        app.use(express.static(path.join(__dirname, 'public')));

        app.use('/auth', authRoutes);
        app.use('/dashboard', dashboardRoutes);
        app.use('/admin', adminRoutes);
        app.use('/borrowings', borrowingRoutes);
        app.use('/books', bookRoutes);
        app.use('/admin-backup', backupRoutes);

        app.get('/', (req, res) => {
            res.sendFile(path.join(__dirname, 'public', 'index.html'));
        });

        const PORT = process.env.PORT || 3000;

        app.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });
    } catch (error) {
        console.error('Failed to initialize session store:', error.message);
        process.exit(1);
    }
}

startApp();
