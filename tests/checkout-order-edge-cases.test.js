jest.mock('../modules/sales/sale.model', () => ({
    find: () => ({ sort: () => ({ lean: async () => [] }) }),
}));

const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const request = require('supertest');

jest.mock('../modules/users/user.models', () => ({
    findById: jest.fn(),
}));
jest.mock('../modules/cart/cart.model', () => ({
    findOne: jest.fn(),
    updateOne: jest.fn(),
}));
jest.mock('../modules/products/products.model', () => ({
    updateOne: jest.fn(),
}));
jest.mock('../modules/address/address.model', () => ({
    findOne: jest.fn(),
}));
jest.mock('../modules/order/order.model', () => ({
    findOne: jest.fn(),
    exists: jest.fn(),
    create: jest.fn(),
}));
jest.mock('../modules/shipping/shipping.service', () => ({
    quoteCartShipment: jest.fn(),
}));
jest.mock('../modules/notifications/order-notification.service', () => ({
    notifyOrderPlaced: jest.fn(),
    notifyOrderStatusChanged: jest.fn(),
}));

const app = require('../app');
const User = require('../modules/users/user.models');
const Cart = require('../modules/cart/cart.model');
const Product = require('../modules/products/products.model');
const Address = require('../modules/address/address.model');
const Order = require('../modules/order/order.model');
const { quoteCartShipment } = require('../modules/shipping/shipping.service');

const USER_ID = '507f1f77bcf86cd799439011';
const ADDRESS_ID = '507f1f77bcf86cd799439031';
const OTHER_ADDRESS_ID = '507f1f77bcf86cd799439032';
const PRODUCT_ID = '507f1f77bcf86cd799439021';

const makeAuthHeader = () => ({
    Authorization: `Bearer ${jwt.sign({ userId: USER_ID, role: 'CUSTOMER' }, process.env.JWT_SECRET, { expiresIn: '1h' })}`,
});

const makeAddress = (overrides = {}) => ({
    _id: ADDRESS_ID,
    userId: USER_ID,
    fullName: 'Asha Devi',
    phone: '9876543210',
    addressLine1: '12 Heritage Lane',
    addressLine2: '',
    city: 'Jaipur',
    state: 'Rajasthan',
    postalCode: '302001',
    country: 'India',
    ...overrides,
});

const makeShippingQuote = (deliveryCharge = 85) => ({
    provider: 'mock',
    providerQuoteId: 'mq-1',
    deliveryCharge,
    isEstimated: true,
    shipment: { chargeableWeightKg: 0.5 },
    recommendedCourier: {
        courierId: 'mock-surface',
        courierName: 'Mock Surface',
        estimatedDeliveryDays: { min: 4, max: 7 },
    },
});

