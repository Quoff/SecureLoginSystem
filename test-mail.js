require('dotenv').config();

const { transporter } = require('./utils/mail');

// Check that the configured SMTP server accepts a connection.
async function testMail() {
    try {
        await transporter.verify();

        console.log('Gmail SMTP connection successful!');
    } catch (error) {
        console.error('Gmail SMTP connection failed:');
        console.error(error);
    }
}

testMail();