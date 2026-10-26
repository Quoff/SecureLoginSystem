
require('dotenv').config();

const { Pool } = require('pg');
const readline = require('readline');
const { verifyPassword } = require('./utils/password');

const pool = new Pool({
    host: process.env.DB_HOST,
    port: process.env.DB_PORT || 5432,
    database: process.env.DB_NAME,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    ssl: { rejectUnauthorized: false }
});

const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

// Ask for account details without printing the password back to the terminal.
async function ask(question) {
    return new Promise(resolve => {
        rl.question(question, resolve);
    });
}

async function test() {
    try {
        // Find the account, then compare the entered password with its saved hash.
        const email = (await ask('Account email: ')).trim().toLowerCase();
        const password = await ask('Enter the account password: ');

        const result = await pool.query(
            `SELECT password_hash
             FROM users
             WHERE LOWER(TRIM(email)) = $1`,
            [email]
        );

        if (result.rows.length === 0) {
            console.log('Account not found.');
            return;
        }

        const valid = await verifyPassword(
            password,
            result.rows[0].password_hash
        );

        console.log('Password verification:', valid ? 'PASS' : 'FAIL');
    } catch (error) {
        console.log('Test error:', error.message);
    } finally {
        rl.close();
        await pool.end();
    }
}

test();
