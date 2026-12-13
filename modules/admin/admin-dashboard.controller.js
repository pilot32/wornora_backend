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
} = require('./admin-dashboard.service');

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
        req.user.userId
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
    const review = await updateAdminReviewStatusService(req.params.id, req.body.isActive);
    res.status(200).json(
        new ApiResponse(200, 'Review status updated successfully', { review })
    );
});

const deleteAdminReview = asyncHandler(async (req, res) => {
    const result = await deleteAdminReviewService(req.params.id);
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
    const product = await updateAdminInventoryStockService(req.params.productId, req.body.stock);
    res.status(200).json(
        new ApiResponse(200, 'Product stock updated successfully', { product })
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
};
