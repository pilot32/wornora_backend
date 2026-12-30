const crypto = require('node:crypto');
const bcrypt = require('bcrypt');
const User = require('../users/user.models');
const USER_ROLES = require('../../constants/roles');
const SignupChallenge = require('./signup-challenge.model');
const { hashPassword, checkPassword } = require('./password-hash');
const { takeAttempt } = require('./password-rate-limit');
const { requiresAdminOtp, isWhitelistedAdminEmail, createToken } = require('./session');
const { sendOtpEmail } = require('./otp-email.service');
const { notifyUserWelcome } = require('../notifications/order-notification.service');
const ApiError = require('../../utils/apiError');

const CODE_LIFETIME = 10 * 60 * 1000;
const RESEND_COOLDOWN = 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const INVALID_CODE = 'This signup code is incorrect or expired. Request a new code or restart signup.';
const OTP_COOLDOWN = 'Please wait one minute before requesting another code.';

async function rateLimit(req, scope, account, accountLimit, ipLimit) {
    if (!await takeAttempt(`${scope}:ip`, req.ip, ipLimit)
        || (account && !await takeAttempt(`${scope}:account`, account, accountLimit))) {
        throw new ApiError(429, 'Too many attempts. Please try again later.');
    }
}

const accepted = (res, challengeId) => res.status(202).json({
    challengeId,
    message: 'If this email can be used to sign up, a verification code will arrive shortly. Already have an account? Sign in instead.',
    expiresInSeconds: CODE_LIFETIME / 1000,
});

async function issueCode(filter, signup, upsert = false) {
    const now = new Date();
    const code = String(crypto.randomInt(100000, 1000000));
    const codeHash = await bcrypt.hash(code, 10);
    let challenge;
    try {
        challenge = await SignupChallenge.findOneAndUpdate(
            { ...filter, sentAt: { $lte: new Date(now - RESEND_COOLDOWN) } },
            { $set: { ...signup, codeHash, attempts: 0, sentAt: now, expiresAt: new Date(+now + CODE_LIFETIME) } },
            { returnDocument: 'after', upsert }
        );
    } catch (error) {
        if (error.code === 11000) throw new ApiError(429, OTP_COOLDOWN);
        throw error;
    }
    if (!challenge) throw new ApiError(429, OTP_COOLDOWN);
    try {
        await sendOtpEmail({ to: challenge._id, code, purpose: 'signup' });
    } catch {
        await SignupChallenge.deleteOne({ _id: challenge._id, challengeId: challenge.challengeId, codeHash });
        throw new ApiError(503, 'Could not send a signup code. Please restart signup.');
    }
    return challenge.challengeId;
}

async function startSignup(req, res) {
    const { name, email, password } = req.body;
    await rateLimit(req, 'signup', email, 5, 80);
    const challengeId = crypto.randomUUID();
    if (await User.exists({ email }) || isWhitelistedAdminEmail(email)) return accepted(res, challengeId);
    const passwordHash = await hashPassword(password);
    await issueCode({ _id: email }, { challengeId, name, passwordHash }, true);
    return accepted(res, challengeId);
}

async function resendSignup(req, res) {
    const { challengeId } = req.body;
    await rateLimit(req, 'signup-resend', challengeId, 5, 80);
    const current = await SignupChallenge.findOne({ challengeId, expiresAt: { $gt: new Date() } }).lean();
    if (!current || await User.exists({ email: current._id }) || isWhitelistedAdminEmail(current._id)) {
        return accepted(res, challengeId);
    }
    await issueCode({ _id: current._id, challengeId, expiresAt: { $gt: new Date() } }, {});
    return accepted(res, challengeId);
}

async function verifySignup(req, res) {
    const { challengeId, code } = req.body;
    await rateLimit(req, 'signup-verify', null, 0, 240);
    const challenge = await SignupChallenge.findOneAndUpdate(
        { challengeId, expiresAt: { $gt: new Date() }, attempts: { $lt: MAX_CODE_ATTEMPTS } },
        { $inc: { attempts: 1 } },
        { returnDocument: 'after' }
    );
    if (!challenge || !await bcrypt.compare(code, challenge.codeHash)) throw new ApiError(400, INVALID_CODE);
    const consumed = await SignupChallenge.findOneAndDelete({
        _id: challenge._id, challengeId, codeHash: challenge.codeHash, expiresAt: { $gt: new Date() },
    });
    if (!consumed) throw new ApiError(400, INVALID_CODE);
    if (isWhitelistedAdminEmail(consumed._id)) throw new ApiError(409, 'Use an email code to sign in.');

    let user;
    try {
        // A concurrent OTP/Google signup or an existing email must never get this password.
        user = await User.create({
            email: consumed._id, name: consumed.name, passwordHash: consumed.passwordHash,
            emailVerified: true, role: USER_ROLES.USER,
        });
    } catch (error) {
        if (error.code === 11000) throw new ApiError(409, 'An account already exists. Use an email code to sign in.');
        throw error;
    }
    notifyUserWelcome(user);
    return res.status(201).json({ user: user.toJSON(), token: createToken(user, 'password') });
}

async function signInWithPassword(req, res) {
    const { email, password } = req.body;
    await rateLimit(req, 'password-login', email, 10, 240);
    const user = await User.findOne({ email }).select('+passwordHash');
    const eligible = user?.emailVerified && !user.isBlocked && !requiresAdminOtp(user);
    const matches = await checkPassword(password, eligible ? user.passwordHash : undefined);
    if (!eligible || !matches) throw new ApiError(401, 'Email or password is incorrect. You can also sign in with an email code.');
    return res.json({ user: user.toJSON(), token: createToken(user, 'password') });
}

module.exports = { startSignup, resendSignup, verifySignup, signInWithPassword };
