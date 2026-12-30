const Joi = require('joi');

const objectId = Joi.string()
    .pattern(/^[0-9a-fA-F]{24}$/)
    .messages({
        'string.pattern.base': 'ID must be a valid 24-character hex string'
    });

const getCustomerProductsSchema = Joi.object({
    categoryId: objectId
        .optional(),
    subcategoryId: objectId
        .optional(),
    category: Joi.string()
        .trim()
        .lowercase()
        .allow('')
        .optional(),
    subcategory: Joi.string()
        .trim()
        .lowercase()
        .allow('')
        .optional(),
    featured: Joi.boolean()
        .optional(),
    newArrival: Joi.boolean()
        .optional(),
    campaignOnly: Joi.boolean(),
    onSale: Joi.boolean()
        .optional(),
    inStock: Joi.boolean()
        .optional(),
    page: Joi.number()
        .integer()
        .min(1)
        .default(1)
        .optional(),
    limit: Joi.number()
        .integer()
        .min(1)
        .max(100)
        .default(10)
        .optional(),
    search: Joi.string()
        .trim()
        .allow('')
        .optional(),
    material: Joi.string().trim().max(120).optional(),
    style: Joi.string()
        .trim()
        .allow('')
        .optional(),
    color: Joi.string()
        .trim()
        .allow('')
        .optional(),
    size: Joi.string()
        .trim()
        .allow('')
        .optional(),
    tag: Joi.string()
        .trim()
        .allow('')
        .optional(),
    minPrice: Joi.number()
        .min(0)
        .optional(),
    maxPrice: Joi.number()
        .min(0)
        .optional(),
    minRating: Joi.number()
        .min(0)
        .max(5)
        .optional(),
    sortBy: Joi.string()
        .valid('price', 'name', 'createdAt', 'averageRating', 'reviewCount', 'discount', 'featured', 'newest')
        .default('createdAt')
        .optional(),
    sortOrder: Joi.string()
        .valid('asc', 'desc')
        .default('desc')
        .optional()
})
.custom((value, helpers) => {
    if (
        value.minPrice !== undefined &&
        value.maxPrice !== undefined &&
        value.minPrice > value.maxPrice
    ) {
        return helpers.error('any.invalid', {
            message: 'minPrice cannot be greater than maxPrice'
        });
    }

    return value;
})
.messages({
    'any.invalid': '{{#message}}'
});

const customerProductIdSchema = Joi.object({
    id: Joi.string()
        .trim()
        .min(1)
        .max(150)
        .required()
        .messages({
            'any.required': 'Product ID or slug is required'
        })
});

const validateCustomerCouponSchema = Joi.object({
    code: Joi.string()
        .trim()
        .uppercase()
        .required()
        .messages({
            'string.empty': 'Coupon code is required',
            'any.required': 'Coupon code is required'
        }),
    subtotal: Joi.number()
        .min(0)
        .required()
        .messages({
            'number.base': 'Subtotal must be a valid amount',
            'number.min': 'Subtotal cannot be negative',
            'any.required': 'Subtotal is required'
        })
});

module.exports = {
    getCustomerProductsSchema,
    customerProductIdSchema,
    validateCustomerCouponSchema
};
