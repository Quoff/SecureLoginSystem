
require('dotenv').config();
const { validateRuntimeConfig } = require('./config/runtime');

validateRuntimeConfig();

const express = require('express');
const session = require('express-session');
const path = require('path');
const PgSession = require('connect-pg-simple')(session);
const pool = require('./config/database');
const { safeLogError } = require('./utils/safeLog');

const app = express();

const localFrontendOrigins = new Set([
    'http://localhost:8081',
    'http://127.0.0.1:8081'
]);

const configuredFrontendOrigins = new Set(
    (process.env.FRONTEND_ORIGINS || '')
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean)
);

const trustedFrontendOrigins = new Set([
    ...localFrontendOrigins,
    ...configuredFrontendOrigins
]);

function applyCors(req, res, next) {
    const origin = req.get('Origin');

    // Native clients and same-origin requests do not need CORS headers.
    if (!origin) {
        return next();
    }

    // Untrusted origins receive no CORS permission headers, but are not
    // rejected by this middleware. Existing routes handle the request.
    if (!trustedFrontendOrigins.has(origin)) {
        return next();
    }

    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept');
    res.setHeader(
        'Access-Control-Allow-Methods',
        'GET, POST, PUT, PATCH, DELETE, OPTIONS'
    );
    res.setHeader('Vary', 'Origin');

    // Complete preflight only for trusted origins.
    if (req.method === 'OPTIONS') {
        return res.sendStatus(204);
    }

    next();
}

// Tell Express when a production host is forwarding requests through a proxy.
if (process.env.NODE_ENV === 'production') {
    app.set('trust proxy', 1);
}

const authRoutes = require('./routes/auth');
const dashboardRoutes = require('./routes/dashboard');
const adminRoutes = require('./routes/admin');
const borrowingRoutes = require('./routes/borrowings');
const bookRoutes = require('./routes/books');
const backupRoutes = require('./routes/backup');

async function ensureSessionTable() {
    try {
        // Keep login sessions in PostgreSQL so they survive server restarts.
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
        safeLogError('SESSION TABLE SETUP ERROR', error);
        throw error;
    }
}

async function startApp() {
    try {
        await ensureSessionTable();

        app.use(express.json());
        app.use(applyCors);

        // Store only a signed session cookie in the browser; session data stays in PostgreSQL.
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

        // Connect each API path to the router that handles that feature.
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
        safeLogError('SESSION STORE INITIALIZATION ERROR', error);
        process.exit(1);
    }
}

startApp();
