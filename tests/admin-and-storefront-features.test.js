jest.mock('../modules/users/user.models', () => ({
    find: jest.fn(),
    findById: jest.fn(),
    findOne: jest.fn(),
    countDocuments: jest.fn(),
}));

jest.mock('../modules/order/order.model', () => ({
    aggregate: jest.fn(),
    find: jest.fn(),
    exists: jest.fn(),
}));

jest.mock('../modules/address/address.model', () => ({
    find: jest.fn(),
}));

jest.mock('../modules/reviews/review.model', () => ({
    find: jest.fn(),
    findOne: jest.fn(),
    findByIdAndUpdate: jest.fn(),
    findByIdAndDelete: jest.fn(),
    countDocuments: jest.fn(),
    aggregate: jest.fn(),
}));

jest.mock('../modules/products/products.model', () => ({
    find: jest.fn(),
    findByIdAndUpdate: jest.fn(),
    countDocuments: jest.fn(),
}));

jest.mock('../modules/categories/category.model', () => ({
    find: jest.fn(),
}));

jest.mock('../modules/subcategories/subcategory.model', () => ({
    find: jest.fn(),
}));

jest.mock('../modules/coupons/coupon.model', () => ({
    find: jest.fn(),
}));

const User = require('../modules/users/user.models');
const Order = require('../modules/order/order.model');
const Review = require('../modules/reviews/review.model');
const Product = require('../modules/products/products.model');
const Category = require('../modules/categories/category.model');
const Subcategory = require('../modules/subcategories/subcategory.model');
const Coupon = require('../modules/coupons/coupon.model');

const { requestOtp, updateProfile } = require('../modules/auth/auth.controller');
const {
    getCustomerCategories,
    getCustomerSubcategories,
    getAvailableCoupons,
} = require('../modules/customer/customer.controller');
const { getReviewEligibilityService } = require('../modules/reviews/review.service');
const {
    getAdminCustomersService,
    getAdminReviewsService,
    updateAdminCustomerStatusService,
    updateAdminReviewStatusService,
    deleteAdminReviewService,
    getAdminLowStockInventoryService,
    updateAdminInventoryStockService,
} = require('../modules/admin/admin-dashboard.service');

const createMockRes = () => {
    const res = {};
    res.status = jest.fn().mockReturnValue(res);
    res.json = jest.fn().mockReturnValue(res);
    return res;
};

