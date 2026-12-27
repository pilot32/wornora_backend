const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../modules/users/user.models', () => ({
    findById: jest.fn(),
}));
jest.mock('../modules/products/products.model', () => ({
    findOne: jest.fn(),
    findByIdAndUpdate: jest.fn(),
}));
jest.mock('../modules/order/order.model', () => ({
    exists: jest.fn(),
}));
jest.mock('../modules/reviews/review.model', () => ({
    findOne: jest.fn(),
    create: jest.fn(),
    aggregate: jest.fn(),
}));

const app = require('../app');
const User = require('../modules/users/user.models');
const Product = require('../modules/products/products.model');
const Order = require('../modules/order/order.model');
const Review = require('../modules/reviews/review.model');

const USER_ID = '507f1f77bcf86cd799439011';
const PRODUCT_ID = '507f1f77bcf86cd799439021';
const REVIEW_ID = '507f1f77bcf86cd799439061';

const makeAuthHeader = (userId = USER_ID) => ({
    Authorization: `Bearer ${jwt.sign({ userId, role: 'CUSTOMER' }, process.env.JWT_SECRET, { expiresIn: '1h' })}`,
});

describe('Customer review edge cases (review.route.js)', () => {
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
        Product.findByIdAndUpdate.mockResolvedValue(true);
    });

    afterAll(() => {
        if (originalSecret === undefined) {
            delete process.env.JWT_SECRET;
        } else {
            process.env.JWT_SECRET = originalSecret;
        }
    });

    test.each([
        ['rating 0', { productId: PRODUCT_ID, rating: 0, comment: 'Too low' }],
        ['rating 6', { productId: PRODUCT_ID, rating: 6, comment: 'Too high' }],
        ['decimal rating', { productId: PRODUCT_ID, rating: 4.5, comment: 'Non-integer' }],
        ['missing rating', { productId: PRODUCT_ID, comment: 'Missing rating' }],
        ['comment exceeding 1000 chars', { productId: PRODUCT_ID, rating: 5, comment: 'a'.repeat(1001) }],
    ])(
        'should reject invalid review payload (%s) with 400',
        async (_label, payload) => {
            // Act
            const res = await request(app)
                .post('/api/reviews')
                .set(makeAuthHeader())
                .send(payload);

            // Assert
            expect(res.status).toBe(400);
            expect(Review.create).not.toHaveBeenCalled();
        }
    );

    test('should reject review creation without a delivered purchase (403) or on duplicate review (400)', async () => {
        // Arrange 1: no delivered purchase
        Product.findOne.mockResolvedValue({ _id: PRODUCT_ID, isActive: true });
        Order.exists.mockResolvedValueOnce(false);

        // Act 1
        const unverifiedRes = await request(app)
            .post('/api/reviews')
            .set(makeAuthHeader())
            .send({ productId: PRODUCT_ID, rating: 5, comment: 'Lovely!' });

        // Assert 1
        expect(unverifiedRes.status).toBe(403);
        expect(Review.create).not.toHaveBeenCalled();

        // Arrange 2: delivered purchase exists, but user already reviewed product
        Order.exists.mockResolvedValueOnce({ _id: '507f1f77bcf86cd799439088' });
        Review.findOne.mockResolvedValueOnce({ _id: REVIEW_ID });

        // Act 2
        const duplicateRes = await request(app)
            .post('/api/reviews')
            .set(makeAuthHeader())
            .send({ productId: PRODUCT_ID, rating: 4, comment: 'Second try' });

        // Assert 2
        expect(duplicateRes.status).toBe(400);
        expect(duplicateRes.body.message).toMatch(/already reviewed/i);
        expect(Review.create).not.toHaveBeenCalled();
    });

    test('should enforce ownership on review edit and delete (404 for another user)', async () => {
        // Arrange
        Review.findOne.mockResolvedValue(null);

        // Act
        const editRes = await request(app)
            .patch(`/api/reviews/${REVIEW_ID}`)
            .set(makeAuthHeader())
            .send({ rating: 2, comment: 'Hacked' });

        const deleteRes = await request(app)
            .delete(`/api/reviews/${REVIEW_ID}`)
            .set(makeAuthHeader());

        // Assert
        expect(editRes.status).toBe(404);
        expect(deleteRes.status).toBe(404);
        expect(Review.findOne).toHaveBeenCalledWith({ _id: REVIEW_ID, userId: USER_ID, isActive: true });
        expect(Product.findByIdAndUpdate).not.toHaveBeenCalled();
    });

    test('should recalculate product averageRating and reviewCount across create, edit, and delete', async () => {
        // Arrange: Create
        Product.findOne.mockResolvedValue({ _id: PRODUCT_ID, isActive: true });
        Order.exists.mockResolvedValue({ _id: '507f1f77bcf86cd799439088' });
        Review.findOne.mockResolvedValueOnce(null);

        const reviewDoc = {
            _id: REVIEW_ID,
            userId: USER_ID,
            productId: PRODUCT_ID,
            rating: 5,
            comment: 'Great fabric',
            isActive: true,
            save: jest.fn().mockResolvedValue(true),
            populate: jest.fn().mockResolvedValue(true),
        };
        Review.create.mockResolvedValue(reviewDoc);
        Review.aggregate.mockResolvedValueOnce([{ averageRating: 4.5, reviewCount: 2 }]);

        // Act 1: Create
        const createRes = await request(app)
            .post('/api/reviews')
            .set(makeAuthHeader())
            .send({ productId: PRODUCT_ID, rating: 5, comment: 'Great fabric' });

        // Assert 1
        expect(createRes.status).toBe(201);
        expect(Product.findByIdAndUpdate).toHaveBeenLastCalledWith(
            expect.anything(),
            { averageRating: 4.5, reviewCount: 2 }
        );

        // Arrange: Edit
        Review.findOne.mockResolvedValueOnce(reviewDoc);
        Review.aggregate.mockResolvedValueOnce([{ averageRating: 4.0, reviewCount: 2 }]);

        // Act 2: Edit
        const editRes = await request(app)
            .patch(`/api/reviews/${REVIEW_ID}`)
            .set(makeAuthHeader())
            .send({ rating: 4 });

        // Assert 2
        expect(editRes.status).toBe(200);
        expect(reviewDoc.rating).toBe(4);
        expect(Product.findByIdAndUpdate).toHaveBeenLastCalledWith(
            expect.anything(),
            { averageRating: 4.0, reviewCount: 2 }
        );

        // Arrange: Delete (last active review -> aggregate returns [])
        Review.findOne.mockResolvedValueOnce(reviewDoc);
        Review.aggregate.mockResolvedValueOnce([]);

        // Act 3: Delete
        const deleteRes = await request(app)
            .delete(`/api/reviews/${REVIEW_ID}`)
            .set(makeAuthHeader());

        // Assert 3
        expect(deleteRes.status).toBe(200);
        expect(reviewDoc.isActive).toBe(false);
        expect(Product.findByIdAndUpdate).toHaveBeenLastCalledWith(
            expect.anything(),
            { averageRating: 0, reviewCount: 0 }
        );
    });
});
