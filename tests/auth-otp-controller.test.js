jest.mock('../modules/users/user.models', () => ({
    findOne: jest.fn(),
    create: jest.fn(),
}));

jest.mock('../modules/auth/otp-email.service', () => ({
    sendOtpEmail: jest.fn(),
}));

const User = require('../modules/users/user.models');
const { sendOtpEmail } = require('../modules/auth/otp-email.service');
const { requestOtp } = require('../modules/auth/auth.controller');

const createMockRes = () => {
    const res = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
};

describe('auth.controller requestOtp', () => {
    beforeEach(() => {
        jest.clearAllMocks();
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

    test('creates user and sends OTP when name is provided for a new email', async () => {
        User.findOne.mockReturnValue({
            select: jest.fn().mockResolvedValue(null),
        });
        const mockUser = {
            email: 'newuser@example.com',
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
        });
        expect(sendOtpEmail).toHaveBeenCalledWith({
            to: 'newuser@example.com',
            code: expect.stringMatching(/^\d{6}$/),
        });
        expect(res.status).toHaveBeenCalledWith(200);
    });
});
