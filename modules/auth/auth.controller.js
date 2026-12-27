const bcrypt = require('bcrypt');
const { OAuth2Client } = require('google-auth-library');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const User = require('../users/user.models');
const USER_ROLES = require('../../constants/roles');
const { sendOtpEmail } = require('./otp-email.service');
const { notifyUserWelcome } = require('../notifications/order-notification.service');

const OTP_EXPIRY_MS = 10 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

const getAdminEmails = () => (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);

const isWhitelistedAdminEmail = (email) => (
    getAdminEmails().includes((email || '').trim().toLowerCase())
);

const createToken = (user) => jwt.sign(
    { userId: user._id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
);

const googleClient = new OAuth2Client();

const signInWithGoogle = async (req, res, next) => {
    const audience = process.env.GOOGLE_CLIENT_ID;
    if (!audience) return res.status(503).json({ message: 'Google sign-in is not configured' });

    let claims;
    try {
        const ticket = await googleClient.verifyIdToken({ idToken: req.body.credential, audience });
        claims = ticket.getPayload();
    } catch {
        return res.status(401).json({ message: 'Google could not verify this sign-in. Please try again.' });
    }

    const email = claims?.email?.trim().toLowerCase();
    if (!claims?.sub || !email || claims.email_verified !== true
        || (!email.endsWith('@gmail.com') && !claims.hd)) {
        return res.status(403).json({ message: 'Use email OTP for this email address.' });
    }

    try {
        let user = await User.findOne({ googleSubject: claims.sub });
        if (!user) {
            const existing = await User.findOne({ email }).select('+googleSubject');
            if (existing?.isBlocked || existing?.role === USER_ROLES.ADMIN || isWhitelistedAdminEmail(email)) {
                return res.status(403).json({ message: 'Google sign-in is unavailable for this account.' });
            }
            if (existing) {
                if (existing.googleSubject || !existing.emailVerified) {
                    return res.status(409).json({ message: 'Use email OTP to sign in to this account.' });
                }
                user = await User.findOneAndUpdate(
                    { _id: existing._id, googleSubject: { $exists: false }, isBlocked: false, role: USER_ROLES.USER },
                    { $set: { googleSubject: claims.sub } },
                    { returnDocument: 'after' }
                );
                if (!user) return res.status(409).json({ message: 'Please retry sign-in or use email OTP.' });
            } else {
                user = await User.create({
                    name: claims.name?.trim().slice(0, 100) || email.split('@')[0],
                    email, emailVerified: true, googleSubject: claims.sub,
                });
            }
        }
        if (user.isBlocked || user.role === USER_ROLES.ADMIN || isWhitelistedAdminEmail(user.email)) {
            return res.status(403).json({ message: 'Google sign-in is unavailable for this account.' });
        }
        return res.json({ user: user.toJSON(), token: createToken(user) });
    } catch (error) {
        if (error.code === 11000) return res.status(409).json({ message: 'Please retry sign-in or use email OTP.' });
        return next(error);
    }
};

const clearOtp = (user) => {
    user.loginOtpHash = undefined;
    user.loginOtpExpiresAt = undefined;
    user.loginOtpAttempts = 0;
    user.loginOtpLastSentAt = undefined;
};

const requestOtp = async (req, res) => {
    try {
        const { email, name } = req.body;
        const shouldBeAdmin = isWhitelistedAdminEmail(email);
        let user = await User.findOne({ email }).select('+loginOtpHash +loginOtpExpiresAt +loginOtpAttempts +loginOtpLastSentAt');

        if (!user) {
            if (!name) {
                return res.status(400).json({
                    message: 'name is required when creating a new account',
                    requiresName: true,
                });
            }

            user = await User.create({
                name,
                email,
                role: shouldBeAdmin ? USER_ROLES.ADMIN : USER_ROLES.USER,
            });
        } else if (shouldBeAdmin && user.role !== USER_ROLES.ADMIN) {
            user.role = USER_ROLES.ADMIN;
        }

        if (user.isBlocked) {
            return res.status(403).json({ message: 'Your account has been suspended. Please contact support.' });
        }

        if (user.loginOtpLastSentAt && Date.now() - user.loginOtpLastSentAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
            return res.status(429).json({ message: 'Please wait one minute before requesting another code' });
        }

        const code = crypto.randomInt(100000, 1000000).toString();
        user.loginOtpHash = await bcrypt.hash(code, 10);
        user.loginOtpExpiresAt = new Date(Date.now() + OTP_EXPIRY_MS);
        user.loginOtpAttempts = 0;
        user.loginOtpLastSentAt = new Date();
        await user.save();

        try {
            await sendOtpEmail({ to: user.email, code });
        } catch (emailError) {
            clearOtp(user);
            await user.save();
            console.error('Unable to send email OTP:', emailError.message);
            return res.status(503).json({ message: 'Unable to send a verification code right now' });
        }

        return res.status(200).json({
            message: 'Verification code sent to your email',
            expiresInSeconds: OTP_EXPIRY_MS / 1000,
        });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

const verifyOtp = async (req, res) => {
    try {
        const { email, code } = req.body;
        const user = await User.findOne({ email }).select('+loginOtpHash +loginOtpExpiresAt +loginOtpAttempts +loginOtpLastSentAt');

        if (!user || !user.loginOtpHash || !user.loginOtpExpiresAt) {
            return res.status(400).json({ message: 'Request a verification code before signing in' });
        }

        if (user.isBlocked) {
            return res.status(403).json({ message: 'Your account has been suspended. Please contact support.' });
        }

        if (user.loginOtpExpiresAt.getTime() <= Date.now()) {
            clearOtp(user);
            await user.save();
            return res.status(400).json({ message: 'Verification code has expired. Request a new code.' });
        }

        if (user.loginOtpAttempts >= MAX_OTP_ATTEMPTS) {
            clearOtp(user);
            await user.save();
            return res.status(429).json({ message: 'Too many incorrect attempts. Request a new code.' });
        }

        const matches = await bcrypt.compare(code, user.loginOtpHash);
        if (!matches) {
            user.loginOtpAttempts += 1;
            if (user.loginOtpAttempts >= MAX_OTP_ATTEMPTS) {
                clearOtp(user);
                await user.save();
                return res.status(429).json({ message: 'Too many incorrect attempts. Request a new code.' });
            }
            await user.save();
            return res.status(400).json({ message: 'Incorrect verification code' });
        }

        if (isWhitelistedAdminEmail(user.email) && user.role !== USER_ROLES.ADMIN) {
            user.role = USER_ROLES.ADMIN;
        }
        const isFirstVerification = !user.emailVerified;
        user.emailVerified = true;
        clearOtp(user);
        await user.save();

        if (isFirstVerification) {
            notifyUserWelcome(user);
        }

        return res.status(200).json({
            message: 'Email verified successfully',
            user: user.toJSON(),
            token: createToken(user),
        });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

const getProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user.userId);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        if (user.isBlocked) {
            return res.status(403).json({ message: 'Your account has been suspended. Please contact support.' });
        }

        let token;
        const tokenRole = req.user.jwtRole || req.user.role;
        if (isWhitelistedAdminEmail(user.email) && user.role !== USER_ROLES.ADMIN) {
            user.role = USER_ROLES.ADMIN;
            await user.save();
            token = createToken(user);
        } else if (tokenRole !== user.role) {
            token = createToken(user);
        }

        return res.status(200).json({
            user: user.toJSON(),
            ...(token ? { token } : {}),
        });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

const updateProfile = async (req, res) => {
    try {
        const user = await User.findById(req.user.userId);
        if (!user) {
            return res.status(404).json({ message: 'User not found' });
        }
        if (user.isBlocked) {
            return res.status(403).json({ message: 'Your account has been suspended. Please contact support.' });
        }

        user.name = req.body.name;
        if (req.body.phone !== undefined) {
            user.phone = req.body.phone;
        }
        await user.save();

        return res.status(200).json({
            message: 'Profile updated successfully',
            user: user.toJSON(),
        });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

module.exports = {
    getAdminEmails,
    isWhitelistedAdminEmail,
    requestOtp,
    verifyOtp,
    signInWithGoogle,
    getProfile,
    updateProfile,
};
