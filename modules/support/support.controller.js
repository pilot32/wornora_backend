const asyncHandler = require('../../utils/asyncHandler');
const ApiResponse = require('../../utils/apiResponse');
const {
    submitContactInquiryService,
    subscribeNewsletterService,
    unsubscribeNewsletterService,
} = require('./support.service');

const submitContactInquiry = asyncHandler(async (req, res) => {
    const inquiry = await submitContactInquiryService(req.body);
    res.status(201).json(
        new ApiResponse(201, 'Thank you for reaching out. We will get back to you soon.', {
            inquiry: {
                _id: inquiry._id,
                subject: inquiry.subject,
                status: inquiry.status,
                createdAt: inquiry.createdAt,
            },
        })
    );
});

const subscribeNewsletter = asyncHandler(async (req, res) => {
    const result = await subscribeNewsletterService(req.body);
    res.status(200).json(new ApiResponse(200, result.message, result));
});

const unsubscribeNewsletter = asyncHandler(async (req, res) => {
    const subscriber = await unsubscribeNewsletterService(req.body.email);
    res.status(200).json(
        new ApiResponse(200, 'You have been unsubscribed from Wornora updates.', { subscriber })
    );
});

module.exports = {
    submitContactInquiry,
    subscribeNewsletter,
    unsubscribeNewsletter,
};
