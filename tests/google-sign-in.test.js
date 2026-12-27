const request = require('supertest');

jest.mock('google-auth-library', () => ({
    OAuth2Client: jest.fn(() => ({ verifyIdToken: jest.fn() })),
}));
jest.mock('../modules/users/user.models', () => ({
    findOne: jest.fn(), findOneAndUpdate: jest.fn(), create: jest.fn(),
}));

const { OAuth2Client } = require('google-auth-library');
const app = require('../app');
const User = require('../modules/users/user.models');
const verify = OAuth2Client.mock.results[0].value.verifyIdToken;
const identity = { sub: 'google-user', email: 'buyer@gmail.com', email_verified: true, name: 'Test Buyer' };
const login = () => request(app).post('/api/auth/google').send({ credential: 'test-credential' });
const user = (fields = {}) => ({
    _id: '507f1f77bcf86cd799439011', email: identity.email, role: 'USER',
    ...fields,
    toJSON() { return { _id: this._id, email: this.email, role: this.role }; },
});

beforeEach(() => {
    jest.resetAllMocks();
    process.env.GOOGLE_CLIENT_ID = 'app-test-client';
    process.env.JWT_SECRET = 'test-only-session-secret';
    process.env.ADMIN_EMAILS = '';
    verify.mockResolvedValue({ getPayload: () => identity });
});

test('verifies the configured audience and issues the existing app session', async () => {
    User.findOne.mockResolvedValueOnce(user());
    const res = await login();
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(verify).toHaveBeenCalledWith({ idToken: 'test-credential', audience: 'app-test-client' });
    expect(User.findOne).toHaveBeenCalledWith({ googleSubject: identity.sub });
});

test('rejects a rejected token before looking up an account', async () => {
    verify.mockRejectedValueOnce(new Error('Wrong audience'));
    expect((await login()).status).toBe(401);
    expect(User.findOne).not.toHaveBeenCalled();
});

test('requires email OTP when Google cannot establish current email ownership', async () => {
    verify.mockResolvedValueOnce({ getPayload: () => ({ ...identity, email: 'buyer@example.com' }) });
    expect((await login()).status).toBe(403);
    expect(User.findOne).not.toHaveBeenCalled();
});

test('does not issue a Google session for an administrator', async () => {
    User.findOne.mockResolvedValueOnce(user({ role: 'ADMIN' }));
    expect((await login()).status).toBe(403);
});

test('links an existing verified customer without creating a duplicate account', async () => {
    const existing = user({ emailVerified: true });
    User.findOne.mockResolvedValueOnce(null).mockReturnValueOnce({ select: async () => existing });
    User.findOneAndUpdate.mockResolvedValueOnce(existing);
    expect((await login()).status).toBe(200);
    expect(User.findOneAndUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ _id: existing._id, googleSubject: { $exists: false } }),
        { $set: { googleSubject: identity.sub } },
        expect.any(Object)
    );
    expect(User.create).not.toHaveBeenCalled();
});
