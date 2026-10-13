// Let the request continue only when the user has signed in.
function requireAuth(req, res, next) {
    // A missing session or user ID means there is no signed-in user.
    if (!req.session || !req.session.user_id) {
        return res.status(401).json({
            message: 'Authentication required'
        });
    }

    // Continue to the requested page or route.
    next();
}

// Create middleware that also checks whether the user has an allowed role.
function requireRole(...allowedRoles) {
    return (req, res, next) => {
        // A user must be signed in before their role can be checked.
        if (!req.session || !req.session.user_id) {
            return res.status(401).json({
                message: 'Authentication required'
            });
        }

        // Stop users whose role is not in the list of allowed roles.
        if (!allowedRoles.includes(req.session.role)) {
            return res.status(403).json({
                message: 'Access denied'
            });
        }

        // The signed-in user has an allowed role, so continue.
        next();
    };
}

// Make these middleware functions available to the route files.
module.exports = {
    requireAuth,
    requireRole
};