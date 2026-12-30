const express = require('express');
const router = express.Router();
const validationMiddleware = require('../../middlewares/validation.middleware');
const optionalAuthMiddleware = require('../../middlewares/optionalAuth.middleware');


const
{   getAllProducts,
    getFeaturedProducts,
    getNewArrivals,
    getProductById,
    getCustomerCategories,
    getCustomerSubcategories,
    getAvailableCoupons,
    getSaleNavigation,
    validateCustomerCoupon} = require('./customer.controller');
const {
    getCustomerProductsSchema,
    customerProductIdSchema,
    validateCustomerCouponSchema
} = require('../../validations/customer.validation');

router.get('/categories', getCustomerCategories);
router.get('/subcategories', getCustomerSubcategories);
router.get('/sale-navigation', getSaleNavigation);
router.get('/coupons', optionalAuthMiddleware, getAvailableCoupons);
router.post(
    '/coupons/validate',
    optionalAuthMiddleware,
    validationMiddleware(validateCustomerCouponSchema),
    validateCustomerCoupon
);

router.get(
    '/products',
    validationMiddleware(getCustomerProductsSchema, 'query'),
    getAllProducts,
);
router.get(
    '/products/featured',
    getFeaturedProducts,
);
router.get(
    '/products/new-arrivals',
    getNewArrivals,
);
router.get(
    '/products/:id',
    validationMiddleware(customerProductIdSchema, 'params'),
    getProductById,
);

module.exports = router;
