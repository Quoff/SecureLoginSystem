function safeLogError(context, error) {
    const code = typeof error?.code === 'string' && /^[A-Za-z0-9_:-]{1,32}$/.test(error.code)
        ? error.code
        : error?.name === 'Error'
            ? 'ERROR'
            : 'UNKNOWN_ERROR';

    console.error(`${context} [${code}]`);
}

module.exports = {
    safeLogError
};
