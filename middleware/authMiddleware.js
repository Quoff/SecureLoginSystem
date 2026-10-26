// Require a signed-in session before allowing a protected route to continue.
function requireAuth(req, res, next) {
    if (!req.session || !req.session.user_id) {
        return res.status(401).json({
            message: 'Authentication required'
        });
    }

    next();
}

// Also check the session role when a route is limited to certain account types.
function requireRole(...allowedRoles) {
    return (req, res, next) => {
        if (!req.session || !req.session.user_id) {
            return res.status(401).json({
                message: 'Authentication required'
            });
        }

        if (!allowedRoles.includes(req.session.role)) {
            return res.status(403).json({
                message: 'Access denied'
            });
        }

        next();
    };
}

module.exports = {
    requireAuth,
    requireRole
};