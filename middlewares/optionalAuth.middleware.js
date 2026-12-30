const jwt = require('jsonwebtoken');
const User = require('../modules/users/user.models');
const { requiresAdminOtp } = require('../modules/auth/session');

const optionalAuthMiddleware = async (req, res, next) => {
    try {
        const authHeader = req.headers?.authorization;
        if (!authHeader) {
            return next();
        }

        const tokenParts = authHeader.split(' ');
        let token = authHeader;

        if (tokenParts.length === 2 && tokenParts[0].toLowerCase() === 'bearer') {
            token = tokenParts[1];
        } else if (tokenParts.length !== 1) {
            return next();
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.userId);
        if (!user || user.isBlocked || (decoded.authMethod === 'password' && requiresAdminOtp(user))) {
            return next();
        }

        req.user = {
            ...decoded,
            jwtRole: decoded.role,
            role: user.role,
            email: user.email,
        };
        return next();
    } catch {
        return next();
    }
};

module.exports = optionalAuthMiddleware;
