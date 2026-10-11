function requireAuth(req, res, next) {
    if (!req.session || !req.session.user_id) {
        return res.status(401).json({
            message: 'Authentication required'
        });
    }

    next();
}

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