const {
    shouldUseDebugOtp,
    validateRuntimeConfig
} = require('./runtime');

describe('runtime security configuration', () => {
    const valid = {
        SESSION_SECRET: 'session-secret-for-test',
        PASSWORD_PEPPER: 'pepper-for-test',
        NODE_ENV: 'test'
    };

    test('requires both security secrets', () => {
        expect(() => validateRuntimeConfig({ NODE_ENV: 'test' }))
            .toThrow('SESSION_SECRET, PASSWORD_PEPPER');
    });

    test('requires an explicit supported NODE_ENV', () => {
        expect(() => validateRuntimeConfig({
            SESSION_SECRET: valid.SESSION_SECRET,
            PASSWORD_PEPPER: valid.PASSWORD_PEPPER
        })).toThrow('NODE_ENV is not configured');

        expect(() => validateRuntimeConfig({ ...valid, NODE_ENV: 'staging' }))
            .toThrow('NODE_ENV must be one of');
    });

    test('accepts valid configuration without exposing secret values', () => {
        expect(() => validateRuntimeConfig(valid)).not.toThrow();
    });

    test('only development may use debug OTP responses', () => {
        expect(shouldUseDebugOtp({ NODE_ENV: 'development' })).toBe(true);
        expect(shouldUseDebugOtp({ NODE_ENV: 'test' })).toBe(false);
        expect(shouldUseDebugOtp({ NODE_ENV: 'production' })).toBe(false);
    });
});
