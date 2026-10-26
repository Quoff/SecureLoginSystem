const nodemailer = require('nodemailer');
const { safeLogError } = require('./safeLog');

const mailHost = process.env.MAIL_HOST || 'smtp.gmail.com';
const mailPort = Number(process.env.MAIL_PORT || 465);
const mailSecure = process.env.MAIL_SECURE !== 'false';
const mailUser = process.env.MAIL_USER;
const mailPassword = process.env.MAIL_PASSWORD;
const resendApiKey = process.env.RESEND_API_KEY;
const mailFrom = process.env.MAIL_FROM || mailUser;

// Create the SMTP connection only when both login details are configured.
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
    // Prefer the email API when configured; otherwise use the SMTP transporter below.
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
            safeLogError('RESEND SEND ERROR', error);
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
        safeLogError('MAIL SEND ERROR', error);
        return false;
    }
}

async function sendOtpEmail(to, otp) {
    // Login codes are short-lived, so the email tells the user their expiry time.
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
    // Email verification codes remain valid longer than login codes.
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
