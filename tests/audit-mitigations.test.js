jest.mock('../modules/sales/sale.model', () => ({
    find: () => ({ sort: () => ({ lean: async () => [] }) }),
}));

const request = require('supertest');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');

jest.mock('../modules/categories/category.model', () => ({
    find: jest.fn(),
    findById: jest.fn(),
    findByIdAndDelete: jest.fn(),
}));

jest.mock('../modules/subcategories/subcategory.model', () => ({
    find: jest.fn(),
    findById: jest.fn(),
    exists: jest.fn(),
}));

jest.mock('../modules/products/products.model', () => ({
    find: jest.fn(),
    findOne: jest.fn(),
    findById: jest.fn(),
    countDocuments: jest.fn(),
    aggregate: jest.fn(),
    populate: jest.fn(),
    exists: jest.fn(),
}));

jest.mock('../modules/coupons/coupon.model', () => ({
    find: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
}));

jest.mock('../modules/order/order.model', () => ({
    find: jest.fn(),
    findOne: jest.fn(),
    countDocuments: jest.fn(),
    aggregate: jest.fn(),
    exists: jest.fn(),
}));

jest.mock('../modules/users/user.models', () => ({
    findById: jest.fn(),
    findOne: jest.fn(),
}));

const app = require('../app');
const Category = require('../modules/categories/category.model');
const Subcategory = require('../modules/subcategories/subcategory.model');
const Product = require('../modules/products/products.model');
const Coupon = require('../modules/coupons/coupon.model');
const Order = require('../modules/order/order.model');
const User = require('../modules/users/user.models');
const { createMockShippingProvider } = require('../modules/shipping/providers/mock-shipping.provider');
const { deleteCategoryByIdService } = require('../modules/categories/category.service');
const { assertCouponValidForOrderCompletion } = require('../modules/coupons/coupon.service');
const { cancelPendingRazorpayOrderService, getMyOrdersService } = require('../modules/order/order.service');
const { getAllProducts, getNewArrivals, getProductById, getAvailableCoupons } = require('../modules/customer/customer.controller');

const createMockRes = () => {
    const res = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
};

