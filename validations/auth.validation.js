const Joi = require('joi');

const requestOtpSchema = Joi.object({
    email: Joi.string().email().trim().lowercase().required(),
    name: Joi.string().trim().min(2).max(80).optional(),
});

const verifyOtpSchema = Joi.object({
    email: Joi.string().email().trim().lowercase().required(),
    code: Joi.string().pattern(/^\d{6}$/).required().messages({
        'string.pattern.base': 'code must be a six-digit number',
    }),
});

module.exports = {
    requestOtpSchema,
    verifyOtpSchema,
};
