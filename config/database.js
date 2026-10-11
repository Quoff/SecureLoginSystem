
require('dotenv').config();

const { Pool } = require('pg');

const pool = new Pool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,

    // Secure connection to Supabase
    ssl: {
        rejectUnauthorized: false
    },

    connectionTimeoutMillis: 10000
});

module.exports = pool;
