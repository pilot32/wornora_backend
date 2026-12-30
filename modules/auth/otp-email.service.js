const { BrevoClient } = require('@getbrevo/brevo');
const { escapeHtml, renderEmailTemplate } = require('../notifications/email-template');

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

const sendWithBrevo = async ({ to, code, purpose }) => {
    const apiKey = process.env.BREVO_API_KEY;
    const from = process.env.EMAIL_FROM;

    if (!apiKey || !from) {
        throw new Error('Brevo email configuration is incomplete (BREVO_API_KEY and EMAIL_FROM are required)');
    }

    const signup = purpose === 'signup';
    const action = signup ? 'verify your email and create your Wornora account' : 'sign in to your Wornora account';
    const label = signup ? 'signup' : 'sign-in';
    const client = new BrevoClient({ apiKey });
    await client.transactionalEmails.sendTransacEmail({
        sender: parseSender(from),
        to: [{ email: to }],
        subject: `Your Wornora ${label} code`,
        htmlContent: renderEmailTemplate({
            preheader: `Your one-time Wornora ${label} code`,
            html: `
                <h2>Your ${label} code</h2>
                <p>Use this one-time code to ${action}.</p>
                <p style="margin:24px 0; padding:18px; border:1px solid #e8ddd0; background-color:#faf6f0; color:#8b1a1a; font-size:32px; font-weight:bold; letter-spacing:8px; text-align:center;">${escapeHtml(code)}</p>
                <p>This code expires in <strong>10 minutes</strong>. For your security, do not share it with anyone.</p>
                <p>If you did not request this code, you can safely ignore this email.</p>
            `,
        }),
        textContent: `Use ${code} to ${action}. It expires in 10 minutes. Do not share this code with anyone.`,
    });
};

const sendOtpEmail = async ({ to, code, purpose = 'signin' }) => {
    const provider = (process.env.EMAIL_PROVIDER || '').toLowerCase();

    if (provider === 'brevo') {
        return sendWithBrevo({ to, code, purpose });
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
