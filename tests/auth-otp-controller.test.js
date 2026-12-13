const bcrypt = require('bcrypt');

jest.mock('../modules/users/user.models', () => ({
    findOne: jest.fn(),
    create: jest.fn(),
}));

jest.mock('../modules/auth/otp-email.service', () => ({
    sendOtpEmail: jest.fn(),
}));

const User = require('../modules/users/user.models');
const USER_ROLES = require('../constants/roles');
const { sendOtpEmail } = require('../modules/auth/otp-email.service');
const { requestOtp, verifyOtp } = require('../modules/auth/auth.controller');

const createMockRes = () => {
    const res = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
};

describe('auth.controller OTP and ADMIN_EMAILS', () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
        jest.clearAllMocks();
        process.env = { ...originalEnv };
        process.env.JWT_SECRET = 'test-jwt-secret';
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    test('returns 400 with requiresName: true when user does not exist and name is omitted', async () => {
        User.findOne.mockReturnValue({
            select: jest.fn().mockResolvedValue(null),
        });

        const req = { body: { email: 'newuser@example.com' } };
        const res = createMockRes();

        await requestOtp(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            message: 'name is required when creating a new account',
            requiresName: true,
        });
        expect(User.create).not.toHaveBeenCalled();
    });

    test('creates CUSTOMER user when name is provided and email is not in ADMIN_EMAILS', async () => {
        process.env.ADMIN_EMAILS = 'admin@wornora.com';
        User.findOne.mockReturnValue({
            select: jest.fn().mockResolvedValue(null),
        });
        const mockUser = {
            email: 'newuser@example.com',
            role: USER_ROLES.USER,
            save: jest.fn().mockResolvedValue(true),
        };
        User.create.mockResolvedValue(mockUser);
        sendOtpEmail.mockResolvedValue({ sent: true });

        const req = { body: { email: 'newuser@example.com', name: 'Asha Devi' } };
        const res = createMockRes();

        await requestOtp(req, res);

        expect(User.create).toHaveBeenCalledWith({
            name: 'Asha Devi',
            email: 'newuser@example.com',
            role: USER_ROLES.USER,
        });
        expect(sendOtpEmail).toHaveBeenCalledWith({
            to: 'newuser@example.com',
            code: expect.stringMatching(/^\d{6}$/),
        });
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('creates ADMIN user when email is whitelisted in ADMIN_EMAILS', async () => {
        process.env.ADMIN_EMAILS = 'admin@wornora.com, owner@wornora.com';
        User.findOne.mockReturnValue({
            select: jest.fn().mockResolvedValue(null),
        });
        const mockUser = {
            email: 'owner@wornora.com',
            role: USER_ROLES.ADMIN,
            save: jest.fn().mockResolvedValue(true),
        };
        User.create.mockResolvedValue(mockUser);
        sendOtpEmail.mockResolvedValue({ sent: true });

        const req = { body: { email: 'owner@wornora.com', name: 'Wornora Owner' } };
        const res = createMockRes();

        await requestOtp(req, res);

        expect(User.create).toHaveBeenCalledWith({
            name: 'Wornora Owner',
            email: 'owner@wornora.com',
            role: USER_ROLES.ADMIN,
        });
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('promotes existing CUSTOMER user to ADMIN on verifyOtp if email is in ADMIN_EMAILS', async () => {
        process.env.ADMIN_EMAILS = 'Admin@Wornora.com';
        const otpHash = await bcrypt.hash('654321', 10);
        const mockUser = {
            _id: '507f1f77bcf86cd799439011',
            name: 'Admin User',
            email: 'admin@wornora.com',
            role: USER_ROLES.USER,
            emailVerified: false,
            loginOtpHash: otpHash,
            loginOtpExpiresAt: new Date(Date.now() + 60000),
            loginOtpAttempts: 0,
            save: jest.fn().mockResolvedValue(true),
            toJSON() {
                return {
                    _id: this._id,
                    name: this.name,
                    email: this.email,
                    role: this.role,
                    emailVerified: this.emailVerified,
                };
            },
        };
        User.findOne.mockReturnValue({
            select: jest.fn().mockResolvedValue(mockUser),
        });

        const req = { body: { email: 'admin@wornora.com', code: '654321' } };
        const res = createMockRes();

        await verifyOtp(req, res);

        expect(mockUser.role).toBe(USER_ROLES.ADMIN);
        expect(mockUser.emailVerified).toBe(true);
        expect(mockUser.save).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                user: expect.objectContaining({ role: USER_ROLES.ADMIN }),
                token: expect.any(String),
            })
        );
    });
});
