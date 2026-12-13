const mockGetAccount = jest.fn();

jest.mock('@getbrevo/brevo', () => ({
    BrevoClient: jest.fn().mockImplementation(() => ({
        account: {
            getAccount: mockGetAccount,
        },
    })),
}));

const mongoose = require('mongoose');
const { getStartupStatus } = require('../utils/startupStatus');

describe('startupStatus', () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
        jest.clearAllMocks();
        process.env = { ...originalEnv };
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    test('reports Brevo connected when BREVO_API_KEY and EMAIL_FROM are valid', async () => {
        process.env.EMAIL_PROVIDER = 'brevo';
        process.env.BREVO_API_KEY = 'valid-key';
        process.env.EMAIL_FROM = 'Wornora <orders@wornora.com>';
        process.env.SHIPPING_PROVIDER = 'mock';
        mockGetAccount.mockResolvedValue({ email: 'orders@wornora.com' });

        const status = await getStartupStatus();

        expect(status.database.connected).toBe(mongoose.connection.readyState === 1);
        expect(status.email).toEqual({
            connected: true,
            provider: 'brevo',
            detail: 'Connected (orders@wornora.com)',
        });
        expect(status.shipping.active).toBe(true);
        expect(status.shipping.name).toBe('mock');
    });

    test('reports Brevo not connected when getAccount rejects', async () => {
        process.env.EMAIL_PROVIDER = 'brevo';
        process.env.BREVO_API_KEY = 'bad-key';
        process.env.EMAIL_FROM = 'orders@wornora.com';
        mockGetAccount.mockRejectedValue(new Error('Unauthorized'));

        const status = await getStartupStatus();

        expect(status.email).toEqual({
            connected: false,
            provider: 'brevo',
            detail: 'Connection failed (Unauthorized)',
        });
    });

    test('reports shipping inactive when unsupported provider is configured', async () => {
        process.env.SHIPPING_PROVIDER = 'shiprocket';
        process.env.EMAIL_PROVIDER = 'console';
        process.env.NODE_ENV = 'test';

        const status = await getStartupStatus();

        expect(status.shipping).toEqual({
            active: false,
            name: 'shiprocket',
            detail: 'Shipping provider "shiprocket" is not configured',
        });
        expect(status.email.connected).toBe(true);
    });
});