describe('Checkout and order creation edge cases', () => {
    const originalSecret = process.env.JWT_SECRET;
    let sessionSpy;

    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'test-jwt-secret';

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

        Order.exists.mockResolvedValue(false);
        quoteCartShipment.mockResolvedValue(makeShippingQuote(85));
        Cart.updateOne.mockResolvedValue({ modifiedCount: 1 });
    });

    afterAll(() => {
        sessionSpy?.mockRestore();
        if (originalSecret === undefined) {
            delete process.env.JWT_SECRET;
        } else {
            process.env.JWT_SECRET = originalSecret;
        }
    });

    test('should ignore client-tampered prices/totals and calculate order totals server-side', async () => {
        // Arrange
        const product = {
            _id: PRODUCT_ID,
            name: 'Red Printed Kurti',
            slug: 'red-printed-kurti',
            price: 1899,
            discountedPrice: 1499,
            stock: 5,
            isActive: true,
            images: ['https://cdn.example.com/kurti.jpg'],
            sizes: ['M'],
        };
        Address.findOne.mockResolvedValue(makeAddress());
        Cart.findOne.mockReturnValue({
            populate: jest.fn().mockResolvedValue({
                _id: '507f1f77bcf86cd799439099',
                userId: USER_ID,
                items: [{ productId: product, quantity: 2, selectedSize: 'M', selectedColor: '' }],
                appliedCoupon: null,
            }),
        });
        Product.updateOne.mockResolvedValue({ modifiedCount: 1 });
        Order.create.mockImplementation(async ([doc]) => [{ _id: '507f1f77bcf86cd799439088', ...doc }]);

        // Act: attacker sends tampered price, subTotal, grandTotal, and orderItems
        const res = await request(app)
            .post('/api/orders')
            .set(makeAuthHeader())
            .send({
                shippingAddressId: ADDRESS_ID,
                paymentMethod: 'COD',
                subTotal: 1,
                grandTotal: 1,
                deliveryCharges: 0,
                orderItems: [{ productId: PRODUCT_ID, unitPrice: 1, totalPrice: 1, quantity: 2 }],
            });

        // Assert
        expect(res.status).toBe(201);
        const createdPayload = Order.create.mock.calls[0][0][0];
        expect(createdPayload.subTotal).toBe(2998);
        expect(createdPayload.deliveryCharges).toBe(85);
        expect(createdPayload.grandTotal).toBe(3083);
        expect(createdPayload.orderItems[0]).toMatchObject({
            originalPrice: 1899,
            unitPrice: 1499,
            totalPrice: 2998,
            quantity: 2,
        });
    });

    test('should reject checkout when shippingAddressId belongs to another user', async () => {
        // Arrange: Address.findOne({ _id: OTHER_ADDRESS_ID, userId }) returns null
        Address.findOne.mockResolvedValue(null);
        Cart.findOne.mockReturnValue({
            populate: jest.fn().mockResolvedValue({
                _id: '507f1f77bcf86cd799439099',
                userId: USER_ID,
                items: [],
            }),
        });

        // Act
        const res = await request(app)
            .post('/api/orders')
            .set(makeAuthHeader())
            .send({ shippingAddressId: OTHER_ADDRESS_ID, paymentMethod: 'COD' });

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.message).toMatch(/address not found/i);
        expect(Order.create).not.toHaveBeenCalled();
        expect(Product.updateOne).not.toHaveBeenCalled();
    });

    test('should abort checkout without clearing cart when stock sells out concurrently', async () => {
        // Arrange: product appeared in stock when cart loaded, but atomic $inc fails (modifiedCount: 0)
        const product = {
            _id: PRODUCT_ID,
            name: 'Silk Saree',
            slug: 'silk-saree',
            price: 3000,
            discountedPrice: null,
            stock: 2,
            isActive: true,
            images: [],
            sizes: [],
        };
        Address.findOne.mockResolvedValue(makeAddress());
        Cart.findOne.mockReturnValue({
            populate: jest.fn().mockResolvedValue({
                _id: '507f1f77bcf86cd799439099',
                userId: USER_ID,
                items: [{ productId: product, quantity: 2, selectedSize: '', selectedColor: '' }],
                appliedCoupon: null,
            }),
        });
        Product.updateOne.mockResolvedValue({ modifiedCount: 0 });

        // Act
        const res = await request(app)
            .post('/api/orders')
            .set(makeAuthHeader())
            .send({ shippingAddressId: ADDRESS_ID, paymentMethod: 'COD' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/no longer available in the requested quantity/i);
        expect(Order.create).not.toHaveBeenCalled();
        expect(Cart.updateOne).not.toHaveBeenCalled();
    });

    test('should preserve immutable order-price snapshots if product price changes later', async () => {
        // Arrange
        const product = {
            _id: PRODUCT_ID,
            name: 'Gold Jhumka',
            slug: 'gold-jhumka',
            price: 1200,
            discountedPrice: 999,
            stock: 5,
            isActive: true,
            images: [],
            sizes: [],
        };
        Address.findOne.mockResolvedValue(makeAddress());
        Cart.findOne.mockReturnValue({
            populate: jest.fn().mockResolvedValue({
                _id: '507f1f77bcf86cd799439099',
                userId: USER_ID,
                items: [{ productId: product, quantity: 1, selectedSize: '', selectedColor: '' }],
                appliedCoupon: null,
            }),
        });
        Product.updateOne.mockResolvedValue({ modifiedCount: 1 });
        Order.create.mockImplementation(async ([doc]) => ([{
            _id: '507f1f77bcf86cd799439088',
            ...JSON.parse(JSON.stringify(doc)),
        }]));

        // Act: place order, then mutate product price
        const res = await request(app)
            .post('/api/orders')
            .set(makeAuthHeader())
            .send({ shippingAddressId: ADDRESS_ID, paymentMethod: 'COD' });

        product.price = 2500;
        product.discountedPrice = 2200;

        // Assert: persisted order snapshot keeps original checkout prices
        expect(res.status).toBe(201);
        expect(res.body.data.order.orderItems[0]).toMatchObject({
            originalPrice: 1200,
            unitPrice: 999,
            totalPrice: 999,
        });
        expect(res.body.data.order.subTotal).toBe(999);
    });

    test('should return existing order without double-deducting stock on idempotent retry or E11000 conflict', async () => {
        // Arrange 1: retry hits existing order via Idempotency-Key
        const existingOrder = {
            _id: '507f1f77bcf86cd799439088',
            orderNumber: 'ORD-20261216-ABC123',
            checkoutRequestId: 'req-idem-1',
            grandTotal: 1084,
        };
        Order.findOne.mockResolvedValueOnce(existingOrder);

        // Act 1
        const retryRes = await request(app)
            .post('/api/orders')
            .set({ ...makeAuthHeader(), 'Idempotency-Key': 'req-idem-1' })
            .send({ shippingAddressId: ADDRESS_ID, paymentMethod: 'COD' });

        // Assert 1
        expect(retryRes.status).toBe(201);
        expect(retryRes.body.data.order.orderNumber).toBe('ORD-20261216-ABC123');
        expect(Product.updateOne).not.toHaveBeenCalled();
        expect(Order.create).not.toHaveBeenCalled();

        // Arrange 2: concurrent race causes E11000 on checkoutRequestId
        Order.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(existingOrder);
        const product = {
            _id: PRODUCT_ID,
            name: 'Gold Jhumka',
            slug: 'gold-jhumka',
            price: 999,
            discountedPrice: null,
            stock: 5,
            isActive: true,
            images: [],
            sizes: [],
        };
        Address.findOne.mockResolvedValue(makeAddress());
        Cart.findOne.mockReturnValue({
            populate: jest.fn().mockResolvedValue({
                _id: '507f1f77bcf86cd799439099',
                userId: USER_ID,
                items: [{ productId: product, quantity: 1, selectedSize: '', selectedColor: '' }],
                appliedCoupon: null,
            }),
        });
        Product.updateOne.mockResolvedValue({ modifiedCount: 1 });
        Order.create.mockRejectedValueOnce({ code: 11000, keyPattern: { checkoutRequestId: 1 } });

        // Act 2
        const raceRes = await request(app)
            .post('/api/orders')
            .set({ ...makeAuthHeader(), 'Idempotency-Key': 'req-idem-1' })
            .send({ shippingAddressId: ADDRESS_ID, paymentMethod: 'COD' });

        // Assert 2
        expect(raceRes.status).toBe(201);
        expect(raceRes.body.data.order.orderNumber).toBe('ORD-20261216-ABC123');
    });
});
