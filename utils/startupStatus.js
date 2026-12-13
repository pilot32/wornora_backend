const mongoose = require('mongoose');
const { BrevoClient } = require('@getbrevo/brevo');
const { getShippingProvider } = require('../modules/shipping/shipping-provider.service');

const checkEmailServiceStatus = async () => {
    const provider = (process.env.EMAIL_PROVIDER || '').toLowerCase();

    if (!provider) {
        return {
            connected: false,
            provider: 'none',
            detail: 'EMAIL_PROVIDER is not set',
        };
    }

    if (provider === 'console') {
        const active = process.env.NODE_ENV !== 'production';
        return {
            connected: active,
            provider: 'console',
            detail: active ? 'Console mode (logs OTPs locally)' : 'Disabled in production',
        };
    }

    if (provider === 'brevo') {
        const apiKey = process.env.BREVO_API_KEY;
        const from = process.env.EMAIL_FROM;

        if (!apiKey || !from) {
            return {
                connected: false,
                provider: 'brevo',
                detail: 'Missing BREVO_API_KEY or EMAIL_FROM',
            };
        }

        try {
            const client = new BrevoClient({ apiKey });
            const account = await client.account.getAccount();
            return {
                connected: true,
                provider: 'brevo',
                detail: account?.email ? `Connected (${account.email})` : 'Connected',
            };
        } catch (err) {
            return {
                connected: false,
                provider: 'brevo',
                detail: `Connection failed (${err.message})`,
            };
        }
    }

    if (provider === 'resend') {
        const configured = Boolean(process.env.EMAIL_API_KEY && process.env.EMAIL_FROM);
        return {
            connected: configured,
            provider: 'resend',
            detail: configured ? 'Configured (API key + sender set)' : 'Missing EMAIL_API_KEY or EMAIL_FROM',
        };
    }

    return {
        connected: false,
        provider,
        detail: `Unsupported EMAIL_PROVIDER "${provider}"`,
    };
};

const checkShippingProviderStatus = () => {
    const providerName = (process.env.SHIPPING_PROVIDER || 'mock').toLowerCase();

    try {
        const provider = getShippingProvider();
        return {
            active: true,
            name: provider.name || providerName,
            detail: providerName === 'mock' ? 'Active (mock mode)' : 'Active',
        };
    } catch (err) {
        return {
            active: false,
            name: providerName,
            detail: err.message,
        };
    }
};

const checkPaymentProviderStatus = () => {
    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    const active = Boolean(keyId && keySecret);
    const mode = keyId?.startsWith('rzp_live_') ? 'live' : 'test';

    return {
        active,
        name: 'razorpay',
        detail: active ? `Active (${mode} keys configured)` : 'Inactive (keys not configured)',
    };
};

const checkCloudinaryStatus = () => {
    const active = Boolean(
        process.env.CLOUDINARY_CLOUD_NAME &&
        process.env.CLOUDINARY_API_KEY &&
        process.env.CLOUDINARY_API_SECRET
    );

    return {
        active,
        name: 'cloudinary',
        detail: active ? 'Active (configured)' : 'Inactive (credentials not configured)',
    };
};

const checkAdminWhitelistStatus = () => {
    const adminEmails = (process.env.ADMIN_EMAILS || '')
        .split(',')
        .map((entry) => entry.trim().toLowerCase())
        .filter(Boolean);

    return {
        configured: adminEmails.length > 0,
        count: adminEmails.length,
        detail: adminEmails.length > 0
            ? `${adminEmails.length} email(s) whitelisted via ADMIN_EMAILS`
            : 'Database role only (ADMIN_EMAILS not set)',
    };
};

const getStartupStatus = async () => {
    const dbConnected = mongoose.connection.readyState === 1;
    const database = {
        connected: dbConnected,
        name: dbConnected ? mongoose.connection.name : null,
        host: dbConnected ? mongoose.connection.host : null,
    };

    const email = await checkEmailServiceStatus();
    const shipping = checkShippingProviderStatus();
    const payment = checkPaymentProviderStatus();
    const media = checkCloudinaryStatus();
    const admin = checkAdminWhitelistStatus();

    return { database, email, shipping, payment, media, admin };
};

const printStartupStatus = (status, port) => {
    const dbLine = status.database.connected
        ? `Connected -> db: "${status.database.name}" (host: ${status.database.host})`
        : 'Disconnected';

    const emailLine = status.email.connected
        ? `Connected [${status.email.provider}] -> ${status.email.detail}`
        : `Not connected [${status.email.provider}] -> ${status.email.detail}`;

    const shippingLine = status.shipping.active
        ? `Active [${status.shipping.name}] -> ${status.shipping.detail}`
        : `Inactive [${status.shipping.name}] -> ${status.shipping.detail}`;

    const paymentLine = status.payment.active
        ? `Active [${status.payment.name}] -> ${status.payment.detail}`
        : `Inactive [${status.payment.name}] -> ${status.payment.detail}`;

    const mediaLine = status.media.active
        ? `Active [${status.media.name}] -> ${status.media.detail}`
        : `Inactive [${status.media.name}] -> ${status.media.detail}`;

    console.log('\n=== Wornora Backend Startup Status ===');
    console.log(`Server   : Running on port ${port}`);
    console.log(`Database : ${dbLine}`);
    console.log(`Email    : ${emailLine}`);
    console.log(`Shipping : ${shippingLine}`);
    console.log(`Payment  : ${paymentLine}`);
    console.log(`Media    : ${mediaLine}`);
    console.log(`Admins   : ${status.admin.detail}`);
    console.log('======================================\n');
};

module.exports = {
    getStartupStatus,
    printStartupStatus,
};