describe('Audit & checkout mitigations', () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
        jest.clearAllMocks();
        process.env = { ...originalEnv };
        process.env.JWT_SECRET = 'test-secret';
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    test('mock shipping provider waives standard shipping fee at or above Rs. 1999 while separating COD fee', async () => {
        const provider = createMockShippingProvider();

        const prepaidFree = await provider.getQuote({
            pickupPostalCode: '751003',
            deliveryPostalCode: '560001',
            paymentMethod: 'RAZORPAY',
            declaredValue: 1999,
            shipment: { chargeableWeightKg: 1.0 },
        });
        expect(prepaidFree.freeShippingApplied).toBe(true);
        expect(prepaidFree.courierOptions[0].shippingFee).toBe(0);
        expect(prepaidFree.courierOptions[0].codFee).toBe(0);
        expect(prepaidFree.courierOptions[0].deliveryCharge).toBe(0);

        const codFreeShipping = await provider.getQuote({
            pickupPostalCode: '751003',
            deliveryPostalCode: '560001',
            paymentMethod: 'COD',
            declaredValue: 2500,
            shipment: { chargeableWeightKg: 1.0 },
        });
        expect(codFreeShipping.freeShippingApplied).toBe(true);
        expect(codFreeShipping.courierOptions[0].shippingFee).toBe(0);
        expect(codFreeShipping.courierOptions[0].codFee).toBe(50);
        expect(codFreeShipping.courierOptions[0].deliveryCharge).toBe(50);

        const belowThreshold = await provider.getQuote({
            pickupPostalCode: '751003',
            deliveryPostalCode: '560001',
            paymentMethod: 'RAZORPAY',
            declaredValue: 1200,
            shipment: { chargeableWeightKg: 0.5 },
        });
        expect(belowThreshold.freeShippingApplied).toBe(false);
        expect(belowThreshold.courierOptions[0].shippingFee).toBe(85);
        expect(belowThreshold.courierOptions[0].deliveryCharge).toBe(85);
    });

    test('admin-only GET /api/products and GET /api/subcategories reject unauthenticated and non-admin callers', async () => {
        const unauthProducts = await request(app).get('/api/products');
        expect(unauthProducts.status).toBe(401);

        const unauthSubs = await request(app).get('/api/subcategories');
        expect(unauthSubs.status).toBe(401);

        const customerToken = jwt.sign({ userId: '507f1f77bcf86cd799439011', role: 'USER' }, 'test-secret');
        User.findById.mockResolvedValue({
            _id: '507f1f77bcf86cd799439011',
            email: 'buyer@example.com',
            role: 'USER',
            isBlocked: false,
        });

        const customerProducts = await request(app)
            .get('/api/products')
            .set('Authorization', `Bearer ${customerToken}`);
        expect(customerProducts.status).toBe(403);

        const customerSubs = await request(app)
            .get('/api/subcategories')
            .set('Authorization', `Bearer ${customerToken}`);
        expect(customerSubs.status).toBe(403);
    });

    test('customer getProductById accepts both ObjectId and slug', async () => {
        const mockPopulateChain = (doc) => ({
            populate: jest.fn().mockReturnValue({
                populate: jest.fn().mockResolvedValue(doc),
            }),
        });

        Product.findOne.mockReturnValueOnce(mockPopulateChain({ _id: '507f1f77bcf86cd799439011', slug: 'silk-saree' }));
        const idRes = createMockRes();
        await getProductById({ params: { id: '507f1f77bcf86cd799439011' } }, idRes);
        expect(Product.findOne).toHaveBeenCalledWith({ _id: '507f1f77bcf86cd799439011', isActive: true });
        expect(idRes.status).toHaveBeenCalledWith(200);

        Product.findOne.mockReturnValueOnce(mockPopulateChain({ _id: '507f1f77bcf86cd799439012', slug: 'banarasi-silk-saree' }));
        const slugRes = createMockRes();
        await getProductById({ params: { id: 'Banarasi-Silk-Saree' } }, slugRes);
        expect(Product.findOne).toHaveBeenLastCalledWith({ slug: 'banarasi-silk-saree', isActive: true });
        expect(slugRes.status).toHaveBeenCalledWith(200);
    });

    test('customer getAllProducts supports sorting by discount', async () => {
        const rows = [{ _id: 'p1', price: 2000, discountedPrice: 1000 }, { _id: 'p2', price: 2000, discountedPrice: 800 }];
        Product.find.mockReturnValueOnce({
            select: jest.fn().mockReturnThis(),
            sort: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue(rows),
        }).mockReturnValueOnce({
            populate: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue(rows),
        });

        const res = createMockRes();
        await getAllProducts({ query: { sortBy: 'discount', sortOrder: 'desc' } }, res);
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json.mock.calls[0][0].products.map((product) => product._id)).toEqual(['p2', 'p1']);
    });

    test('deleteCategoryByIdService prevents deleting categories with active children', async () => {
        Subcategory.exists.mockResolvedValue(true);
        Product.exists.mockResolvedValue(false);

        await expect(deleteCategoryByIdService('507f1f77bcf86cd799439011')).rejects.toThrow(
            'Cannot delete category while subcategories or products belong to it'
        );
        expect(Category.findByIdAndDelete).not.toHaveBeenCalled();
    });

    test('assertCouponValidForOrderCompletion checks minimumCartValue when subtotal is provided', async () => {
        Coupon.findOne.mockResolvedValue({
            code: 'FESTIVE20',
            isActive: true,
            minimumCartValue: 1999,
            perUserLimit: 3,
        });

        await expect(
            assertCouponValidForOrderCompletion('FESTIVE20', '507f1f77bcf86cd799439011', null, null, 1500)
        ).rejects.toThrow('Minimum cart value for this coupon is 1999');
    });

    test('getAvailableCoupons filters out coupons whose perUserLimit is exhausted for authenticated user', async () => {
        Coupon.find.mockReturnValue({
            sort: jest.fn().mockReturnValue({
                select: jest.fn().mockReturnValue({
                    lean: jest.fn().mockResolvedValue([
                        { code: 'WELCOME10', perUserLimit: 1 },
                        { code: 'FESTIVE20', perUserLimit: 3 },
                    ]),
                }),
            }),
        });
        Order.aggregate.mockResolvedValue([{ _id: 'WELCOME10', count: 1 }]);

        const res = createMockRes();
        await getAvailableCoupons({ user: { userId: '507f1f77bcf86cd799439011' } }, res);

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({
            coupons: [{ code: 'FESTIVE20', perUserLimit: 3 }],
        });
    });

    test('cancelPendingRazorpayOrderService marks pending Razorpay attempt cancelled and failed', async () => {
        const pendingOrder = {
            _id: '507f1f77bcf86cd799439099',
            orderStatus: 'PENDING',
            payment: { method: 'RAZORPAY', status: 'PENDING', failureReason: null },
            save: jest.fn().mockResolvedValue(),
        };
        Order.findOne.mockResolvedValue(pendingOrder);

        const updated = await cancelPendingRazorpayOrderService('507f1f77bcf86cd799439011', {
            orderId: '507f1f77bcf86cd799439099',
            reason: 'Payment cancelled by customer',
        });

        expect(updated.orderStatus).toBe('CANCELLED');
        expect(updated.payment.status).toBe('FAILED');
        expect(updated.payment.failureReason).toBe('Payment cancelled by customer');
        expect(pendingOrder.save).toHaveBeenCalled();
    });

    test('getMyOrdersService excludes abandoned PENDING Razorpay attempts', async () => {
        const leanMock = jest.fn().mockResolvedValue([{ _id: 'ord-cod', orderStatus: 'PLACED' }]);
        const selectMock = jest.fn().mockReturnValue({ lean: leanMock });
        const sortMock = jest.fn().mockReturnValue({ select: selectMock });
        Order.find.mockReturnValue({ sort: sortMock });

        const orders = await getMyOrdersService('507f1f77bcf86cd799439011');
        expect(Order.find).toHaveBeenCalledWith({
            userId: '507f1f77bcf86cd799439011',
            orderStatus: { $ne: 'PENDING' },
        });
        expect(orders).toHaveLength(1);
    });

    test('customer getAllProducts supports onSale, newArrival, featured sort, and getNewArrivals prioritizes newArrival', async () => {
        const queryChain = {
            select: jest.fn().mockReturnThis(),
            sort: jest.fn().mockReturnThis(),
            populate: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue([
                { _id: 'p1', price: 1300, discountedPrice: 800 },
                { _id: 'p2', price: 800 },
                { _id: 'p3', price: 1400, discountedPrice: 450 },
            ]),
        };
        Product.find.mockReturnValue(queryChain);

        const res = createMockRes();
        await getAllProducts(
            { query: { newArrival: true, onSale: true, minPrice: 500, sortBy: 'featured' } },
            res
        );

        const usedFilter = Product.find.mock.calls[0][0];
        expect(usedFilter.newArrival).toBe(true);
        expect(res.json.mock.calls[0][0].products.map((product) => product._id)).toEqual(['p1']);
        expect(queryChain.sort).toHaveBeenCalledWith({ featured: -1, createdAt: -1, _id: 1 });
        expect(res.status).toHaveBeenCalledWith(200);

        const newArrivalsChain = {
            populate: jest.fn().mockReturnThis(),
            sort: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue([]),
        };
        Product.find.mockReturnValue(newArrivalsChain);
        const arrivalsRes = createMockRes();
        await getNewArrivals({}, arrivalsRes);
        expect(newArrivalsChain.sort).toHaveBeenCalledWith({ newArrival: -1, createdAt: -1 });
        expect(arrivalsRes.status).toHaveBeenCalledWith(200);
    });
});
