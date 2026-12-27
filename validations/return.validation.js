const Joi = require('joi');

const objectId = Joi.string()
    .pattern(/^[0-9a-fA-F]{24}$/)
    .messages({
        'string.pattern.base': 'ID must be a valid 24-character hex string',
    });

const createReturnRequestSchema = Joi.object({
    reason: Joi.string().trim().min(3).max(200).required().messages({
        'string.empty': 'Please select or enter a return reason',
        'any.required': 'Return reason is required',
    }),
    comments: Joi.string().trim().max(1000).allow('').optional(),
    preferredResolution: Joi.string().valid('REFUND', 'EXCHANGE').default('REFUND').optional(),
});

const getAdminReturnsSchema = Joi.object({
    page: Joi.number().integer().min(1).default(1).optional(),
    limit: Joi.number().integer().min(1).max(100).default(20).optional(),
    status: Joi.string()
        .valid('all', 'REQUESTED', 'APPROVED', 'REJECTED', 'PICKUP_SCHEDULED', 'RECEIVED', 'REFUNDED')
        .default('all')
        .optional(),
    search: Joi.string().trim().allow('').optional(),
});

const updateReturnStatusSchema = Joi.object({
    status: Joi.string()
        .valid('REQUESTED', 'APPROVED', 'REJECTED', 'PICKUP_SCHEDULED', 'RECEIVED', 'REFUNDED')
        .required(),
    refundAmount: Joi.number().min(0).optional(),
    refundReference: Joi.string().trim().max(120).allow('').optional(),
    adminNote: Joi.string().trim().max(1000).allow('').optional(),
});

module.exports = {
    returnIdParamSchema: Joi.object({ id: objectId.required() }),
    createReturnRequestSchema,
    getAdminReturnsSchema,
    updateReturnStatusSchema,
};
