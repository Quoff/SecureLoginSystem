jest.mock('../config/database', () => ({
    query: jest.fn(),
    connect: jest.fn()
}));

const authRouter = require('../routes/auth');

const logoutHandler = authRouter.stack
    .find(layer => layer.route && layer.route.path === '/logout')
    .route.stack[0].handle;

function makeResponse() {
    return {
        statusCode: 200,
        status(code) {
            this.statusCode = code;
            return this;
        },
        clearCookie: jest.fn(),
        json: jest.fn(function (body) {
            this.body = body;
            return this;
        })
    };
}

describe('existing logout endpoint', () => {
    test('destroys the session and clears the session cookie', () => {
        const req = { session: { destroy: callback => callback(null) } };
        const res = makeResponse();

        logoutHandler(req, res);

        expect(res.clearCookie).toHaveBeenCalledWith('securelogin.sid');
        expect(res.json).toHaveBeenCalledWith({ message: 'Logged out successfully' });
    });

    test('reports session destruction errors safely', () => {
        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
        const req = { session: { destroy: callback => callback(new Error('store unavailable')) } };
        const res = makeResponse();

        logoutHandler(req, res);

        expect(res.statusCode).toBe(500);
        expect(res.json).toHaveBeenCalledWith({ message: 'Could not log out' });
        expect(res.clearCookie).not.toHaveBeenCalled();
        consoleError.mockRestore();
    });
});