describe('Backend new features: profile, discovery, reviews, and admin management', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('updateProfile saves name and phone and returns updated user', async () => {
        const mockUser = {
            _id: 'user-1',
            name: 'Old Name',
            email: 'user@wornora.com',
            phone: '',
            isBlocked: false,
            save: jest.fn().mockResolvedValue(),
            toJSON() {
                return {
                    _id: this._id,
                    name: this.name,
                    email: this.email,
                    phone: this.phone,
                };
            },
        };
        User.findById.mockResolvedValue(mockUser);

        const req = {
            user: { userId: 'user-1' },
            body: { name: 'Priya Sharma', phone: '+91 9876543210' },
        };
        const res = createMockRes();

        await updateProfile(req, res);

        expect(mockUser.name).toBe('Priya Sharma');
        expect(mockUser.phone).toBe('+91 9876543210');
        expect(mockUser.save).toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                user: expect.objectContaining({
                    name: 'Priya Sharma',
                    phone: '+91 9876543210',
                }),
            })
        );
    });

    test('getAdminReviewsService returns global moderation summary with filtered results', async () => {
        const reviewQuery = {
            populate: jest.fn().mockReturnThis(),
            sort: jest.fn().mockReturnThis(),
            skip: jest.fn().mockReturnThis(),
            limit: jest.fn().mockReturnThis(),
            lean: jest.fn().mockResolvedValue([{ _id: 'review-1', rating: 5 }]),
        };
        Review.find.mockReturnValue(reviewQuery);
        Review.countDocuments.mockResolvedValue(1);
        Review.aggregate.mockResolvedValue([{
            totalReviews: 8,
            visibleReviews: 6,
            hiddenReviews: 2,
            averageVisibleRating: 4.666,
        }]);

        const result = await getAdminReviewsService({ page: 1, limit: 20, rating: 5 });

        expect(result.reviews).toEqual([{ _id: 'review-1', rating: 5 }]);
        expect(result.pagination.totalItems).toBe(1);
        expect(result.summary).toEqual({
            totalReviews: 8,
            visibleReviews: 6,
            hiddenReviews: 2,
            averageRating: 4.7,
        });
        expect(Review.countDocuments).toHaveBeenCalledWith({ rating: 5 });
    });

    test('blocked user cannot request OTP', async () => {
        User.findOne.mockReturnValue({
            select: jest.fn().mockResolvedValue({
                email: 'blocked@example.com',
                role: 'USER',
                isBlocked: true,
            }),
        });

        const req = { body: { email: 'blocked@example.com' } };
        const res = createMockRes();

        await requestOtp(req, res);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({
            message: 'Your account has been suspended. Please contact support.',
        });
    });

    test('customer discovery endpoints return active categories, subcategories, and coupons', async () => {
        Category.find.mockReturnValue({
            sort: jest.fn().mockReturnValue({
                select: jest.fn().mockReturnValue({
                    lean: jest.fn().mockResolvedValue([{ _id: 'c1', name: 'Clothing', slug: 'clothing' }]),
                }),
            }),
        });
        Subcategory.find.mockReturnValue({
            populate: jest.fn().mockReturnValue({
                sort: jest.fn().mockReturnValue({
                    select: jest.fn().mockReturnValue({
                        lean: jest.fn().mockResolvedValue([{ _id: 's1', name: 'Tops', slug: 'tops' }]),
                    }),
                }),
            }),
        });
        Coupon.find.mockReturnValue({
            sort: jest.fn().mockReturnValue({
                select: jest.fn().mockReturnValue({
                    lean: jest.fn().mockResolvedValue([{ code: 'WELCOME10', discountValue: 10 }]),
                }),
            }),
        });

        const catRes = createMockRes();
        await getCustomerCategories({}, catRes);
        expect(catRes.status).toHaveBeenCalledWith(200);
        expect(catRes.json).toHaveBeenCalledWith({
            categories: [{ _id: 'c1', name: 'Clothing', slug: 'clothing' }],
        });

        const subRes = createMockRes();
        await getCustomerSubcategories({ query: {} }, subRes);
        expect(subRes.status).toHaveBeenCalledWith(200);
        expect(subRes.json).toHaveBeenCalledWith({
            subcategories: [{ _id: 's1', name: 'Tops', slug: 'tops' }],
        });

        const couponRes = createMockRes();
        await getAvailableCoupons({}, couponRes);
        expect(couponRes.status).toHaveBeenCalledWith(200);
        expect(couponRes.json).toHaveBeenCalledWith({
            coupons: [{ code: 'WELCOME10', discountValue: 10 }],
        });
    });

    test('getReviewEligibilityService reports delivered purchase and existing review status', async () => {
        Order.exists.mockResolvedValue(true);
        Review.findOne.mockReturnValue({
            populate: jest.fn().mockReturnValue({
                lean: jest.fn().mockResolvedValue(null),
            }),
        });

        const result = await getReviewEligibilityService('user-1', 'prod-1');
        expect(result).toEqual({
            hasDeliveredPurchase: true,
            eligible: true,
            existingReview: null,
        });
    });

    test('admin customer management aggregates orders and protects admins/self from blocking', async () => {
        User.find.mockReturnValue({
            sort: jest.fn().mockReturnValue({
                skip: jest.fn().mockReturnValue({
                    limit: jest.fn().mockReturnValue({
                        lean: jest.fn().mockResolvedValue([{ _id: 'u1', name: 'Asha', email: 'asha@example.com' }]),
                    }),
                }),
            }),
        });
        User.countDocuments.mockResolvedValue(1);
        Order.aggregate.mockResolvedValue([{ _id: 'u1', orderCount: 3, totalSpent: 4500, lastOrderAt: new Date() }]);

        const list = await getAdminCustomersService({ page: 1, limit: 20 });
        expect(list.customers[0].orderCount).toBe(3);
        expect(list.customers[0].totalSpent).toBe(4500);

        await expect(updateAdminCustomerStatusService('admin-1', true, 'admin-1')).rejects.toThrow(
            'You cannot suspend your own account'
        );

        User.findById.mockResolvedValue({ _id: 'u2', role: 'ADMIN' });
        await expect(updateAdminCustomerStatusService('u2', true, 'admin-1')).rejects.toThrow(
            'Cannot suspend an admin account'
        );
    });

    test('admin review moderation refreshes product rating on status toggle and delete', async () => {
        const productObjectId = '507f1f77bcf86cd799439011';
        Review.findByIdAndUpdate.mockReturnValue({
            populate: jest.fn().mockReturnValue({
                populate: jest.fn().mockResolvedValue({
                    _id: 'rev-1',
                    productId: { _id: productObjectId },
                    isActive: false,
                }),
            }),
        });
        Review.aggregate.mockResolvedValue([]);
        Product.findByIdAndUpdate.mockResolvedValue({});

        await updateAdminReviewStatusService('rev-1', false);
        expect(Product.findByIdAndUpdate).toHaveBeenCalledWith(
            expect.anything(),
            { averageRating: 0, reviewCount: 0 }
        );

        Review.findByIdAndDelete.mockResolvedValue({ _id: 'rev-1', productId: productObjectId });
        Review.aggregate.mockResolvedValue([{ averageRating: 4.5, reviewCount: 2 }]);
        await deleteAdminReviewService('rev-1');
        expect(Product.findByIdAndUpdate).toHaveBeenLastCalledWith(
            expect.anything(),
            { averageRating: 4.5, reviewCount: 2 }
        );

        Review.findByIdAndUpdate.mockReturnValue({
            populate: jest.fn().mockReturnValue({
                populate: jest.fn().mockResolvedValue({
                    _id: 'rev-orphan',
                    productId: null,
                    isActive: false,
                }),
            }),
        });
        await expect(updateAdminReviewStatusService('rev-orphan', false)).resolves.toMatchObject({
            _id: 'rev-orphan',
            isActive: false,
        });
    });

    test('admin inventory management lists low stock and updates product stock', async () => {
        Product.find.mockReturnValue({
            populate: jest.fn().mockReturnValue({
                populate: jest.fn().mockReturnValue({
                    sort: jest.fn().mockReturnValue({
                        skip: jest.fn().mockReturnValue({
                            limit: jest.fn().mockReturnValue({
                                lean: jest.fn().mockResolvedValue([{ _id: 'p1', name: 'Silk Saree', stock: 2 }]),
                            }),
                        }),
                    }),
                }),
            }),
        });
        Product.countDocuments
            .mockResolvedValueOnce(1)
            .mockResolvedValueOnce(0)
            .mockResolvedValueOnce(1);

        const inventory = await getAdminLowStockInventoryService({ filter: 'low', threshold: 5 });
        expect(inventory.products).toHaveLength(1);
        expect(inventory.summary.lowStockCount).toBe(1);

        Product.findByIdAndUpdate.mockReturnValue({
            populate: jest.fn().mockReturnValue({
                populate: jest.fn().mockResolvedValue({ _id: 'p1', stock: 15 }),
            }),
        });
        const updated = await updateAdminInventoryStockService('p1', 15);
        expect(updated.stock).toBe(15);
    });
});
