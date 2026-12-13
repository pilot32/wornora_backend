const Joi = require('joi');

const objectId = Joi.string()
    .pattern(/^[0-9a-fA-F]{24}$/)
    .messages({
        'string.pattern.base': 'ID must be a valid 24-character hex string',
    });

const contactInquirySchema = Joi.object({
    name: Joi.string().trim().min(2).max(100).required().messages({
        'string.min': 'Name must be at least 2 characters',
        'any.required': 'Name is required',
    }),
    email: Joi.string().email().trim().lowercase().required().messages({
        'string.email': 'Please enter a valid email address',
        'any.required': 'Email is required',
    }),
    subject: Joi.string().trim().max(160).allow('').optional(),
    message: Joi.string().trim().min(10).max(2000).required().messages({
        'string.min': 'Message must be at least 10 characters',
        'any.required': 'Message is required',
    }),
});

const newsletterSubscribeSchema = Joi.object({
    email: Joi.string().email().trim().lowercase().required().messages({
        'string.email': 'Please enter a valid email address',
        'any.required': 'Email is required',
    }),
    source: Joi.string().trim().max(60).optional(),
});

const newsletterUnsubscribeSchema = Joi.object({
    email: Joi.string().email().trim().lowercase().required().messages({
        'string.email': 'Please enter a valid email address',
        'any.required': 'Email is required',
    }),
});

const getAdminInquiriesSchema = Joi.object({
    page: Joi.number().integer().min(1).default(1).optional(),
    limit: Joi.number().integer().min(1).max(100).default(20).optional(),
    status: Joi.string().valid('all', 'OPEN', 'IN_PROGRESS', 'RESOLVED').default('all').optional(),
    search: Joi.string().trim().allow('').optional(),
});

const updateInquiryStatusSchema = Joi.object({
    status: Joi.string().valid('OPEN', 'IN_PROGRESS', 'RESOLVED').required(),
    adminNote: Joi.string().trim().max(1000).allow('').optional(),
});

const getAdminNewsletterSchema = Joi.object({
    page: Joi.number().integer().min(1).default(1).optional(),
    limit: Joi.number().integer().min(1).max(100).default(25).optional(),
    status: Joi.string().valid('all', 'SUBSCRIBED', 'UNSUBSCRIBED').default('all').optional(),
    search: Joi.string().trim().allow('').optional(),
});

module.exports = {
    inquiryIdParamSchema: Joi.object({ id: objectId.required() }),
    contactInquirySchema,
    newsletterSubscribeSchema,
    newsletterUnsubscribeSchema,
    getAdminInquiriesSchema,
    updateInquiryStatusSchema,
    getAdminNewsletterSchema,
};
