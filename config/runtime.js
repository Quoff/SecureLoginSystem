const allowedNodeEnvironments = new Set([
    'development',
    'test',
    'production'
]);

function validateRuntimeConfig(env = process.env) {
    const missing = ['SESSION_SECRET', 'PASSWORD_PEPPER']
        .filter((name) => !String(env[name] || '').trim());

    if (missing.length > 0) {
        throw new Error(
            `Missing required security configuration: ${missing.join(', ')}`
        );
    }

    if (!String(env.NODE_ENV || '').trim()) {
        throw new Error(
            'NODE_ENV is not configured; set it explicitly for every deployment'
        );
    }

    if (!allowedNodeEnvironments.has(env.NODE_ENV)) {
        throw new Error(
            'NODE_ENV must be one of: development, test, production'
        );
    }
}

function shouldUseDebugOtp(env = process.env) {
    return env.NODE_ENV === 'development';
}

module.exports = {
    validateRuntimeConfig,
    shouldUseDebugOtp
};
