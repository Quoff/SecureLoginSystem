jest.mock('../config/database', () => ({
    query: jest.fn()
}));

const pool = require('../config/database');
const dashboardRouter = require('../routes/dashboard');
const { requireAuth, requireRole } = require('../middleware/authMiddleware');

const rootRoute = dashboardRouter.stack
    .find(layer => layer.route && layer.route.path === '/').route;
const dashboardHandler = rootRoute.stack[rootRoute.stack.length - 1].handle;

function makeResponse() {
    return {
        statusCode: 200,
        body: undefined,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        }
    };
}

describe('dashboard route', () => {
    beforeEach(() => pool.query.mockReset());

    test.each([
        ['student', false],
        ['librarian', false],
        ['admin', true]
    ])('returns dashboard totals for the %s role', async (role, isAdmin) => {
        pool.query.mockResolvedValue({ rows: [{
            books_available: 18,
            active_borrowings: role === 'student' ? 2 : 9,
            due_soon: 1,
            overdue: 3,
            registered_accounts: isAdmin ? 12 : null
        }] });
        const req = { session: { user_id: 7, full_name: 'Test User', email: 'test@example.invalid', role } };
        const res = makeResponse();

        await dashboardHandler(req, res);

        expect(res.statusCode).toBe(200);
        expect(res.body.user).toEqual({
            user_id: 7,
            full_name: 'Test User',
            email: 'test@example.invalid',
            role
        });
        expect(res.body.stats).toEqual({
            books_available: 18,
            active_borrowings: role === 'student' ? 2 : 9,
            due_soon: 1,
            overdue: 3,
            registered_accounts: isAdmin ? 12 : null
        });
        expect(pool.query.mock.calls[0][1]).toEqual([role !== 'student', 7, isAdmin]);
        expect(pool.query.mock.calls[0][0]).toContain('due_at < CURRENT_TIMESTAMP');
        expect(pool.query.mock.calls[0][0]).toContain('registered_accounts');
    });

    test('returns a safe error if the statistics query fails', async () => {
        pool.query.mockRejectedValue(new Error('database unavailable'));
        const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
        const res = makeResponse();

        await dashboardHandler({ session: { user_id: 7, role: 'student' } }, res);

        expect(res.statusCode).toBe(500);
        expect(res.body).toEqual({ message: 'Could not load dashboard information' });
        consoleError.mockRestore();
    });

    test('does not treat an unknown session role as staff', async () => {
        pool.query.mockResolvedValue({ rows: [{}] });
        const res = makeResponse();

        await dashboardHandler({ session: { user_id: 7, role: 'unknown' } }, res);

        expect(pool.query.mock.calls[0][1]).toEqual([false, 7, false]);
    });
});

describe('role authorization used by dashboard features', () => {
    test('returns 401 for an expired or missing session', () => {
        const res = makeResponse();
        const next = jest.fn();

        requireAuth({ session: null }, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body.message).toBe('Authentication required');
        expect(next).not.toHaveBeenCalled();
    });

    test('returns 403 when a student requests an admin-only feature', () => {
        const res = makeResponse();
        const next = jest.fn();

        requireRole('admin')({ session: { user_id: 7, role: 'student' } }, res, next);

        expect(res.statusCode).toBe(403);
        expect(res.body.message).toBe('Access denied');
        expect(next).not.toHaveBeenCalled();
    });

    test('allows the authenticated role that a route permits', () => {
        const res = makeResponse();
        const next = jest.fn();

        requireRole('librarian', 'admin')({ session: { user_id: 7, role: 'librarian' } }, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect(res.statusCode).toBe(200);
    });
});
