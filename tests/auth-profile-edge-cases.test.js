const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../modules/users/user.models', () => ({
    findOne: jest.fn(),
    findById: jest.fn(),
}));
jest.mock('../modules/auth/otp-email.service', () => ({
    sendOtpEmail: jest.fn(),
}));

const app = require('../app');
const User = require('../modules/users/user.models');

const USER_ID = '507f1f77bcf86cd799439011';

const makeAuthHeader = (userId = USER_ID) => ({
    Authorization: `Bearer ${jwt.sign({ userId, role: 'CUSTOMER' }, process.env.JWT_SECRET, { expiresIn: '1h' })}`,
});

describe('Auth and profile edge cases', () => {
    const originalSecret = process.env.JWT_SECRET;

    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'test-jwt-secret';
    });

    afterAll(() => {
        if (originalSecret === undefined) {
            delete process.env.JWT_SECRET;
        } else {
            process.env.JWT_SECRET = originalSecret;
        }
    });

    test('should reject expired OTP, clear OTP fields, and save user', async () => {
        // Arrange
        const otpHash = await bcrypt.hash('123456', 10);
        const userDoc = {
            _id: USER_ID,
            email: 'asha@wornora.com',
            role: 'CUSTOMER',
            isBlocked: false,
            loginOtpHash: otpHash,
            loginOtpExpiresAt: new Date(Date.now() - 1000),
            loginOtpAttempts: 0,
            save: jest.fn().mockResolvedValue(true),
        };
        User.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(userDoc) });

        // Act
        const res = await request(app)
            .post('/api/auth/verify-otp')
            .send({ email: 'asha@wornora.com', code: '123456' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/expired/i);
        expect(userDoc.loginOtpHash).toBeUndefined();
        expect(userDoc.loginOtpExpiresAt).toBeUndefined();
        expect(userDoc.save).toHaveBeenCalledTimes(1);
    });

    test('should reject OTP reuse immediately after successful verification', async () => {
        // Arrange
        const otpHash = await bcrypt.hash('654321', 10);
        const userDoc = {
            _id: USER_ID,
            name: 'Asha',
            email: 'asha@wornora.com',
            role: 'CUSTOMER',
            isBlocked: false,
            emailVerified: false,
            loginOtpHash: otpHash,
            loginOtpExpiresAt: new Date(Date.now() + 60000),
            loginOtpAttempts: 0,
            save: jest.fn().mockResolvedValue(true),
            toJSON() {
                return { _id: this._id, name: this.name, email: this.email, role: this.role };
            },
        };
        User.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(userDoc) });

        // Act 1: first verification succeeds and clears OTP
        const firstRes = await request(app)
            .post('/api/auth/verify-otp')
            .send({ email: 'asha@wornora.com', code: '654321' });

        // Assert 1
        expect(firstRes.status).toBe(200);
        expect(firstRes.body.token).toEqual(expect.any(String));
        expect(userDoc.loginOtpHash).toBeUndefined();

        // Act 2: reusing the same OTP fails
        const reuseRes = await request(app)
            .post('/api/auth/verify-otp')
            .send({ email: 'asha@wornora.com', code: '654321' });

        // Assert 2
        expect(reuseRes.status).toBe(400);
        expect(reuseRes.body.message).toMatch(/request a verification code/i);
    });

    test('should reject blocked/suspended user on protected endpoints and OTP verification with 403', async () => {
        // Arrange
        const blockedUser = {
            _id: USER_ID,
            email: 'blocked@wornora.com',
            role: 'CUSTOMER',
            isBlocked: true,
            loginOtpHash: 'hashed-otp',
            loginOtpExpiresAt: new Date(Date.now() + 60000),
        };
        User.findById.mockResolvedValue(blockedUser);
        User.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(blockedUser) });

        // Act
        const profileRes = await request(app)
            .get('/api/auth/profile')
            .set(makeAuthHeader());
        const verifyRes = await request(app)
            .post('/api/auth/verify-otp')
            .send({ email: 'blocked@wornora.com', code: '123456' });

        // Assert
        expect(profileRes.status).toBe(403);
        expect(verifyRes.status).toBe(403);
    });

    test.each([
        ['missing name', { phone: '9876543210' }],
        ['name shorter than 2 chars', { name: 'A', phone: '9876543210' }],
        ['name longer than 80 chars', { name: 'A'.repeat(81) }],
        ['phone longer than 20 chars', { name: 'Asha Devi', phone: '9'.repeat(21) }],
    ])(
        'should reject invalid profile update (%s) with 400',
        async (_label, payload) => {
            // Arrange
            User.findById.mockResolvedValue({
                _id: USER_ID,
                email: 'asha@wornora.com',
                role: 'CUSTOMER',
                isBlocked: false,
            });

            // Act
            const res = await request(app)
                .patch('/api/auth/profile')
                .set(makeAuthHeader())
                .send(payload);

            // Assert
            expect(res.status).toBe(400);
        }
    );
});
