const jwt = require('jsonwebtoken');
const USER_ROLES = require('../../constants/roles');

const getAdminEmails = () => (process.env.ADMIN_EMAILS || '')
    .split(',').map((email) => email.trim().toLowerCase()).filter(Boolean);

const isWhitelistedAdminEmail = (email) => getAdminEmails().includes((email || '').trim().toLowerCase());
const requiresAdminOtp = (user) => user.role === USER_ROLES.ADMIN || isWhitelistedAdminEmail(user.email);

const createToken = (user, authMethod) => jwt.sign(
    { userId: user._id, role: user.role, ...(authMethod ? { authMethod } : {}) },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
);

module.exports = { getAdminEmails, isWhitelistedAdminEmail, requiresAdminOtp, createToken };
