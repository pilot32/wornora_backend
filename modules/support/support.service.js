const ContactInquiry = require('./contactInquiry.model');
const NewsletterSubscriber = require('./newsletterSubscriber.model');
const ApiError = require('../../utils/apiError');
const { notifyAdminContactInquiry } = require('../notifications/order-notification.service');
const { logAdminAction } = require('../admin/audit.service');

const escapeRegex = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const submitContactInquiryService = async (data) => {
    const inquiry = await ContactInquiry.create({
        name: data.name.trim(),
        email: data.email.trim().toLowerCase(),
        subject: (data.subject || '').trim() || 'Storefront Inquiry',
        message: data.message.trim(),
    });

    notifyAdminContactInquiry(inquiry);
    return inquiry;
};

const subscribeNewsletterService = async (data) => {
    const email = data.email.trim().toLowerCase();
    const existing = await NewsletterSubscriber.findOne({ email });

    if (existing && existing.status === 'SUBSCRIBED') {
        return {
            subscriber: existing,
            alreadySubscribed: true,
            message: 'You are already subscribed to Wornora updates.',
        };
    }

    if (existing) {
        existing.status = 'SUBSCRIBED';
        existing.source = data.source || existing.source || 'footer';
        existing.subscribedAt = new Date();
        existing.unsubscribedAt = null;
        await existing.save();
        return {
            subscriber: existing,
            alreadySubscribed: false,
            message: 'Welcome back! You have been subscribed to Wornora updates.',
        };
    }

    const subscriber = await NewsletterSubscriber.create({
        email,
        status: 'SUBSCRIBED',
        source: data.source || 'footer',
    });

    return {
        subscriber,
        alreadySubscribed: false,
        message: 'Thank you for subscribing to Wornora updates.',
    };
};

const unsubscribeNewsletterService = async (email) => {
    const subscriber = await NewsletterSubscriber.findOneAndUpdate(
        { email: email.trim().toLowerCase() },
        { status: 'UNSUBSCRIBED', unsubscribedAt: new Date() },
        { new: true }
    );

    if (!subscriber) {
        throw new ApiError(404, 'Email is not subscribed');
    }

    return subscriber;
};

const getAdminInquiriesService = async (query = {}) => {
    const { page = 1, limit = 20, status = 'all', search = '' } = query;
    const filter = {};
    if (status && status !== 'all') {
        filter.status = status;
    }
    if (search) {
        const escaped = escapeRegex(search.trim());
        filter.$or = [
            { name: { $regex: escaped, $options: 'i' } },
            { email: { $regex: escaped, $options: 'i' } },
            { subject: { $regex: escaped, $options: 'i' } },
            { message: { $regex: escaped, $options: 'i' } },
        ];
    }

    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.max(1, parseInt(limit, 10));
    const skip = (pageNum - 1) * limitNum;

    const [inquiries, total] = await Promise.all([
        ContactInquiry.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limitNum)
            .lean(),
        ContactInquiry.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limitNum) || 1;
    return {
        inquiries,
        pagination: {
            currentPage: pageNum,
            limit: limitNum,
            totalItems: total,
            totalPages,
            hasNextPage: pageNum < totalPages,
            hasPrevPage: pageNum > 1,
        },
    };
};

const updateInquiryStatusService = async (id, data, actor = null) => {
    const updateData = {
        status: data.status,
        ...(data.adminNote !== undefined ? { adminNote: data.adminNote } : {}),
        resolvedAt: data.status === 'RESOLVED' ? new Date() : null,
    };

    const inquiry = await ContactInquiry.findByIdAndUpdate(id, updateData, {
        new: true,
        runValidators: true,
    });

    if (!inquiry) {
        throw new ApiError(404, 'Inquiry not found');
    }

    await logAdminAction({
        actor,
        action: 'UPDATE_INQUIRY_STATUS',
        entityType: 'ContactInquiry',
        entityId: inquiry._id,
        summary: `Updated inquiry from ${inquiry.email} to ${inquiry.status}`,
        metadata: { status: inquiry.status },
    });

    return inquiry;
};

const getAdminNewsletterSubscribersService = async (query = {}) => {
    const { page = 1, limit = 25, status = 'all', search = '' } = query;
    const filter = {};
    if (status && status !== 'all') {
        filter.status = status;
    }
    if (search) {
        filter.email = { $regex: escapeRegex(search.trim()), $options: 'i' };
    }

    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.max(1, parseInt(limit, 10));
    const skip = (pageNum - 1) * limitNum;

    const [subscribers, total, activeCount] = await Promise.all([
        NewsletterSubscriber.find(filter)
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limitNum)
            .lean(),
        NewsletterSubscriber.countDocuments(filter),
        NewsletterSubscriber.countDocuments({ status: 'SUBSCRIBED' }),
    ]);

    const totalPages = Math.ceil(total / limitNum) || 1;
    return {
        subscribers,
        summary: { activeCount },
        pagination: {
            currentPage: pageNum,
            limit: limitNum,
            totalItems: total,
            totalPages,
            hasNextPage: pageNum < totalPages,
            hasPrevPage: pageNum > 1,
        },
    };
};

module.exports = {
    submitContactInquiryService,
    subscribeNewsletterService,
    unsubscribeNewsletterService,
    getAdminInquiriesService,
    updateInquiryStatusService,
    getAdminNewsletterSubscribersService,
};
