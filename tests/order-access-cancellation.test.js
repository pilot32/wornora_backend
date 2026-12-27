const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');

jest.mock('../modules/users/user.models', () => ({
    findById: jest.fn(),
}));
jest.mock('../modules/products/products.model', () => ({
    updateOne: jest.fn(),
}));
jest.mock('../modules/coupons/coupon.model', () => ({
    findOneAndUpdate: jest.fn(),
}));
jest.mock('../modules/order/order.model', () => ({
    findOne: jest.fn(),
}));
jest.mock('../modules/notifications/order-notification.service', () => ({
    notifyOrderPlaced: jest.fn(),
    notifyOrderStatusChanged: jest.fn(),
    notifyOrderCancelledByCustomer: jest.fn(),
}));

const app = require('../app');
const User = require('../modules/users/user.models');
const Product = require('../modules/products/products.model');
const Coupon = require('../modules/coupons/coupon.model');
const Order = require('../modules/order/order.model');

const CUSTOMER_ID = '507f1f77bcf86cd799439011';
const ADMIN_ID = '507f1f77bcf86cd799439012';
const ORDER_ID = '507f1f77bcf86cd799439088';
const PRODUCT_ID = '507f1f77bcf86cd799439021';

const makeAuthHeader = (userId = CUSTOMER_ID, role = 'CUSTOMER') => ({
    Authorization: `Bearer ${jwt.sign({ userId, role }, process.env.JWT_SECRET, { expiresIn: '1h' })}`,
});

const wrapQuery = (doc) => ({
    select: jest.fn().mockResolvedValue(doc),
    session: jest.fn().mockResolvedValue(doc),
});

const makeOrderDoc = (overrides = {}) => ({
    _id: ORDER_ID,
    userId: CUSTOMER_ID,
    orderNumber: 'ORD-20261216-CAN1',
    orderStatus: 'PLACED',
    payment: { method: 'COD', status: 'PENDING' },
    orderItems: [{ productId: PRODUCT_ID, name: 'Kurti', quantity: 2 }],
    appliedCoupon: { code: 'SAVE10' },
    adminNote: '',
    save: jest.fn().mockResolvedValue(true),
    ...overrides,
});

describe('Order access and cancellation edge cases', () => {
    const originalSecret = process.env.JWT_SECRET;
    let sessionSpy;

    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'test-jwt-secret';
        User.findById.mockImplementation(async (id) => ({
            _id: id,
            email: id === ADMIN_ID ? 'admin@wornora.com' : 'customer@wornora.com',
            role: id === ADMIN_ID ? 'ADMIN' : 'CUSTOMER',
            isBlocked: false,
        }));
        sessionSpy = jest.spyOn(mongoose, 'startSession').mockResolvedValue({
            withTransaction: async (fn) => fn(),
            endSession: jest.fn().mockResolvedValue(true),
        });
        Product.updateOne.mockResolvedValue({ modifiedCount: 1 });
        Coupon.findOneAndUpdate.mockResolvedValue({ code: 'SAVE10', usedCount: 0 });
    });

    afterAll(() => {
        sessionSpy?.mockRestore();
        if (originalSecret === undefined) {
            delete process.env.JWT_SECRET;
        } else {
            process.env.JWT_SECRET = originalSecret;
        }
    });

    test('should reject customer viewing or cancelling another user order (IDOR)', async () => {
        // Arrange: filter { _id, userId } yields null when another user requests
        Order.findOne.mockImplementation(() => wrapQuery(null));

        // Act
        const getRes = await request(app)
            .get(`/api/orders/${ORDER_ID}`)
            .set(makeAuthHeader(CUSTOMER_ID, 'CUSTOMER'));

        const cancelRes = await request(app)
            .patch(`/api/orders/${ORDER_ID}/cancel`)
            .set(makeAuthHeader(CUSTOMER_ID, 'CUSTOMER'))
            .send({ cancellationReason: 'Changed mind' });

        // Assert
        expect(getRes.status).toBe(404);
        expect(cancelRes.status).toBe(404);
        expect(Order.findOne).toHaveBeenCalledWith({ _id: ORDER_ID, userId: CUSTOMER_ID });
        expect(Product.updateOne).not.toHaveBeenCalled();
    });

    test('should allow admin to view any order by id without userId filter', async () => {
        // Arrange
        const order = makeOrderDoc();
        Order.findOne.mockImplementation(() => wrapQuery(order));

        // Act
        const res = await request(app)
            .get(`/api/orders/${ORDER_ID}`)
            .set(makeAuthHeader(ADMIN_ID, 'ADMIN'));

        // Assert
        expect(res.status).toBe(200);
        expect(Order.findOne).toHaveBeenCalledWith({ _id: ORDER_ID });
    });

    test.each(['PLACED', 'CONFIRMED'])(
        'should allow customer cancellation when orderStatus is %s',
        async (status) => {
            // Arrange
            const order = makeOrderDoc({ orderStatus: status });
            Order.findOne.mockImplementation(() => wrapQuery(order));

            // Act
            const res = await request(app)
                .patch(`/api/orders/${ORDER_ID}/cancel`)
                .set(makeAuthHeader())
                .send({ cancellationReason: 'Ordered wrong size' });

            // Assert
            expect(res.status).toBe(200);
            expect(order.orderStatus).toBe('CANCELLED');
            expect(Product.updateOne).toHaveBeenCalledTimes(1);
        }
    );

    test.each(['SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURNED'])(
        'should reject customer cancellation when orderStatus is %s',
        async (status) => {
            // Arrange
            const order = makeOrderDoc({ orderStatus: status });
            Order.findOne.mockImplementation(() => wrapQuery(order));

            // Act
            const res = await request(app)
                .patch(`/api/orders/${ORDER_ID}/cancel`)
                .set(makeAuthHeader())
                .send({ cancellationReason: 'Too late' });

            // Assert
            expect(res.status).toBe(400);
            expect(order.save).not.toHaveBeenCalled();
            expect(Product.updateOne).not.toHaveBeenCalled();
            expect(Coupon.findOneAndUpdate).not.toHaveBeenCalled();
        }
    );

    test('should restore stock and coupon usage exactly once across repeat cancellation attempts', async () => {
        // Arrange
        const order = makeOrderDoc({ orderStatus: 'PLACED' });
        Order.findOne.mockImplementation(() => wrapQuery(order));

        // Act 1: initial valid cancellation
        const firstRes = await request(app)
            .patch(`/api/orders/${ORDER_ID}/cancel`)
            .set(makeAuthHeader())
            .send({ cancellationReason: 'Need different color' });

        // Assert 1
        expect(firstRes.status).toBe(200);
        expect(order.orderStatus).toBe('CANCELLED');
        expect(Product.updateOne).toHaveBeenCalledTimes(1);
        expect(Coupon.findOneAndUpdate).toHaveBeenCalledTimes(1);

        // Act 2: repeat cancellation on same now-CANCELLED order
        const secondRes = await request(app)
            .patch(`/api/orders/${ORDER_ID}/cancel`)
            .set(makeAuthHeader())
            .send({ cancellationReason: 'Retry' });

        // Assert 2: rejected without second stock/coupon restoration
        expect(secondRes.status).toBe(400);
        expect(Product.updateOne).toHaveBeenCalledTimes(1);
        expect(Coupon.findOneAndUpdate).toHaveBeenCalledTimes(1);
    });
});
