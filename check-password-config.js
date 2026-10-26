require('dotenv').config();

// Show whether the password pepper setting exists without revealing its value.
console.log(
    'PASSWORD_PEPPER is configured:',
    Boolean(process.env.PASSWORD_PEPPER)
);