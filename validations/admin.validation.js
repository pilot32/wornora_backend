const Joi = require('joi');

const objectId = Joi.string()
    .pattern(/^[0-9a-fA-F]{24}$/)
    .messages({
        'string.pattern.base': 'ID must be a valid 24-character hex string',
    });

const idParamSchema = Joi.object({
    id: objectId.required(),
});

const productIdParamSchema = Joi.object({
    productId: objectId.required(),
});

const getAdminCustomersSchema = Joi.object({
    page: Joi.number().integer().min(1).default(1).optional(),
    limit: Joi.number().integer().min(1).max(100).default(20).optional(),
    search: Joi.string().trim().allow('').optional(),
    status: Joi.string().valid('all', 'active', 'blocked').default('all').optional(),
});

const updateCustomerStatusSchema = Joi.object({
    isBlocked: Joi.boolean().required(),
});

const getAdminReviewsSchema = Joi.object({
    page: Joi.number().integer().min(1).default(1).optional(),
    limit: Joi.number().integer().min(1).max(100).default(20).optional(),
    isActive: Joi.boolean().optional(),
    rating: Joi.number().integer().min(1).max(5).optional(),
    productId: objectId.optional(),
    search: Joi.string().trim().allow('').optional(),
});

const updateReviewStatusSchema = Joi.object({
    isActive: Joi.boolean().required(),
});

const getAdminInventorySchema = Joi.object({
    page: Joi.number().integer().min(1).default(1).optional(),
    limit: Joi.number().integer().min(1).max(100).default(20).optional(),
    threshold: Joi.number().integer().min(0).optional(),
    filter: Joi.string().valid('low', 'out', 'all').default('low').optional(),
    search: Joi.string().trim().allow('').optional(),
    includeInactive: Joi.boolean().optional(),
});

const updateInventoryStockSchema = Joi.object({
    stock: Joi.number().integer().min(0).required().messages({
        'number.min': 'Stock cannot be negative',
        'any.required': 'Stock is required',
    }),
    reason: Joi.string().trim().max(300).allow('').optional(),
});

const getAdminAuditLogsSchema = Joi.object({
    page: Joi.number().integer().min(1).default(1).optional(),
    limit: Joi.number().integer().min(1).max(100).default(25).optional(),
    entityType: Joi.string().trim().allow('').optional(),
    search: Joi.string().trim().allow('').optional(),
});

module.exports = {
    idParamSchema,
    productIdParamSchema,
    getAdminCustomersSchema,
    updateCustomerStatusSchema,
    getAdminReviewsSchema,
    updateReviewStatusSchema,
    getAdminInventorySchema,
    updateInventoryStockSchema,
    getAdminAuditLogsSchema,
};
