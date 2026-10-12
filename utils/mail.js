const nodemailer = require('nodemailer');

const mailHost = process.env.MAIL_HOST || 'smtp.gmail.com';
const mailPort = Number(process.env.MAIL_PORT || 465);
const mailSecure = process.env.MAIL_SECURE !== 'false';
const mailUser = process.env.MAIL_USER;
const mailPassword = process.env.MAIL_PASSWORD;
const resendApiKey = process.env.RESEND_API_KEY;
const mailFrom = process.env.MAIL_FROM || mailUser;

const transporter = mailUser && mailPassword
    ? nodemailer.createTransport({
        host: mailHost,
        port: mailPort,
        secure: mailSecure,
        family: 4,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 20000,
        auth: {
            user: mailUser,
            pass: mailPassword
        }
    })
    : null;

async function sendMailWithFallback({ to, subject, text, html }) {
    if (resendApiKey) {
        if (!mailFrom) {
            console.error('RESEND CONFIGURATION ERROR: MAIL_FROM is not configured.');
            return false;
        }

        try {
            const response = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${resendApiKey}`,
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ from: mailFrom, to, subject, text, html }),
                signal: AbortSignal.timeout(15000)
            });

            if (!response.ok) {
                console.error(`RESEND SEND ERROR: HTTP ${response.status}`);
                return false;
            }

            return true;
        } catch (error) {
            console.error('RESEND SEND ERROR:', error.message);
            return false;
        }
    }

    if (!transporter || !mailFrom) {
        console.warn('MAIL SERVICE UNAVAILABLE: Configure RESEND_API_KEY and MAIL_FROM, or MAIL_USER and MAIL_PASSWORD.');
        return false;
    }

    try {
        await transporter.sendMail({
            from: mailFrom,
            to,
            subject,
            text,
            html
        });
        return true;
    } catch (error) {
        console.error('MAIL SEND ERROR:', error);
        return false;
    }
}

async function sendOtpEmail(to, otp) {
    return sendMailWithFallback({
        to,
        subject: 'Your Dymonite Library Verification Code',
        text: `Your verification code is ${otp}. This code expires in 60 seconds.`,
        html: `
            <h2>Dymonite Library Verification</h2>
            <p>Your verification code is:</p>
            <h1>${otp}</h1>
            <p>This code expires in <strong>60 seconds</strong>.</p>
        `
    });
}

async function sendVerificationEmail(to, code) {
    return sendMailWithFallback({
        to,
        subject: 'Verify Your Dymonite Library Email',
        text: `Your email verification code is ${code}. This code expires in 10 minutes.`,
        html: `
            <h2>Dymonite Library Email Verification</h2>
            <p>Your email verification code is:</p>
            <h1>${code}</h1>
            <p>This code expires in <strong>10 minutes</strong>.</p>
        `
    });
}

module.exports = {
    transporter,
    sendOtpEmail,
    sendVerificationEmail
};