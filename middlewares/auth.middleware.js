const jwt = require('jsonwebtoken');
const User = require('../modules/users/user.models');
const { requiresAdminOtp } = require('../modules/auth/session');

const authMiddleware = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader) {
            return res.status(401).json({ message: 'Authentication token missing' });
        }
        const tokenParts = authHeader.split(' ');
        let token = authHeader;

        if (tokenParts.length === 2 && tokenParts[0].toLowerCase() === 'bearer') {
            token = tokenParts[1];
        } else if (tokenParts.length === 1) {
            // raw token
        } else {
            return res.status(401).json({ message: 'Invalid authorization header format' });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.userId);
        if (!user) {
            return res.status(401).json({ message: 'User account not found' });
        }
        if (user.isBlocked) {
            return res.status(403).json({ message: 'Your account has been suspended. Please contact support.' });
        }
        if (decoded.authMethod === 'password' && requiresAdminOtp(user)) {
            return res.status(401).json({ message: 'Sign in with an email code to continue.' });
        }

        req.user = {
            ...decoded,
            jwtRole: decoded.role,
            role: user.role,
            email: user.email,
        };
        next();
    } catch (err) {
        return res.status(401).json({ message: 'Invalid authentication token' });
    }
};

module.exports = authMiddleware;
