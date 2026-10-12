const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    family: 4,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
    auth: {
        user: process.env.MAIL_USER,
        pass: process.env.MAIL_PASSWORD
    }
});

async function sendOtpEmail(to, otp) {
    await transporter.sendMail({
        from: process.env.MAIL_USER,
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
    await transporter.sendMail({
        from: process.env.MAIL_USER,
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