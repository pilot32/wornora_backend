jest.mock('../modules/sales/sale.model', () => ({
    find: () => ({ sort: () => ({ lean: async () => [] }) }),
}));

const express = require('express');
const request = require('supertest');

jest.mock('mongoose', () => {
    const actual = jest.requireActual('mongoose');
    return {
        ...actual,
        startSession: jest.fn(),
    };
});

jest.mock('../modules/coupons/coupon.model', () => ({
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
}));

jest.mock('../modules/order/order.model', () => ({
    countDocuments: jest.fn(),
    exists: jest.fn(),
    create: jest.fn(),
    find: jest.fn(),
    findById: jest.fn(),
    findOne: jest.fn(),
}));

jest.mock('../modules/products/products.model', () => ({
    find: jest.fn(),
    findOne: jest.fn(),
    findById: jest.fn(),
    findByIdAndUpdate: jest.fn(),
    countDocuments: jest.fn(),
    updateOne: jest.fn(),
    aggregate: jest.fn(),
    populate: jest.fn(),
}));

jest.mock('../modules/categories/category.model', () => ({
    find: jest.fn(),
    findById: jest.fn(),
}));

jest.mock('../modules/subcategories/subcategory.model', () => ({
    find: jest.fn(),
    findById: jest.fn(),
}));

jest.mock('../modules/payments/razorpay.gateway', () => ({
    createRazorpayOrder: jest.fn(),
    getRazorpayKeyId: jest.fn(),
    verifyRazorpayPaymentSignature: jest.fn(),
}));

jest.mock('../modules/cart/cart.model', () => ({
    findOne: jest.fn(),
    updateOne: jest.fn(),
}));

jest.mock('../modules/users/user.models', () => ({
    findById: jest.fn(),
    findOne: jest.fn(),
}));

jest.mock('../modules/address/address.service', () => ({
    getAddressByIdService: jest.fn(),
}));

jest.mock('../modules/shipping/shipping.service', () => ({
    quoteCartShipment: jest.fn(),
}));

jest.mock('../modules/notifications/order-notification.service', () => ({
    notifyOrderPlaced: jest.fn(),
    notifyOrderStatusChanged: jest.fn(),
    notifyOrderCancelledByCustomer: jest.fn(),
}));

const mongoose = require('mongoose');
const Coupon = require('../modules/coupons/coupon.model');
const Order = require('../modules/order/order.model');
const Product = require('../modules/products/products.model');
const Category = require('../modules/categories/category.model');
const Subcategory = require('../modules/subcategories/subcategory.model');
const Cart = require('../modules/cart/cart.model');
const User = require('../modules/users/user.models');
const { getAddressByIdService } = require('../modules/address/address.service');
const { quoteCartShipment } = require('../modules/shipping/shipping.service');

const jwt = require('jsonwebtoken');
const {
    validateCouponForCartService,
    incrementCouponUsage,
    decrementCouponUsage,
} = require('../modules/coupons/coupon.service');
const {
    createCodOrderService,
    verifyRazorpayPaymentService,
    cancelMyOrderService,
    getAllOrdersService,
} = require('../modules/order/order.service');
const { getAllProducts, getProductById } = require('../modules/customer/customer.controller');
const { getAllCategoryService } = require('../modules/categories/category.service');
const { getAllSubCategoriesService } = require('../modules/subcategories/subcategory.service');
const { updateProductByIdService } = require('../modules/products/products.service');
const { getProfile } = require('../modules/auth/auth.controller');
const authMiddleware = require('../middlewares/auth.middleware');
const roleMiddleware = require('../middlewares/role.middleware');
const { verifyRazorpayPaymentSignature } = require('../modules/payments/razorpay.gateway');
const { addToCart } = require('../modules/cart/cart.controller');

const createMockRes = () => {
    const res = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
};

