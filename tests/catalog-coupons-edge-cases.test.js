jest.mock('../modules/sales/sale.model', () => ({
    find: () => ({ sort: () => ({ lean: async () => [] }) }),
}));

const request = require('supertest');

jest.mock('../modules/products/products.model', () => ({
    find: jest.fn(),
    countDocuments: jest.fn(),
    aggregate: jest.fn(),
    populate: jest.fn(),
}));
jest.mock('../modules/categories/category.model', () => ({
    findOne: jest.fn(),
}));
jest.mock('../modules/subcategories/subcategory.model', () => ({
    findOne: jest.fn(),
}));
jest.mock('../modules/coupons/coupon.model', () => ({
    findOne: jest.fn(),
}));
jest.mock('../modules/order/order.model', () => ({
    countDocuments: jest.fn(),
}));

const app = require('../app');
const Product = require('../modules/products/products.model');
const Category = require('../modules/categories/category.model');
const Coupon = require('../modules/coupons/coupon.model');
const {
    validateCouponForCartService,
    calculateCouponDiscount,
} = require('../modules/coupons/coupon.service');

const CATEGORY_ID = '507f1f77bcf86cd799439041';

describe('Catalog and coupon edge cases', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('should combine search, category slug, size, inStock, and isActive: true in public catalog queries', async () => {
        // Arrange
        Category.findOne.mockReturnValue({
            select: jest.fn().mockReturnValue({
                lean: jest.fn().mockResolvedValue({ _id: CATEGORY_ID }),
            }),
        });
        const rows = [{ _id: 'p1', name: 'Silk Kurti', price: 1499 }];
        Product.find.mockReturnValueOnce({
            select: jest.fn().mockReturnThis(),
            sort: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue(rows),
        }).mockReturnValueOnce({
            populate: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue(rows),
        });

        // Act
        const res = await request(app)
            .get('/api/customer/products?search=silk&category=clothing&size=M&inStock=true&sortBy=price&sortOrder=asc');

        // Assert
        expect(res.status).toBe(200);
        const matchStage = Product.find.mock.calls[0][0];
        expect(matchStage.isActive).toBe(true);
        expect(String(matchStage.categoryId)).toBe(CATEGORY_ID);
        expect(matchStage.sizes).toEqual({ $regex: '^M$', $options: 'i' });
        expect(matchStage.stock).toEqual({ $gt: 0 });
        expect(matchStage.$or).toBeDefined();
    });

    test('should always enforce isActive: true on featured and new-arrivals public endpoints', async () => {
        // Arrange
        const chain = {
            populate: jest.fn().mockReturnThis(),
            sort: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue([]),
        };
        Product.find.mockReturnValue(chain);

        // Act
        const featuredRes = await request(app).get('/api/customer/products/featured');
        const newArrivalsRes = await request(app).get('/api/customer/products/new-arrivals');

        // Assert
        expect(featuredRes.status).toBe(200);
        expect(newArrivalsRes.status).toBe(200);
        expect(Product.find).toHaveBeenNthCalledWith(1, { isActive: true, featured: true });
        expect(Product.find).toHaveBeenNthCalledWith(2, { isActive: true });
    });

    test.each([
        ['inactive coupon', { code: 'OFF10', isActive: false }, 1000, /inactive/i],
        ['upcoming coupon before startDate', { code: 'SOON', isActive: true, startDate: new Date(Date.now() + 86400000) }, 1000, /not active yet/i],
        ['expired coupon past expiryDate', { code: 'OLD', isActive: true, expiryDate: new Date(Date.now() - 86400000) }, 1000, /expired/i],
        ['exhausted global usageLimit', { code: 'CAP5', isActive: true, usageLimit: 5, usedCount: 5 }, 1000, /usage limit reached/i],
        ['subtotal below minimumCartValue', { code: 'MIN2000', isActive: true, minimumCartValue: 2000, usedCount: 0, usageLimit: null }, 1500, /minimum cart value.*2000/i],
    ])(
        'should reject %s in validateCouponForCartService',
        async (_label, couponDoc, subtotal, expectedPattern) => {
            // Arrange
            Coupon.findOne.mockResolvedValue(couponDoc);

            // Act & Assert
            await expect(
                validateCouponForCartService(couponDoc.code, subtotal, new Date())
            ).rejects.toThrow(expectedPattern);
        }
    );

    test('should cap percentage discount at maximumDiscountAmount and fixed discount at subtotal', () => {
        // Arrange & Act
        const cappedPct = calculateCouponDiscount(
            { discountType: 'percentage', discountValue: 20, maximumDiscountAmount: 300 },
            5000
        );
        const cappedFixed = calculateCouponDiscount(
            { discountType: 'fixed', discountValue: 500 },
            350
        );

        // Assert
        expect(cappedPct).toBe(300);
        expect(cappedFixed).toBe(350);
    });
});
