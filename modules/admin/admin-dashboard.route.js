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
} = require('../../validations/admin.validation');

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

module.exports = router;
