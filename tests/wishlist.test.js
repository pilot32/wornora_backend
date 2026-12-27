const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../modules/users/user.models', () => ({
    findById: jest.fn(),
}));
jest.mock('../modules/products/products.model', () => ({
    findOne: jest.fn(),
}));
jest.mock('../modules/wishlist/wishlist.model', () => ({
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    findOneAndDelete: jest.fn(),
    deleteMany: jest.fn(),
    exists: jest.fn(),
}));

const app = require('../app');
const User = require('../modules/users/user.models');
const Product = require('../modules/products/products.model');
const Wishlist = require('../modules/wishlist/wishlist.model');

const USER_ID = '507f1f77bcf86cd799439011';
const PRODUCT_ID = '507f1f77bcf86cd799439021';

const makeAuthHeader = () => ({
    Authorization: `Bearer ${jwt.sign({ userId: USER_ID, role: 'CUSTOMER' }, process.env.JWT_SECRET, { expiresIn: '1h' })}`,
});

describe('Wishlist API (wishlist.route.js)', () => {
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

    test('should add an active product to wishlist', async () => {
        // Arrange
        Product.findOne.mockResolvedValue({ _id: PRODUCT_ID, isActive: true });
        Wishlist.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(null) });
        const createdItem = {
            _id: '507f1f77bcf86cd799439051',
            userId: USER_ID,
            productId: PRODUCT_ID,
            populate: jest.fn().mockResolvedValue(true),
        };
        Wishlist.create.mockResolvedValue(createdItem);

        // Act
        const res = await request(app)
            .post('/api/wishlist')
            .set(makeAuthHeader())
            .send({ productId: PRODUCT_ID });

        // Assert
        expect(res.status).toBe(200);
        expect(Wishlist.create).toHaveBeenCalledWith({ userId: USER_ID, productId: PRODUCT_ID });
        expect(createdItem.populate).toHaveBeenCalled();
    });

    test('should return existing wishlist item without duplicating when added twice', async () => {
        // Arrange
        Product.findOne.mockResolvedValue({ _id: PRODUCT_ID, isActive: true });
        const existing = { _id: '507f1f77bcf86cd799439051', userId: USER_ID, productId: { _id: PRODUCT_ID } };
        Wishlist.findOne.mockReturnValue({ populate: jest.fn().mockResolvedValue(existing) });

        // Act
        const res = await request(app)
            .post('/api/wishlist')
            .set(makeAuthHeader())
            .send({ productId: PRODUCT_ID });

        // Assert
        expect(res.status).toBe(200);
        expect(Wishlist.create).not.toHaveBeenCalled();
    });

    test('should remove item, return 404 if missing, and clear entire wishlist', async () => {
        // Arrange 1: remove existing item
        Wishlist.findOneAndDelete.mockResolvedValueOnce({ _id: '507f1f77bcf86cd799439051' });

        // Act 1
        const removeRes = await request(app)
            .delete(`/api/wishlist/${PRODUCT_ID}`)
            .set(makeAuthHeader());

        // Assert 1
        expect(removeRes.status).toBe(200);
        expect(removeRes.body.data).toEqual({ productId: PRODUCT_ID, removed: true });

        // Arrange 2: remove missing item
        Wishlist.findOneAndDelete.mockResolvedValueOnce(null);

        // Act 2
        const missingRes = await request(app)
            .delete(`/api/wishlist/${PRODUCT_ID}`)
            .set(makeAuthHeader());

        // Assert 2
        expect(missingRes.status).toBe(404);

        // Arrange 3: clear wishlist
        Wishlist.deleteMany.mockResolvedValue({ deletedCount: 2 });

        // Act 3
        const clearRes = await request(app)
            .delete('/api/wishlist')
            .set(makeAuthHeader());

        // Assert 3
        expect(clearRes.status).toBe(200);
        expect(Wishlist.deleteMany).toHaveBeenCalledWith({ userId: USER_ID });
        expect(clearRes.body.data).toEqual({ cleared: true });
    });

    test('should report check-if-wishlisted status accurately', async () => {
        // Arrange
        Wishlist.exists.mockResolvedValueOnce({ _id: '1' }).mockResolvedValueOnce(null);

        // Act
        const inRes = await request(app)
            .get(`/api/wishlist/check/${PRODUCT_ID}`)
            .set(makeAuthHeader());
        const outRes = await request(app)
            .get(`/api/wishlist/check/${PRODUCT_ID}`)
            .set(makeAuthHeader());

        // Assert
        expect(inRes.status).toBe(200);
        expect(inRes.body.data).toEqual({ productId: PRODUCT_ID, inWishlist: true });
        expect(outRes.status).toBe(200);
        expect(outRes.body.data).toEqual({ productId: PRODUCT_ID, inWishlist: false });
    });

    test('should reject invalid productId format and inactive/deleted products gracefully', async () => {
        // Act 1: invalid ObjectId
        const invalidRes = await request(app)
            .post('/api/wishlist')
            .set(makeAuthHeader())
            .send({ productId: 'not-an-id' });

        // Assert 1
        expect(invalidRes.status).toBe(400);

        // Arrange 2: deleted or inactive product
        Product.findOne.mockResolvedValue(null);

        // Act 2
        const inactiveRes = await request(app)
            .post('/api/wishlist')
            .set(makeAuthHeader())
            .send({ productId: PRODUCT_ID });

        // Assert 2
        expect(inactiveRes.status).toBe(404);
        expect(Wishlist.create).not.toHaveBeenCalled();

        // Arrange 3: getWishlist filters out populated null (deleted/inactive) products
        Wishlist.find.mockReturnValue({
            populate: jest.fn().mockReturnValue({
                sort: jest.fn().mockReturnValue({
                    lean: jest.fn().mockResolvedValue([
                        { _id: '1', productId: { _id: PRODUCT_ID, name: 'Kurti' } },
                        { _id: '2', productId: null },
                    ]),
                }),
            }),
        });

        // Act 3
        const listRes = await request(app)
            .get('/api/wishlist')
            .set(makeAuthHeader());

        // Assert 3
        expect(listRes.status).toBe(200);
        expect(listRes.body.data.items).toHaveLength(1);
    });
});
