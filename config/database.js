
require('dotenv').config();

const { Pool } = require('pg');
const { safeLogError } = require('../utils/safeLog');

// Share one connection pool across route handlers and the session store.
const poolConfig = process.env.DATABASE_URL
    ? {
        connectionString: process.env.DATABASE_URL,
        ssl: { rejectUnauthorized: false }
    }
    : {
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT || 5432),
        database: process.env.DB_NAME,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
        ssl: { rejectUnauthorized: false }
    };

const pool = new Pool({
    ...poolConfig,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 30000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000
});

pool.on('error', error => {
    // Idle connections can fail after a network interruption; keep the process alive and log it.
    safeLogError('IDLE DATABASE CONNECTION ERROR', error);
});

module.exports = pool;
