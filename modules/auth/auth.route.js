const express = require('express');
const router = express.Router();


const Joi = require('joi');
const { requestOtp, verifyOtp, signInWithGoogle, getProfile, updateProfile } = require('./auth.controller');
const authMiddleware = require('../../middlewares/auth.middleware');
const roleMiddleware = require('../../middlewares/role.middleware');
const USER_ROLES = require('../../constants/roles');
const validationMiddleware = require('../../middlewares/validation.middleware');
const { requestOtpSchema, verifyOtpSchema, updateProfileSchema } = require('../../validations/auth.validation');

router.post('/request-otp', validationMiddleware(requestOtpSchema), requestOtp);
router.post('/verify-otp', validationMiddleware(verifyOtpSchema), verifyOtp);
router.post('/google', validationMiddleware(Joi.object({ credential: Joi.string().max(8192).required() })), signInWithGoogle);
router.get('/profile', authMiddleware, getProfile);
router.patch('/profile', authMiddleware, validationMiddleware(updateProfileSchema), updateProfile);
router.post('/test-admin', authMiddleware, roleMiddleware(USER_ROLES.ADMIN), (req,res) => {
    res.json({ message: 'Admin access granted'});
});


module.exports = router;
