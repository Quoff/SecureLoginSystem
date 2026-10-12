require('dotenv').config();

console.log(
    'PASSWORD_PEPPER is configured:',
    Boolean(process.env.PASSWORD_PEPPER)
);