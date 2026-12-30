const mockSendTransacEmail = jest.fn();

jest.mock('@getbrevo/brevo', () => ({
    BrevoClient: jest.fn().mockImplementation(() => ({
        transactionalEmails: {
            sendTransacEmail: mockSendTransacEmail,
        },
    })),
}));

const { BrevoClient } = require('@getbrevo/brevo');
const { parseSender, sendOtpEmail } = require('../modules/auth/otp-email.service');

describe('otp-email.service with Brevo SDK', () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
        jest.clearAllMocks();
        process.env = { ...originalEnv };
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    test('parseSender extracts name and email from formatted sender', () => {
        expect(parseSender('Wornora <orders@wornora.com>')).toEqual({
            name: 'Wornora',
            email: 'orders@wornora.com',
        });
        expect(parseSender('orders@wornora.com')).toEqual({
            email: 'orders@wornora.com',
        });
    });

    test('sends OTP email via BrevoClient when EMAIL_PROVIDER=brevo', async () => {
        process.env.EMAIL_PROVIDER = 'brevo';
        process.env.BREVO_API_KEY = 'test-brevo-key';
        process.env.EMAIL_FROM = 'Wornora <orders@wornora.com>';
        mockSendTransacEmail.mockResolvedValue({ messageId: 'msg-123' });

        await sendOtpEmail({ to: 'user@example.com', code: '654321' });

        expect(BrevoClient).toHaveBeenCalledWith({ apiKey: 'test-brevo-key' });
        const [message] = mockSendTransacEmail.mock.calls[0];
        expect(message).toEqual(
            expect.objectContaining({
                sender: { name: 'Wornora', email: 'orders@wornora.com' },
                to: [{ email: 'user@example.com' }],
                subject: 'Your Wornora sign-in code',
                htmlContent: expect.stringContaining('WORNORA'),
                textContent: expect.stringContaining('654321'),
            })
        );
        expect(message.htmlContent).toContain('Your sign-in code');
        expect(message.htmlContent).toContain('654321');
        expect(message.htmlContent).toContain('10 minutes');
    });

    test('throws if BREVO_API_KEY or EMAIL_FROM is missing in brevo mode', async () => {
        process.env.EMAIL_PROVIDER = 'brevo';
        delete process.env.BREVO_API_KEY;
        process.env.EMAIL_FROM = 'orders@wornora.com';

        await expect(sendOtpEmail({ to: 'user@example.com', code: '654321' }))
            .rejects
            .toThrow('Brevo email configuration is incomplete');
    });

    test('logs to console in non-production console mode', async () => {
        process.env.EMAIL_PROVIDER = 'console';
        process.env.NODE_ENV = 'test';
        const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

        const result = await sendOtpEmail({ to: 'user@example.com', code: '112233' });

        expect(result).toEqual({ sent: true, provider: 'console' });
        expect(logSpy).toHaveBeenCalledWith('Wornora OTP for user@example.com: 112233');
        logSpy.mockRestore();
    });
});