describe('Backend audit bug fixes', () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
        jest.clearAllMocks();
        process.env = { ...originalEnv };
        process.env.JWT_SECRET = 'test-secret';
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    test('validateCouponForCartService enforces perUserLimit when userId is passed', async () => {
        Coupon.findOne.mockResolvedValue({
            code: 'WELCOME10',
            discountType: 'percentage',
            discountValue: 10,
            minimumCartValue: 0,
            maximumDiscountAmount: 800,
            usageLimit: null,
            usedCount: 0,
            perUserLimit: 1,
            isActive: true,
        });
        Order.countDocuments.mockResolvedValue(1);

        await expect(
            validateCouponForCartService('welcome10', 2000, new Date(), '507f1f77bcf86cd799439011')
        ).rejects.toThrow('You have reached the usage limit for this coupon');
    });

    test('incrementCouponUsage atomically increments usedCount and throws if usageLimit reached', async () => {
        Coupon.findOneAndUpdate.mockResolvedValueOnce({ code: 'FESTIVE20', usedCount: 1 });
        const updated = await incrementCouponUsage('festive20', 'mock-session');
        expect(updated.usedCount).toBe(1);
        expect(Coupon.findOneAndUpdate).toHaveBeenCalledWith(
            expect.objectContaining({
                code: 'FESTIVE20',
                isActive: true,
            }),
            { $inc: { usedCount: 1 } },
            { new: true, session: 'mock-session' }
        );

        Coupon.findOneAndUpdate.mockResolvedValueOnce(null);
        await expect(incrementCouponUsage('FESTIVE20')).rejects.toThrow(
            'Coupon is no longer valid or usage limit reached'
        );
    });

    test('createCodOrderService increments coupon usedCount and cancelMyOrderService decrements it', async () => {
        const mockSession = {
            withTransaction: jest.fn(async (fn) => fn()),
            endSession: jest.fn().mockResolvedValue(),
        };
        mongoose.startSession.mockResolvedValue(mockSession);

        const userId = '507f1f77bcf86cd799439011';
        const productId = '507f1f77bcf86cd799439012';
        const addressId = '507f1f77bcf86cd799439013';

        User.findById.mockResolvedValue({ _id: userId, email: 'user@example.com' });
        Cart.findOne.mockReturnValue({
            populate: jest.fn().mockResolvedValue({
                _id: 'cart-1',
                userId,
                appliedCoupon: 'WELCOME10',
                items: [{
                    productId: {
                        _id: productId,
                        name: 'Kurti',
                        slug: 'kurti',
                        price: 2000,
                        discountedPrice: 1500,
                        images: ['https://example.com/1.jpg'],
                        stock: 5,
                        isActive: true,
                        sizes: ['M'],
                    },
                    quantity: 1,
                    selectedSize: 'M',
                    selectedColor: '',
                }],
            }),
        });
        getAddressByIdService.mockResolvedValue({
            fullName: 'Asha',
            phone: '9876543210',
            addressLine1: 'Line 1',
            city: 'Jaipur',
            state: 'Rajasthan',
            postalCode: '302001',
        });
        Coupon.findOne.mockResolvedValue({
            code: 'WELCOME10',
            discountType: 'percentage',
            discountValue: 10,
            minimumCartValue: 0,
            maximumDiscountAmount: 800,
            usageLimit: 10,
            usedCount: 0,
            perUserLimit: 1,
            isActive: true,
        });
        Order.countDocuments.mockResolvedValue(0);
        quoteCartShipment.mockResolvedValue({
            provider: 'mock',
            providerQuoteId: 'q-1',
            recommendedCourier: {
                courierId: 'c-1',
                courierName: 'Mock Surface',
                estimatedDeliveryDays: { min: 3, max: 5 },
            },
            shipment: { chargeableWeightKg: 0.5 },
            isEstimated: true,
            deliveryCharge: 50,
        });
        Order.exists.mockResolvedValue(false);
        Product.updateOne.mockResolvedValue({ modifiedCount: 1 });
        Coupon.findOneAndUpdate.mockResolvedValue({ code: 'WELCOME10', usedCount: 1 });
        Order.create.mockResolvedValue([{
            _id: 'order-1',
            orderNumber: 'ORD-20261213-AAAAAA',
            orderStatus: 'PLACED',
            appliedCoupon: { code: 'WELCOME10', discountType: 'percentage', discountValue: 10 },
            orderItems: [{ productId, quantity: 1 }],
        }]);
        Cart.updateOne.mockResolvedValue({ modifiedCount: 1 });

        const order = await createCodOrderService(userId, { shippingAddressId: addressId, paymentMethod: 'COD' });
        expect(order.appliedCoupon.code).toBe('WELCOME10');
        expect(Coupon.findOneAndUpdate).toHaveBeenCalledWith(
            expect.objectContaining({ code: 'WELCOME10' }),
            { $inc: { usedCount: 1 } },
            expect.objectContaining({ session: mockSession })
        );

        const orderDoc = {
            _id: 'order-1',
            orderStatus: 'PLACED',
            payment: { status: 'PENDING' },
            appliedCoupon: { code: 'WELCOME10' },
            orderItems: [{ productId, quantity: 1 }],
            save: jest.fn().mockResolvedValue(),
        };
        Order.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(orderDoc) });
        Coupon.findOneAndUpdate.mockResolvedValue({ code: 'WELCOME10', usedCount: 0 });

        await cancelMyOrderService(userId, 'order-1', { cancellationReason: 'Changed mind' });
        expect(orderDoc.orderStatus).toBe('CANCELLED');
        expect(Coupon.findOneAndUpdate).toHaveBeenCalledWith(
            { code: 'WELCOME10', usedCount: { $gt: 0 } },
            { $inc: { usedCount: -1 } },
            { new: true, session: mockSession }
        );
    });

    test('customer getAllProducts filters by effective price and escapes search regex', async () => {
        const rows = [{ _id: 'p1', price: 1400, discountedPrice: 1100 }, { _id: 'p2', price: 1501 }];
        Product.find.mockReturnValueOnce({
            select: jest.fn().mockReturnThis(),
            sort: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue(rows),
        }).mockReturnValueOnce({
            populate: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue(rows),
        });

        const req = {
            query: {
                minPrice: '1000',
                maxPrice: '1500',
                search: 'kurti(silk)+',
            },
        };
        const res = createMockRes();

        await getAllProducts(req, res);

        const usedFilter = Product.find.mock.calls[0][0];
        expect(res.json.mock.calls[0][0].products.map((product) => product._id)).toEqual(['p1']);
        expect(usedFilter.$or[0].name.$regex).toBe('kurti\\(silk\\)\\+');
        expect(res.status).toHaveBeenCalledWith(200);
    });

    test('customer getProductById returns 404 when product is missing', async () => {
        Product.findOne.mockReturnValue({
            populate: jest.fn().mockReturnValue({
                populate: jest.fn().mockResolvedValue(null),
            }),
        });

        const req = { params: { id: '507f1f77bcf86cd799439011' } };
        const res = createMockRes();

        await getProductById(req, res);

        expect(res.status).toHaveBeenCalledWith(404);
    });

    test('getAllCategoryService returns empty array instead of throwing 404', async () => {
        Category.find.mockReturnValue({
            sort: jest.fn().mockResolvedValue([]),
        });

        const categories = await getAllCategoryService({});
        expect(categories).toEqual([]);
    });

    test('updateProductByIdService allows clearing discountedPrice while lowering price', async () => {
        Product.findById.mockResolvedValue({
            _id: 'prod-1',
            categoryId: 'cat-1',
            subcategoryId: 'sub-1',
            price: 2000,
            discountedPrice: 1800,
            images: ['https://example.com/product.jpg'],
            colors: [{ name: 'Red' }],
        });
        Category.findById.mockResolvedValue({ _id: 'cat-1' });
        Subcategory.findById.mockResolvedValue({ _id: 'sub-1', categoryId: 'cat-1' });
        Product.findByIdAndUpdate.mockReturnValue({
            populate: jest.fn().mockReturnValue({
                populate: jest.fn().mockResolvedValue({ _id: 'prod-1', price: 1200, discountedPrice: null }),
            }),
        });

        const updated = await updateProductByIdService('prod-1', { price: 1200, discountedPrice: null });
        expect(updated.price).toBe(1200);
        expect(updated.discountedPrice).toBeNull();
    });

    test('getAllOrdersService searches shippingAddress.fullName and escapes regex characters', async () => {
        const orderQuery = {
            sort: jest.fn().mockReturnThis(),
            skip: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue([]),
        };
        Order.find.mockReturnValue(orderQuery);
        Order.countDocuments.mockResolvedValue(0);

        await getAllOrdersService({ search: 'Asha+Test' });
        const filter = Order.find.mock.calls[0][0];
        expect(filter.$or).toEqual(
            expect.arrayContaining([
                { 'shippingAddress.fullName': { $regex: 'Asha\\+Test', $options: 'i' } },
            ])
        );
    });

    test('GET /api/auth/profile returns DB user and promotes whitelisted admin email', async () => {
        process.env.ADMIN_EMAILS = 'admin@wornora.com';
        const mockUser = {
            _id: '507f1f77bcf86cd799439011',
            name: 'Admin Owner',
            email: 'admin@wornora.com',
            role: 'USER',
            save: jest.fn().mockResolvedValue(true),
            toJSON() {
                return {
                    _id: this._id,
                    name: this.name,
                    email: this.email,
                    role: this.role,
                };
            },
        };
        User.findById.mockResolvedValue(mockUser);

        const req = { user: { userId: '507f1f77bcf86cd799439011', role: 'USER' } };
        const res = createMockRes();

        await getProfile(req, res);

        expect(mockUser.role).toBe('ADMIN');
        expect(mockUser.save).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                user: expect.objectContaining({
                    name: 'Admin Owner',
                    email: 'admin@wornora.com',
                    role: 'ADMIN',
                }),
                token: expect.any(String),
            })
        );
    });

    test('authMiddleware blocks suspended users with 403 and syncs DB role changes immediately', async () => {
        const testApp = express();
        testApp.get('/protected', authMiddleware, (req, res) => res.json({ user: req.user }));
        testApp.get('/admin-only', authMiddleware, roleMiddleware('ADMIN'), (req, res) => res.json({ ok: true }));
        testApp.get('/profile', authMiddleware, getProfile);

        const staleToken = jwt.sign({ userId: '507f1f77bcf86cd799439011', role: 'ADMIN' }, 'test-secret');

        User.findById.mockResolvedValueOnce({
            _id: '507f1f77bcf86cd799439011',
            email: 'user@example.com',
            role: 'USER',
            isBlocked: true,
        });
        const blockedRes = await request(testApp)
            .get('/protected')
            .set('Authorization', `Bearer ${staleToken}`);
        expect(blockedRes.status).toBe(403);

        User.findById.mockResolvedValueOnce({
            _id: '507f1f77bcf86cd799439011',
            email: 'user@example.com',
            role: 'USER',
            isBlocked: false,
        });
        const demotedRes = await request(testApp)
            .get('/admin-only')
            .set('Authorization', `Bearer ${staleToken}`);
        expect(demotedRes.status).toBe(403);

        const refreshedMockUser = {
            _id: '507f1f77bcf86cd799439011',
            name: 'Demoted User',
            email: 'user@example.com',
            role: 'USER',
            isBlocked: false,
            toJSON() {
                return { _id: this._id, name: this.name, email: this.email, role: this.role };
            },
        };
        User.findById.mockResolvedValue(refreshedMockUser);
        const profileRes = await request(testApp)
            .get('/profile')
            .set('Authorization', `Bearer ${staleToken}`);
        expect(profileRes.status).toBe(200);
        expect(profileRes.body.token).toEqual(expect.any(String));
    });

    test('discountedPrice: 0 is not treated as free in cart or COD order creation', async () => {
        const userId = '507f1f77bcf86cd799439011';
        const productId = '507f1f77bcf86cd799439012';
        const product = {
            _id: productId,
            name: 'Silk Saree',
            slug: 'silk-saree',
            price: 2500,
            discountedPrice: 0,
            images: ['https://example.com/saree.jpg'],
            stock: 5,
            isActive: true,
            sizes: [],
            colors: [],
        };

        Product.findById.mockResolvedValue(product);
        const cartDoc = {
            toObject() { return { items: this.items }; },
            _id: 'cart-1',
            userId,
            items: [],
            appliedCoupon: null,
            save: jest.fn().mockResolvedValue(),
            populate: jest.fn().mockImplementation(function () {
                this.items.forEach((item) => {
                    item.productId = product;
                });
                return Promise.resolve(this);
            }),
        };
        Cart.findOne.mockResolvedValue(cartDoc);

        const cartRes = createMockRes();
        await addToCart({ user: { userId }, body: { productId, quantity: 1 } }, cartRes);
        expect(cartRes.status).toHaveBeenCalledWith(200);
        expect(cartDoc.items[0].priceAddition).toBe(2500);

        const mockSession = {
            withTransaction: jest.fn(async (fn) => fn()),
            endSession: jest.fn().mockResolvedValue(),
        };
        mongoose.startSession.mockResolvedValue(mockSession);
        User.findById.mockResolvedValue({ _id: userId, email: 'user@example.com' });
        Cart.findOne.mockReturnValue({
            populate: jest.fn().mockResolvedValue({
                _id: 'cart-1',
                userId,
                appliedCoupon: null,
                items: [{ productId: product, quantity: 1, selectedSize: '', selectedColor: '' }],
            }),
        });
        getAddressByIdService.mockResolvedValue({
            fullName: 'Asha',
            phone: '9876543210',
            addressLine1: 'Line 1',
            city: 'Jaipur',
            state: 'Rajasthan',
            postalCode: '302001',
        });
        quoteCartShipment.mockResolvedValue({
            provider: 'mock',
            providerQuoteId: 'q-1',
            recommendedCourier: {
                courierId: 'c-1',
                courierName: 'Mock Surface',
                estimatedDeliveryDays: { min: 3, max: 5 },
            },
            shipment: { chargeableWeightKg: 0.5 },
            isEstimated: true,
            deliveryCharge: 0,
        });
        Order.exists.mockResolvedValue(false);
        Product.updateOne.mockResolvedValue({ modifiedCount: 1 });
        Order.create.mockImplementation(async (docs) => docs);
        Cart.updateOne.mockResolvedValue({ modifiedCount: 1 });

        const order = await createCodOrderService(userId, {
            shippingAddressId: '507f1f77bcf86cd799439013',
            paymentMethod: 'COD',
        });
        expect(order.subTotal).toBe(2500);
        expect(order.grandTotal).toBe(2500);
    });

    test('verifyRazorpayPaymentService enforces perUserLimit when verifying concurrent pending orders', async () => {
        const userId = '507f1f77bcf86cd799439011';
        const orderId = '507f1f77bcf86cd799439099';
        const productId = '507f1f77bcf86cd799439012';
        const pendingOrder = {
            _id: orderId,
            userId,
            orderStatus: 'PENDING',
            appliedCoupon: { code: 'WELCOME10' },
            orderItems: [{ productId, name: 'Kurti', quantity: 1 }],
            payment: {
                method: 'RAZORPAY',
                status: 'PENDING',
                paymentDetails: { razorpayOrderId: 'rzp_order_1' },
            },
        };
        Order.findOne.mockImplementation((filter) => {
            if (filter && filter._id === orderId) {
                return {
                    ...pendingOrder,
                    session: jest.fn().mockResolvedValue(pendingOrder),
                };
            }
            return Promise.resolve(pendingOrder);
        });
        verifyRazorpayPaymentSignature.mockReturnValue(true);

        const mockSession = {
            withTransaction: jest.fn(async (fn) => fn()),
            endSession: jest.fn().mockResolvedValue(),
        };
        mongoose.startSession.mockResolvedValue(mockSession);
        Product.updateOne.mockResolvedValue({ modifiedCount: 1 });
        Coupon.findOne.mockReturnValue({
            session: jest.fn().mockResolvedValue({
                code: 'WELCOME10',
                isActive: true,
                perUserLimit: 1,
            }),
        });
        Order.countDocuments.mockReturnValue({
            session: jest.fn().mockResolvedValue(1),
        });

        await expect(verifyRazorpayPaymentService(userId, {
            orderId,
            razorpayOrderId: 'rzp_order_1',
            razorpayPaymentId: 'pay_1',
            razorpaySignature: 'sig_1',
        })).rejects.toThrow('You have reached the usage limit for this coupon');
        expect(Coupon.findOneAndUpdate).not.toHaveBeenCalled();
    });

    test('customer getAllProducts sorts by effectivePrice when sortBy=price and categories/subcategories escape search regex', async () => {
        const rows = [{ _id: 'p1', price: 2000, discountedPrice: 900 }, { _id: 'p2', price: 850 }];
        Product.find.mockReturnValueOnce({
            select: jest.fn().mockReturnThis(),
            sort: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue(rows),
        }).mockReturnValueOnce({
            populate: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue(rows),
        });

        const res = createMockRes();
        await getAllProducts({ query: { sortBy: 'price', sortOrder: 'asc' } }, res);
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json.mock.calls[0][0].products.map((product) => product._id)).toEqual(['p2', 'p1']);

        Category.find.mockReturnValue({ sort: jest.fn().mockResolvedValue([]) });
        await getAllCategoryService({ search: 'Silk(New)+*' });
        expect(Category.find).toHaveBeenCalledWith({
            name: { $regex: 'Silk\\(New\\)\\+\\*', $options: 'i' },
        });

        Subcategory.find.mockReturnValue({
            populate: jest.fn().mockReturnValue({ sort: jest.fn().mockResolvedValue([]) }),
        });
        await getAllSubCategoriesService({ search: 'Top[1]' });
        expect(Subcategory.find).toHaveBeenCalledWith({
            $or: [
                { name: { $regex: 'Top\\[1\\]', $options: 'i' } },
                { slug: { $regex: 'Top\\[1\\]', $options: 'i' } },
            ],
        });
    });
});
