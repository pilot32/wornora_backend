const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');

jest.mock('../modules/users/user.models', () => ({
    findById: jest.fn(),
}));
jest.mock('../modules/cart/cart.model', () => ({
    updateOne: jest.fn(),
}));
jest.mock('../modules/products/products.model', () => ({
    updateOne: jest.fn(),
}));
jest.mock('../modules/order/order.model', () => ({
    findOne: jest.fn(),
}));
jest.mock('../modules/notifications/order-notification.service', () => ({
    notifyOrderPlaced: jest.fn(),
    notifyOrderStatusChanged: jest.fn(),
}));

const app = require('../app');
const User = require('../modules/users/user.models');
const Cart = require('../modules/cart/cart.model');
const Product = require('../modules/products/products.model');
const Order = require('../modules/order/order.model');
const { notifyOrderPlaced } = require('../modules/notifications/order-notification.service');

const USER_ID = '507f1f77bcf86cd799439011';
const ORDER_ID = '507f1f77bcf86cd799439088';
const PRODUCT_ID = '507f1f77bcf86cd799439021';
const RAZORPAY_SECRET = 'rzp_test_secret_123456';

const makeAuthHeader = (userId = USER_ID) => ({
    Authorization: `Bearer ${jwt.sign({ userId, role: 'CUSTOMER' }, process.env.JWT_SECRET, { expiresIn: '1h' })}`,
});

const signRazorpayPayload = (razorpayOrderId, razorpayPaymentId, secret = RAZORPAY_SECRET) => (
    crypto
        .createHmac('sha256', secret)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex')
);

const makePendingOrder = (overrides = {}) => {
    const order = {
        _id: ORDER_ID,
        userId: USER_ID,
        orderNumber: 'ORD-20261216-RZP001',
        orderStatus: 'PENDING',
        subTotal: 1499,
        grandTotal: 1499,
        orderItems: [
            { productId: PRODUCT_ID, name: 'Red Printed Kurti', quantity: 1, unitPrice: 1499, totalPrice: 1499 },
        ],
        appliedCoupon: { code: null },
        payment: {
            method: 'RAZORPAY',
            status: 'PENDING',
            transactionId: null,
            paidAt: null,
            paymentDetails: {
                razorpayOrderId: 'order_RzpTest123',
                amount: 149900,
                currency: 'INR',
            },
        },
        save: jest.fn().mockResolvedValue(true),
        ...overrides,
    };
    return order;
};

const wrapFindOneWithSession = (order) => {
    const query = {
        session: jest.fn().mockResolvedValue(order),
        then: (resolve, reject) => Promise.resolve(order).then(resolve, reject),
    };
    return query;
};

