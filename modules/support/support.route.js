const express = require('express');
const validationMiddleware = require('../../middlewares/validation.middleware');
const {
    submitContactInquiry,
    subscribeNewsletter,
    unsubscribeNewsletter,
} = require('./support.controller');
const {
    contactInquirySchema,
    newsletterSubscribeSchema,
    newsletterUnsubscribeSchema,
} = require('../../validations/support.validation');

const router = express.Router();

router.post('/contact', validationMiddleware(contactInquirySchema), submitContactInquiry);
router.post('/newsletter/subscribe', validationMiddleware(newsletterSubscribeSchema), subscribeNewsletter);
router.post('/newsletter/unsubscribe', validationMiddleware(newsletterUnsubscribeSchema), unsubscribeNewsletter);

module.exports = router;
