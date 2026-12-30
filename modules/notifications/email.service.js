const { BrevoClient } = require('@getbrevo/brevo');
const { parseSender } = require('../auth/otp-email.service');
const { renderEmailTemplate } = require('./email-template');

const EMAIL_TIMEOUT_MS = 10 * 1000;

const normalizeRecipients = (to) => {
    const rawList = Array.isArray(to) ? to : String(to || '').split(',');
    return Array.from(
        new Set(
            rawList
                .map((entry) => String(entry || '').trim())
                .filter(Boolean)
        )
    );
};

const getEmailProvider = () => (process.env.EMAIL_PROVIDER || '').trim().toLowerCase();

const isEmailConfigured = () => {
    const provider = getEmailProvider();

    if (provider === 'brevo') {
        return Boolean(process.env.BREVO_API_KEY && process.env.EMAIL_FROM);
    }

    if (provider === 'resend') {
        return Boolean(process.env.EMAIL_API_KEY && process.env.EMAIL_FROM);
    }

    return false;
};

const sendWithBrevo = async ({ to, subject, html, text }) => {
    const client = new BrevoClient({ apiKey: process.env.BREVO_API_KEY });
    await client.transactionalEmails.sendTransacEmail({
        sender: parseSender(process.env.EMAIL_FROM),
        to: to.map((email) => ({ email })),
        subject,
        htmlContent: html,
        textContent: text,
    });
};

const sendWithResend = async ({ to, subject, html, text }) => {
    const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
        headers: {
            Authorization: `Bearer ${process.env.EMAIL_API_KEY}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            from: process.env.EMAIL_FROM,
            to,
            subject,
            html,
            text,
        }),
    });

    if (!response.ok) {
        throw new Error(`Email provider rejected the message (${response.status})`);
    }
};

const sendEmail = async ({ to, subject, html, text }) => {
    const recipients = normalizeRecipients(to);
    if (recipients.length === 0) {
        return { sent: false, reason: 'missing_recipient' };
    }

    const provider = getEmailProvider();
    const htmlContent = renderEmailTemplate({ html, preheader: subject });

    if (provider === 'console' && process.env.NODE_ENV !== 'production') {
        console.log(`Email to ${recipients.join(', ')}: ${subject}`);
        return { sent: true, provider: 'console', to: recipients };
    }

    if (!isEmailConfigured()) {
        console.warn('Order email skipped because email delivery is not configured');
        return { sent: false, reason: 'not_configured' };
    }

    if (provider === 'brevo') {
        await sendWithBrevo({ to: recipients, subject, html: htmlContent, text });
        return { sent: true, provider: 'brevo', to: recipients };
    }

    await sendWithResend({ to: recipients, subject, html: htmlContent, text });
    return { sent: true, provider: 'resend', to: recipients };
};

module.exports = {
    isEmailConfigured,
    normalizeRecipients,
    sendEmail,
};
