const express = require('express');
const router = express.Router();


const Joi = require('joi');
const { requestOtp, verifyOtp, signInWithGoogle, getProfile, updateProfile } = require('./auth.controller');
const authMiddleware = require('../../middlewares/auth.middleware');
const roleMiddleware = require('../../middlewares/role.middleware');
const USER_ROLES = require('../../constants/roles');
const validationMiddleware = require('../../middlewares/validation.middleware');
const asyncHandler = require('../../utils/asyncHandler');
const { startSignup, resendSignup, verifySignup, signInWithPassword } = require('./password-auth.controller');
const {
    requestOtpSchema, verifyOtpSchema, updateProfileSchema, startSignupSchema,
    resendSignupSchema, verifySignupSchema, passwordSignInSchema,
} = require('../../validations/auth.validation');

router.post('/request-otp', validationMiddleware(requestOtpSchema), requestOtp);
router.post('/verify-otp', validationMiddleware(verifyOtpSchema), verifyOtp);
router.post('/signup', validationMiddleware(startSignupSchema), asyncHandler(startSignup));
router.post('/signup/resend', validationMiddleware(resendSignupSchema), asyncHandler(resendSignup));
router.post('/signup/verify', validationMiddleware(verifySignupSchema), asyncHandler(verifySignup));
router.post('/password-login', validationMiddleware(passwordSignInSchema), asyncHandler(signInWithPassword));
router.post('/google', validationMiddleware(Joi.object({ credential: Joi.string().max(8192).required() })), signInWithGoogle);
router.get('/profile', authMiddleware, getProfile);
router.patch('/profile', authMiddleware, validationMiddleware(updateProfileSchema), updateProfile);
router.post('/test-admin', authMiddleware, roleMiddleware(USER_ROLES.ADMIN), (req,res) => {
    res.json({ message: 'Admin access granted'});
});


module.exports = router;
