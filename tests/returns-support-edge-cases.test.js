const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../modules/users/user.models', () => ({
    findById: jest.fn(),
}));
jest.mock('../modules/order/order.model', () => ({
    findOne: jest.fn(),
}));
jest.mock('../modules/returns/return.model', () => ({
    findOne: jest.fn(),
    create: jest.fn(),
}));
jest.mock('../modules/support/contactInquiry.model', () => ({
    create: jest.fn(),
}));
jest.mock('../modules/support/newsletterSubscriber.model', () => ({
    findOne: jest.fn(),
    create: jest.fn(),
    findOneAndUpdate: jest.fn(),
}));

const app = require('../app');
const User = require('../modules/users/user.models');
const Order = require('../modules/order/order.model');
const ReturnRequest = require('../modules/returns/return.model');
const ContactInquiry = require('../modules/support/contactInquiry.model');
const NewsletterSubscriber = require('../modules/support/newsletterSubscriber.model');

const USER_ID = '507f1f77bcf86cd799439011';
const ORDER_ID = '507f1f77bcf86cd799439088';

const makeAuthHeader = () => ({
    Authorization: `Bearer ${jwt.sign({ userId: USER_ID, role: 'CUSTOMER' }, process.env.JWT_SECRET, { expiresIn: '1h' })}`,
});

describe('Returns and support validation edge cases', () => {
    const originalSecret = process.env.JWT_SECRET;

    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'test-jwt-secret';
        User.findById.mockResolvedValue({
            _id: USER_ID,
            email: 'asha@wornora.com',
            role: 'CUSTOMER',
            isBlocked: false,
        });
    });

    afterAll(() => {
        if (originalSecret === undefined) {
            delete process.env.JWT_SECRET;
        } else {
            process.env.JWT_SECRET = originalSecret;
        }
    });

    test('should reject duplicate active return request on the same order with 400', async () => {
        // Arrange
        Order.findOne.mockResolvedValue({
            _id: ORDER_ID,
            orderNumber: 'ORD-20261216-RET1',
            orderStatus: 'DELIVERED',
            deliveryDate: new Date(),
            orderItems: [{ productId: 'p-1', name: 'Kurti', quantity: 1, unitPrice: 1200 }],
        });
        ReturnRequest.findOne.mockResolvedValue({
            _id: '507f1f77bcf86cd799439071',
            status: 'REQUESTED',
        });

        // Act
        const res = await request(app)
            .post(`/api/orders/${ORDER_ID}/returns`)
            .set(makeAuthHeader())
            .send({ reason: 'Size did not fit properly' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/already active/i);
        expect(ReturnRequest.create).not.toHaveBeenCalled();
    });

    test('should reject return request when deliveryDate is missing and updatedAt is outside 7-day window', async () => {
        // Arrange
        const eightDaysAgo = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
        Order.findOne.mockResolvedValue({
            _id: ORDER_ID,
            orderNumber: 'ORD-20261216-RET2',
            orderStatus: 'DELIVERED',
            deliveryDate: null,
            updatedAt: eightDaysAgo,
        });

        // Act
        const res = await request(app)
            .post(`/api/orders/${ORDER_ID}/returns`)
            .set(makeAuthHeader())
            .send({ reason: 'Size did not fit properly' });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/return window/i);
        expect(ReturnRequest.create).not.toHaveBeenCalled();
    });

    test.each([
        ['missing name', { email: 'a@b.com', subject: 'Order help', message: 'Hello, I need help with my order.' }],
        ['invalid email', { name: 'Asha', email: 'not-an-email', subject: 'Order help', message: 'Hello, I need help with my order.' }],
        ['short message (< 10 chars)', { name: 'Asha', email: 'a@b.com', subject: 'Order help', message: 'Too short' }],
        ['missing message', { name: 'Asha', email: 'a@b.com', subject: 'Order help' }],
    ])(
        'should reject invalid contact inquiry (%s) with 400',
        async (_label, payload) => {
            // Act
            const res = await request(app)
                .post('/api/contact')
                .send(payload);

            // Assert
            expect(res.status).toBe(400);
            expect(ContactInquiry.create).not.toHaveBeenCalled();
        }
    );

    test.each([
        ['invalid email', { email: 'bad-email' }],
        ['empty email', { email: '' }],
        ['missing email', {}],
    ])(
        'should reject invalid newsletter subscribe/unsubscribe payload (%s) with 400',
        async (_label, payload) => {
            // Act
            const subRes = await request(app)
                .post('/api/newsletter/subscribe')
                .send(payload);
            const unsubRes = await request(app)
                .post('/api/newsletter/unsubscribe')
                .send(payload);

            // Assert
            expect(subRes.status).toBe(400);
            expect(unsubRes.status).toBe(400);
            expect(NewsletterSubscriber.create).not.toHaveBeenCalled();
            expect(NewsletterSubscriber.findOneAndUpdate).not.toHaveBeenCalled();
        }
    );
});
