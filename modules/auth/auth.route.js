const express = require('express');
const router = express.Router();


const { requestOtp, verifyOtp } = require('./auth.controller');
const authMiddleware = require('../../middlewares/auth.middleware');
const roleMiddleware = require('../../middlewares/role.middleware');
const USER_ROLES = require('../../constants/roles');
const validationMiddleware = require('../../middlewares/validation.middleware');
const { requestOtpSchema, verifyOtpSchema } = require('../../validations/auth.validation');

router.post('/request-otp', validationMiddleware(requestOtpSchema), requestOtp);
router.post('/verify-otp', validationMiddleware(verifyOtpSchema), verifyOtp);
router.get('/profile', authMiddleware,(req,res)=>{
    res.json({user: req.user});
});
router.post('/test-admin', authMiddleware, roleMiddleware(USER_ROLES.ADMIN), (req,res) => {
    res.json({ message: 'Admin access granted'});
});


module.exports = router;