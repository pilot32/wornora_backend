const asyncHandler = require('../../utils/asyncHandler');
const ApiResponse = require('../../utils/apiResponse');
const {
    getAdminDashboardService,
    getAdminCustomersService,
    getAdminCustomerByIdService,
    updateAdminCustomerStatusService,
    getAdminReviewsService,
    updateAdminReviewStatusService,
    deleteAdminReviewService,
    getAdminLowStockInventoryService,
    updateAdminInventoryStockService,
    getAdminInventoryHistoryService,
    getAdminAuditLogsService,
} = require('./admin-dashboard.service');
const {
    getAdminReturnRequestsService,
    updateReturnStatusService,
} = require('../returns/return.service');
const {
    getAdminInquiriesService,
    updateInquiryStatusService,
    getAdminNewsletterSubscribersService,
} = require('../support/support.service');

const getAdminDashboard = asyncHandler(async (req, res) => {
    const dashboard = await getAdminDashboardService();

    res.status(200).json(
        new ApiResponse(200, 'Admin dashboard fetched successfully', dashboard)
    );
});

const getAdminCustomers = asyncHandler(async (req, res) => {
    const result = await getAdminCustomersService(req.query);
    res.status(200).json(
        new ApiResponse(200, 'Customers fetched successfully', result)
    );
});

const getAdminCustomerById = asyncHandler(async (req, res) => {
    const result = await getAdminCustomerByIdService(req.params.id);
    res.status(200).json(
        new ApiResponse(200, 'Customer details fetched successfully', result)
    );
});

const updateAdminCustomerStatus = asyncHandler(async (req, res) => {
    const customer = await updateAdminCustomerStatusService(
        req.params.id,
        req.body.isBlocked,
        req.user.userId,
        req.user
    );
    res.status(200).json(
        new ApiResponse(200, 'Customer status updated successfully', { customer })
    );
});

const getAdminReviews = asyncHandler(async (req, res) => {
    const result = await getAdminReviewsService(req.query);
    res.status(200).json(
        new ApiResponse(200, 'Reviews fetched successfully', result)
    );
});

const updateAdminReviewStatus = asyncHandler(async (req, res) => {
    const review = await updateAdminReviewStatusService(req.params.id, req.body.isActive, req.user);
    res.status(200).json(
        new ApiResponse(200, 'Review status updated successfully', { review })
    );
});

const deleteAdminReview = asyncHandler(async (req, res) => {
    const result = await deleteAdminReviewService(req.params.id, req.user);
    res.status(200).json(
        new ApiResponse(200, 'Review deleted successfully', result)
    );
});

const getAdminLowStockInventory = asyncHandler(async (req, res) => {
    const result = await getAdminLowStockInventoryService(req.query);
    res.status(200).json(
        new ApiResponse(200, 'Inventory fetched successfully', result)
    );
});

const updateAdminInventoryStock = asyncHandler(async (req, res) => {
    const product = await updateAdminInventoryStockService(
        req.params.productId,
        req.body.stock,
        req.body.reason,
        req.user
    );
    res.status(200).json(
        new ApiResponse(200, 'Product stock updated successfully', { product })
    );
});

const getAdminInventoryHistory = asyncHandler(async (req, res) => {
    const result = await getAdminInventoryHistoryService(req.params.productId);
    res.status(200).json(
        new ApiResponse(200, 'Inventory history fetched successfully', result)
    );
});

const getAdminAuditLogs = asyncHandler(async (req, res) => {
    const result = await getAdminAuditLogsService(req.query);
    res.status(200).json(
        new ApiResponse(200, 'Audit logs fetched successfully', result)
    );
});

const getAdminReturns = asyncHandler(async (req, res) => {
    const result = await getAdminReturnRequestsService(req.query);
    res.status(200).json(
        new ApiResponse(200, 'Return requests fetched successfully', result)
    );
});

const updateAdminReturnStatus = asyncHandler(async (req, res) => {
    const returnRequest = await updateReturnStatusService(req.params.id, req.body, req.user);
    res.status(200).json(
        new ApiResponse(200, 'Return request updated successfully', { returnRequest })
    );
});

const getAdminInquiries = asyncHandler(async (req, res) => {
    const result = await getAdminInquiriesService(req.query);
    res.status(200).json(
        new ApiResponse(200, 'Inquiries fetched successfully', result)
    );
});

const updateAdminInquiryStatus = asyncHandler(async (req, res) => {
    const inquiry = await updateInquiryStatusService(req.params.id, req.body, req.user);
    res.status(200).json(
        new ApiResponse(200, 'Inquiry updated successfully', { inquiry })
    );
});

const getAdminNewsletter = asyncHandler(async (req, res) => {
    const result = await getAdminNewsletterSubscribersService(req.query);
    res.status(200).json(
        new ApiResponse(200, 'Newsletter subscribers fetched successfully', result)
    );
});

module.exports = {
    getAdminDashboard,
    getAdminCustomers,
    getAdminCustomerById,
    updateAdminCustomerStatus,
    getAdminReviews,
    updateAdminReviewStatus,
    deleteAdminReview,
    getAdminLowStockInventory,
    updateAdminInventoryStock,
    getAdminInventoryHistory,
    getAdminAuditLogs,
    getAdminReturns,
    updateAdminReturnStatus,
    getAdminInquiries,
    updateAdminInquiryStatus,
    getAdminNewsletter,
};
