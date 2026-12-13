const express = require('express');
const authMiddleware = require('../../middlewares/auth.middleware');
const roleMiddleware = require('../../middlewares/role.middleware');
const validationMiddleware = require('../../middlewares/validation.middleware');
const USER_ROLES = require('../../constants/roles');
const {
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
} = require('./admin-dashboard.controller');
const {
    idParamSchema,
    productIdParamSchema,
    getAdminCustomersSchema,
    updateCustomerStatusSchema,
    getAdminReviewsSchema,
    updateReviewStatusSchema,
    getAdminInventorySchema,
    updateInventoryStockSchema,
    getAdminAuditLogsSchema,
} = require('../../validations/admin.validation');
const {
    returnIdParamSchema,
    getAdminReturnsSchema,
    updateReturnStatusSchema,
} = require('../../validations/return.validation');
const {
    inquiryIdParamSchema,
    getAdminInquiriesSchema,
    updateInquiryStatusSchema,
    getAdminNewsletterSchema,
} = require('../../validations/support.validation');

const router = express.Router();

router.use(authMiddleware, roleMiddleware(USER_ROLES.ADMIN));

router.get('/dashboard', getAdminDashboard);

router.get('/customers', validationMiddleware(getAdminCustomersSchema, 'query'), getAdminCustomers);
router.get('/customers/:id', validationMiddleware(idParamSchema, 'params'), getAdminCustomerById);
router.patch(
    '/customers/:id/status',
    validationMiddleware(idParamSchema, 'params'),
    validationMiddleware(updateCustomerStatusSchema),
    updateAdminCustomerStatus
);

router.get('/reviews', validationMiddleware(getAdminReviewsSchema, 'query'), getAdminReviews);
router.patch(
    '/reviews/:id/status',
    validationMiddleware(idParamSchema, 'params'),
    validationMiddleware(updateReviewStatusSchema),
    updateAdminReviewStatus
);
router.delete('/reviews/:id', validationMiddleware(idParamSchema, 'params'), deleteAdminReview);

router.get('/inventory/low-stock', validationMiddleware(getAdminInventorySchema, 'query'), getAdminLowStockInventory);
router.patch(
    '/inventory/:productId/stock',
    validationMiddleware(productIdParamSchema, 'params'),
    validationMiddleware(updateInventoryStockSchema),
    updateAdminInventoryStock
);
router.get(
    '/inventory/:productId/history',
    validationMiddleware(productIdParamSchema, 'params'),
    getAdminInventoryHistory
);

router.get('/returns', validationMiddleware(getAdminReturnsSchema, 'query'), getAdminReturns);
router.patch(
    '/returns/:id/status',
    validationMiddleware(returnIdParamSchema, 'params'),
    validationMiddleware(updateReturnStatusSchema),
    updateAdminReturnStatus
);

router.get('/inquiries', validationMiddleware(getAdminInquiriesSchema, 'query'), getAdminInquiries);
router.patch(
    '/inquiries/:id',
    validationMiddleware(inquiryIdParamSchema, 'params'),
    validationMiddleware(updateInquiryStatusSchema),
    updateAdminInquiryStatus
);
router.get('/newsletter', validationMiddleware(getAdminNewsletterSchema, 'query'), getAdminNewsletter);

router.get('/audit-logs', validationMiddleware(getAdminAuditLogsSchema, 'query'), getAdminAuditLogs);

module.exports = router;
