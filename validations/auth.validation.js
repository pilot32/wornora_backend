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

const updateProfileSchema = Joi.object({
    name: Joi.string().trim().min(2).max(80).required().messages({
        'string.min': 'Name must be at least 2 characters',
        'string.max': 'Name cannot exceed 80 characters',
        'any.required': 'Name is required',
    }),
    phone: Joi.string().trim().max(20).allow('').optional(),
});

const email = Joi.string().email().trim().lowercase().max(254).required();
const password = Joi.string().max(128).required();
const challengeId = Joi.string().guid({ version: 'uuidv4' }).required();
const startSignupSchema = Joi.object({
    name: Joi.string().trim().min(2).max(80).required(),
    email,
    password: password.min(15),
});
const resendSignupSchema = Joi.object({ challengeId });
const verifySignupSchema = Joi.object({ challengeId, code: Joi.string().pattern(/^\d{6}$/).required() });
const passwordSignInSchema = Joi.object({ email, password });

module.exports = {
    requestOtpSchema,
    verifyOtpSchema,
    updateProfileSchema,
    startSignupSchema,
    resendSignupSchema,
    verifySignupSchema,
    passwordSignInSchema,
};
