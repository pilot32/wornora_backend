const { BrevoClient } = require('@getbrevo/brevo');

/**
 * Parses an RFC 5322 style sender string ("Name <email@domain.com>" or "email@domain.com")
 * into the { name, email } object expected by Brevo's transactional email API.
 */
const parseSender = (fromValue) => {
    const trimmed = (fromValue || '').trim();
    const match = trimmed.match(/^(.+?)\s*<([^>]+)>$/);
    if (match) {
        const name = match[1].replace(/^["']|["']$/g, '').trim();
        const email = match[2].trim();
        return name ? { name, email } : { email };
    }
    return { email: trimmed };
};

const sendWithBrevo = async ({ to, code }) => {
    const apiKey = process.env.BREVO_API_KEY;
    const from = process.env.EMAIL_FROM;

    if (!apiKey || !from) {
        throw new Error('Brevo email configuration is incomplete (BREVO_API_KEY and EMAIL_FROM are required)');
    }

    const client = new BrevoClient({ apiKey });
    await client.transactionalEmails.sendTransacEmail({
        sender: parseSender(from),
        to: [{ email: to }],
        subject: 'Your Wornora sign-in code',
        htmlContent: `<p>Your Wornora verification code is <strong>${code}</strong>.</p><p>It expires in 10 minutes. Do not share this code with anyone.</p>`,
        textContent: `Your Wornora verification code is ${code}. It expires in 10 minutes. Do not share this code with anyone.`,
    });
};

const sendOtpEmail = async ({ to, code }) => {
    const provider = (process.env.EMAIL_PROVIDER || '').toLowerCase();

    if (provider === 'brevo') {
        return sendWithBrevo({ to, code });
    }

    if (provider === 'console' && process.env.NODE_ENV !== 'production') {
        console.log(`Wornora OTP for ${to}: ${code}`);
        return { sent: true, provider: 'console' };
    }

    throw new Error('Email OTP is not configured');
};

module.exports = {
    parseSender,
    sendOtpEmail,
};
