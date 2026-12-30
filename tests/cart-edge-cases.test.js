const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../modules/sales/sale.model', () => ({
    find: () => ({ sort: () => ({ lean: async () => [] }) }),
}));

jest.mock('../modules/users/user.models', () => ({
    findById: jest.fn(),
}));
jest.mock('../modules/cart/cart.model', () => ({
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
}));
jest.mock('../modules/products/products.model', () => ({
    findById: jest.fn(),
}));
jest.mock('../modules/coupons/coupon.service', () => ({
    validateCouponForCartService: jest.fn(),
    calculateCouponDiscount: jest.fn(),
}));

const app = require('../app');
const User = require('../modules/users/user.models');
const Cart = require('../modules/cart/cart.model');
const Product = require('../modules/products/products.model');
const {
    validateCouponForCartService,
    calculateCouponDiscount,
} = require('../modules/coupons/coupon.service');

const USER_ID = '507f1f77bcf86cd799439011';
const PRODUCT_ID_1 = '507f1f77bcf86cd799439021';
const PRODUCT_ID_2 = '507f1f77bcf86cd799439022';

const makeAuthHeader = () => {
    const token = jwt.sign(
        { userId: USER_ID, role: 'CUSTOMER' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
    );
    return { Authorization: `Bearer ${token}` };
};

const makeCartDoc = (items = [], appliedCoupon = null) => ({
    _id: '507f1f77bcf86cd799439099',
    userId: USER_ID,
    items,
    appliedCoupon,
    toObject() { return { items: this.items, appliedCoupon: this.appliedCoupon }; },
    save: jest.fn().mockResolvedValue(true),
    populate: jest.fn().mockImplementation(function () {
        return Promise.resolve(this);
    }),
});

describe('Cart and product selection edge cases', () => {
    const originalSecret = process.env.JWT_SECRET;

    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'test-jwt-secret';
        User.findById.mockResolvedValue({
            _id: USER_ID,
            email: 'customer@wornora.com',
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

    test.each([0, -2, 1.5, null, 'abc'])(
        'should reject invalid add-to-cart quantity (%p) with 400',
        async (badQty) => {
            // Arrange
            const headers = makeAuthHeader();

            // Act
            const res = await request(app)
                .post('/api/cart/add')
                .set(headers)
                .send({ productId: PRODUCT_ID_1, quantity: badQty });

            // Assert
            expect(res.status).toBe(400);
            expect(Product.findById).not.toHaveBeenCalled();
        }
    );

    test.each([0, -1, 2.5, null])(
        'should reject invalid update-quantity value (%p) with 400',
        async (badQty) => {
            // Arrange
            const headers = makeAuthHeader();

            // Act
            const res = await request(app)
                .patch(`/api/cart/${PRODUCT_ID_1}`)
                .set(headers)
                .send({ quantity: badQty });

            // Assert
            expect(res.status).toBe(400);
            expect(Cart.findOne).not.toHaveBeenCalled();
        }
    );

    test('should return 404 when adding a deleted or non-existent product', async () => {
        // Arrange
        Product.findById.mockResolvedValue(null);

        // Act
        const res = await request(app)
            .post('/api/cart/add')
            .set(makeAuthHeader())
            .send({ productId: PRODUCT_ID_1, quantity: 1 });

        // Assert
        expect(res.status).toBe(404);
        expect(res.body.message).toMatch(/not found/i);
    });

    test('should return 400 when adding an inactive product', async () => {
        // Arrange
        Product.findById.mockResolvedValue({
            _id: PRODUCT_ID_1,
            isActive: false,
            stock: 10,
            price: 1000,
        });

        // Act
        const res = await request(app)
            .post('/api/cart/add')
            .set(makeAuthHeader())
            .send({ productId: PRODUCT_ID_1, quantity: 1 });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/not available/i);
    });

    test('should return 404 or 400 when updating quantity for a deleted or inactive product', async () => {
        // Arrange
        const cart = makeCartDoc([
            { productId: PRODUCT_ID_1, selectedSize: 'M', selectedColor: '', quantity: 1, priceAddition: 1000 },
        ]);
        Cart.findOne.mockResolvedValue(cart);
        Product.findById.mockResolvedValueOnce(null);

        // Act: deleted product
        const deletedRes = await request(app)
            .patch(`/api/cart/${PRODUCT_ID_1}`)
            .set(makeAuthHeader())
            .send({ selectedSize: 'M', quantity: 2 });

        // Assert
        expect(deletedRes.status).toBe(404);

        // Arrange: inactive product
        Product.findById.mockResolvedValueOnce({
            _id: PRODUCT_ID_1,
            isActive: false,
            stock: 10,
            price: 1000,
        });

        // Act: inactive product
        const inactiveRes = await request(app)
            .patch(`/api/cart/${PRODUCT_ID_1}`)
            .set(makeAuthHeader())
            .send({ selectedSize: 'M', quantity: 2 });

        // Assert
        expect(inactiveRes.status).toBe(400);
        expect(cart.save).not.toHaveBeenCalled();
    });

    test('should reject quantity updates that exceed stock across combined variant rows', async () => {
        // Arrange
        const cart = makeCartDoc([
            { productId: PRODUCT_ID_1, selectedSize: 'M', selectedColor: 'Red', quantity: 2, priceAddition: 500 },
            { productId: PRODUCT_ID_1, selectedSize: 'M', selectedColor: 'Gold', quantity: 2, priceAddition: 500 },
        ]);
        Cart.findOne.mockResolvedValue(cart);
        Product.findById.mockResolvedValue({
            _id: PRODUCT_ID_1,
            isActive: true,
            stock: 4,
            price: 500,
        });

        // Act: updating Red row to 3 would make total 5 > stock 4
        const res = await request(app)
            .patch(`/api/cart/${PRODUCT_ID_1}`)
            .set(makeAuthHeader())
            .send({ selectedSize: 'M', selectedColor: 'Red', quantity: 3 });

        // Assert
        expect(res.status).toBe(400);
        expect(res.body.message).toMatch(/4 items in stock/i);
        expect(cart.save).not.toHaveBeenCalled();
    });

    test('should keep distinct size + colour combinations separate and merge identical size + colour rows', async () => {
        // Arrange
        const product = {
            _id: PRODUCT_ID_1,
            isActive: true,
            stock: 20,
            price: 1000,
            sizes: ['M', 'L'],
            colors: [{ name: 'Red' }, { name: 'Gold' }],
        };
        Product.findById.mockResolvedValue(product);
        const cart = makeCartDoc([
            { productId: PRODUCT_ID_1, selectedSize: 'M', selectedColor: 'Red', quantity: 1, priceAddition: 1000 },
        ]);
        Cart.findOne.mockResolvedValue(cart);

        // Act 1: add same size (M) with different colour (Gold) -> separate row
        const resDiffColor = await request(app)
            .post('/api/cart/add')
            .set(makeAuthHeader())
            .send({ productId: PRODUCT_ID_1, selectedSize: 'M', selectedColor: 'Gold', quantity: 2 });

        // Assert 1
        expect(resDiffColor.status).toBe(200);
        expect(cart.items).toHaveLength(2);
        expect(cart.items[1]).toMatchObject({ selectedSize: 'M', selectedColor: 'Gold', quantity: 2 });

        // Act 2: add identical M + Red -> merges into first row
        const resSameSelection = await request(app)
            .post('/api/cart/add')
            .set(makeAuthHeader())
            .send({ productId: PRODUCT_ID_1, selectedSize: 'M', selectedColor: 'Red', quantity: 3 });

        // Assert 2
        expect(resSameSelection.status).toBe(200);
        expect(cart.items).toHaveLength(2);
        expect(cart.items[0].quantity).toBe(4);
        expect(cart.items[1].quantity).toBe(2);
    });

    test('should recalculate subtotal, discount, and grandTotal across add, update, and remove', async () => {
        // Arrange
        const product1 = { _id: PRODUCT_ID_1, isActive: true, stock: 10, price: 1000, discountedPrice: 800, sizes: [], colors: [] };
        const product2 = { _id: PRODUCT_ID_2, isActive: true, stock: 10, price: 500, discountedPrice: null, sizes: [], colors: [] };
        const coupon = { code: 'SAVE10', discountType: 'percentage', discountValue: 10 };

        validateCouponForCartService.mockImplementation(async (code, subtotal) => {
            if (subtotal < 1000) {
                throw Object.assign(new Error('Minimum cart value for this coupon is 1000'), { statusCode: 400 });
            }
            return { coupon, code: 'SAVE10', discount: Math.round(subtotal * 0.1) };
        });
        calculateCouponDiscount.mockImplementation((cpn, subtotal) => Math.round(subtotal * 0.1));

        const cart = makeCartDoc(
            [{ productId: PRODUCT_ID_1, selectedSize: '', selectedColor: '', quantity: 1, priceAddition: 800 }],
            'SAVE10'
        );
        Cart.findOne.mockResolvedValue(cart);

        // Act 1: Add product2 (500 * 2 = 1000) -> subtotal 1800, discount 180, grandTotal 1620
        Product.findById.mockResolvedValueOnce(product2);
        const addRes = await request(app)
            .post('/api/cart/add')
            .set(makeAuthHeader())
            .send({ productId: PRODUCT_ID_2, quantity: 2 });

        // Assert 1
        expect(addRes.status).toBe(200);
        expect(addRes.body.summary).toEqual({
            subtotal: 1800,
            couponSubtotal: 1800,
            discount: 180,
            shipping: 0,
            grandTotal: 1620,
        });

        // Act 2: Update product2 quantity to 1 -> subtotal 1300, discount 130, grandTotal 1170
        Product.findById.mockResolvedValueOnce(product2);
        const updateRes = await request(app)
            .patch(`/api/cart/${PRODUCT_ID_2}`)
            .set(makeAuthHeader())
            .send({ quantity: 1 });

        // Assert 2
        expect(updateRes.status).toBe(200);
        expect(updateRes.body.summary).toEqual({
            subtotal: 1300,
            couponSubtotal: 1300,
            discount: 130,
            shipping: 0,
            grandTotal: 1170,
        });

        // Act 3: Remove product2 -> subtotal drops to 800 (< 1000 min), coupon auto-clears, discount 0, grandTotal 800
        const removeRes = await request(app)
            .delete(`/api/cart/${PRODUCT_ID_2}`)
            .set(makeAuthHeader());

        // Assert 3
        expect(removeRes.status).toBe(200);
        expect(cart.appliedCoupon).toBeNull();
        expect(removeRes.body.summary).toEqual({
            subtotal: 800,
            couponSubtotal: 800,
            discount: 0,
            shipping: 0,
            grandTotal: 800,
        });
    });
});