describe('Razorpay payment verification (payment.route.js)', () => {
    const originalEnv = { ...process.env };
    let sessionSpy;

    beforeEach(() => {
        jest.clearAllMocks();
        process.env = {
            ...originalEnv,
            JWT_SECRET: 'test-jwt-secret',
            RAZORPAY_KEY_ID: 'rzp_test_key_123',
            RAZORPAY_KEY_SECRET: RAZORPAY_SECRET,
        };

        User.findById.mockResolvedValue({
            _id: USER_ID,
            email: 'asha@wornora.com',
            role: 'CUSTOMER',
            isBlocked: false,
        });

        sessionSpy = jest.spyOn(mongoose, 'startSession').mockResolvedValue({
            withTransaction: async (fn) => fn(),
            endSession: jest.fn().mockResolvedValue(true),
        });

        Product.updateOne.mockResolvedValue({ modifiedCount: 1 });
        Cart.updateOne.mockResolvedValue({ modifiedCount: 1 });
    });

    afterAll(() => {
        sessionSpy?.mockRestore();
        process.env = originalEnv;
    });

    test('should verify valid HMAC-SHA256 signature, mark order paid/placed, and clear cart', async () => {
        // Arrange
        const order = makePendingOrder();
        Order.findOne.mockImplementation(() => wrapFindOneWithSession(order));
        const rzpPaymentId = 'pay_RzpValid999';
        const signature = signRazorpayPayload('order_RzpTest123', rzpPaymentId);

        // Act
        const res = await request(app)
            .post('/api/payments/razorpay/verify')
            .set(makeAuthHeader())
            .send({
                orderId: ORDER_ID,
                razorpayOrderId: 'order_RzpTest123',
                razorpayPaymentId: rzpPaymentId,
                razorpaySignature: signature,
            });

        // Assert
        expect(res.status).toBe(200);
        expect(order.orderStatus).toBe('PLACED');
        expect(order.payment.status).toBe('PAID');
        expect(order.payment.transactionId).toBe(rzpPaymentId);
        expect(order.save).toHaveBeenCalledTimes(1);
        expect(Product.updateOne).toHaveBeenCalledTimes(1);
        expect(Cart.updateOne).toHaveBeenCalledTimes(1);
    });

    test.each([
        ['tampered signature', { razorpaySignature: 'deadbeef'.repeat(8) }],
        ['missing signature', { razorpaySignature: '' }],
        ['signature signed with wrong secret', { razorpaySignature: signRazorpayPayload('order_RzpTest123', 'pay_1', 'wrong_secret') }],
    ])(
        'should return 400 and leave order unpaid on %s',
        async (_label, override) => {
            // Arrange
            const order = makePendingOrder();
            Order.findOne.mockImplementation(() => wrapFindOneWithSession(order));

            // Act
            const res = await request(app)
                .post('/api/payments/razorpay/verify')
                .set(makeAuthHeader())
                .send({
                    orderId: ORDER_ID,
                    razorpayOrderId: 'order_RzpTest123',
                    razorpayPaymentId: 'pay_1',
                    ...override,
                });

            // Assert
            expect(res.status).toBe(400);
            expect(order.payment.status).toBe('PENDING');
            expect(order.orderStatus).toBe('PENDING');
            expect(order.save).not.toHaveBeenCalled();
            expect(Product.updateOne).not.toHaveBeenCalled();
        }
    );

    test('should reject mismatched razorpayOrderId or unauthorized user ownership', async () => {
        // Arrange 1: mismatched razorpayOrderId
        const order = makePendingOrder();
        Order.findOne.mockImplementationOnce(() => wrapFindOneWithSession(order));

        // Act 1
        const mismatchRes = await request(app)
            .post('/api/payments/razorpay/verify')
            .set(makeAuthHeader())
            .send({
                orderId: ORDER_ID,
                razorpayOrderId: 'order_Other999',
                razorpayPaymentId: 'pay_1',
                razorpaySignature: signRazorpayPayload('order_Other999', 'pay_1'),
            });

        // Assert 1
        expect(mismatchRes.status).toBe(400);
        expect(mismatchRes.body.message).toMatch(/does not match/i);

        // Arrange 2: order belongs to another user -> Order.findOne({ _id, userId }) returns null
        Order.findOne.mockImplementationOnce(() => wrapFindOneWithSession(null));

        // Act 2
        const ownerRes = await request(app)
            .post('/api/payments/razorpay/verify')
            .set(makeAuthHeader())
            .send({
                orderId: ORDER_ID,
                razorpayOrderId: 'order_RzpTest123',
                razorpayPaymentId: 'pay_1',
                razorpaySignature: signRazorpayPayload('order_RzpTest123', 'pay_1'),
            });

        // Assert 2
        expect(ownerRes.status).toBe(404);
    });

    test('should handle repeat/duplicate verification callback idempotently without double-deducting stock', async () => {
        // Arrange: order is already PAID and PLACED with the same razorpayPaymentId
        const alreadyPaidOrder = makePendingOrder({
            orderStatus: 'PLACED',
            payment: {
                method: 'RAZORPAY',
                status: 'PAID',
                transactionId: 'pay_RzpDup123',
                paidAt: new Date(),
                paymentDetails: {
                    razorpayOrderId: 'order_RzpTest123',
                    razorpayPaymentId: 'pay_RzpDup123',
                    razorpaySignatureVerified: true,
                },
            },
        });
        Order.findOne.mockImplementation(() => wrapFindOneWithSession(alreadyPaidOrder));

        // Act
        const res = await request(app)
            .post('/api/payments/razorpay/verify')
            .set(makeAuthHeader())
            .send({
                orderId: ORDER_ID,
                razorpayOrderId: 'order_RzpTest123',
                razorpayPaymentId: 'pay_RzpDup123',
                razorpaySignature: signRazorpayPayload('order_RzpTest123', 'pay_RzpDup123'),
            });

        // Assert: idempotent repeat should return 200 with the paid order and never re-deduct stock
        expect(res.status).toBe(200);
        expect(Product.updateOne).not.toHaveBeenCalled();
        expect(Cart.updateOne).not.toHaveBeenCalled();
        expect(notifyOrderPlaced).not.toHaveBeenCalled();
    });

    test.each(['changed-payment', 'changed-order', 'invalid-signature', 'refunded'])(
        'does not accept an already completed payment with %s', async (scenario) => {
            const order = makePendingOrder();
            order.orderStatus = 'PLACED';
            order.payment.status = scenario === 'refunded' ? 'REFUNDED' : 'PAID';
            order.payment.transactionId = 'pay_original';
            order.payment.paymentDetails = {
                razorpayOrderId: 'order_RzpTest123',
                razorpayPaymentId: 'pay_original',
                razorpaySignatureVerified: true,
            };
            Order.findOne.mockImplementation(() => wrapFindOneWithSession(order));
            const razorpayOrderId = scenario === 'changed-order' ? 'order_other' : 'order_RzpTest123';
            const razorpayPaymentId = scenario === 'changed-payment' ? 'pay_other' : 'pay_original';
            const response = await request(app).post('/api/payments/razorpay/verify')
                .set(makeAuthHeader()).send({
                    orderId: ORDER_ID, razorpayOrderId, razorpayPaymentId,
                    razorpaySignature: scenario === 'invalid-signature' ? '0'.repeat(64)
                        : signRazorpayPayload(razorpayOrderId, razorpayPaymentId),
                });
            expect(response.status).toBe(400);
            expect(Product.updateOne).not.toHaveBeenCalled();
            expect(Cart.updateOne).not.toHaveBeenCalled();
            expect(order.save).not.toHaveBeenCalled();
            expect(notifyOrderPlaced).not.toHaveBeenCalled();
        }
    );

    test('returns success when another request completes payment before the transaction read', async () => {
        const pending = makePendingOrder();
        const paid = makePendingOrder({ orderStatus: 'PLACED' });
        paid.payment.status = 'PAID';
        paid.payment.transactionId = 'pay_concurrent';
        paid.payment.paymentDetails = {
            razorpayOrderId: 'order_RzpTest123', razorpayPaymentId: 'pay_concurrent',
            razorpaySignatureVerified: true,
        };
        Order.findOne.mockImplementationOnce(() => wrapFindOneWithSession(pending))
            .mockImplementation(() => wrapFindOneWithSession(paid));
        const response = await request(app).post('/api/payments/razorpay/verify')
            .set(makeAuthHeader()).send({
                orderId: ORDER_ID, razorpayOrderId: 'order_RzpTest123', razorpayPaymentId: 'pay_concurrent',
                razorpaySignature: signRazorpayPayload('order_RzpTest123', 'pay_concurrent'),
            });
        expect(response.status).toBe(200);
        expect(Product.updateOne).not.toHaveBeenCalled();
        expect(Cart.updateOne).not.toHaveBeenCalled();
        expect(notifyOrderPlaced).not.toHaveBeenCalled();
    });

    test('should return 500 and avoid clearing cart if DB save fails after signature verification', async () => {
        // Arrange
        const order = makePendingOrder({
            save: jest.fn().mockRejectedValue(new Error('Database write failure')),
        });
        Order.findOne.mockImplementation(() => wrapFindOneWithSession(order));
        const rzpPaymentId = 'pay_RzpFailSave1';
        const signature = signRazorpayPayload('order_RzpTest123', rzpPaymentId);

        // Act
        const res = await request(app)
            .post('/api/payments/razorpay/verify')
            .set(makeAuthHeader())
            .send({
                orderId: ORDER_ID,
                razorpayOrderId: 'order_RzpTest123',
                razorpayPaymentId: rzpPaymentId,
                razorpaySignature: signature,
            });

        // Assert
        expect(res.status).toBe(500);
        expect(Cart.updateOne).not.toHaveBeenCalled();
    });
});
