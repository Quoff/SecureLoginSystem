
require('dotenv').config();

const pool = require('./config/database');

// Check whether the PostgreSQL session table exists in the public schema.
async function checkSessionTable() {
    try {
        const result = await pool.query(
            'SELECT to_regclass($1) AS table_name',
            ['public.user_sessions']
        );

        console.log(result.rows[0]);
    } catch (error) {
        console.error('Database check failed:', error.message);
    } finally {
        await pool.end();
    }
}

checkSessionTable();
