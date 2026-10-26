const crypto = require('crypto');

// Generate a six-digit code with a cryptographically secure random number source.
function generateOtp() {
    return crypto.randomInt(100000, 1000000).toString();
}

module.exports = {
    generateOtp
};