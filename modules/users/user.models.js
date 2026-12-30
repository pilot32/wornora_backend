const mongoose = require('mongoose');
const USER_ROLES = require('../../constants/roles');


const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
        },
        email: {
            type: String,
            required: true,
            unique: true,
            trim: true,
            lowercase: true,
        },
        emailVerified: {
            type: Boolean,
            default: false,
        },
        googleSubject: { type: String, unique: true, sparse: true, select: false },
        passwordHash: { type: String, select: false },
        phone: {
            type: String,
            trim: true,
            default: '',
        },
        isBlocked: {
            type: Boolean,
            default: false,
            index: true,
        },
        loginOtpHash: {
            type: String,
            select: false,
        },
        loginOtpExpiresAt: {
            type: Date,
            select: false,
        },
        loginOtpAttempts: {
            type: Number,
            default: 0,
            select: false,
        },
        loginOtpLastSentAt: {
            type: Date,
            select: false,
        },
        role: {
            type: String,
            enum: [USER_ROLES.ADMIN, USER_ROLES.USER],
            default: USER_ROLES.USER,

        }
    },
    {
        timestamps: true,
    }
);

userSchema.methods.toJSON = function () {
    const user = this.toObject();
    delete user.loginOtpHash;
    delete user.loginOtpExpiresAt;
    delete user.loginOtpAttempts;
    delete user.loginOtpLastSentAt;
    delete user.googleSubject;
    delete user.passwordHash;
    return user;
};

module.exports = mongoose.model('User',userSchema);
