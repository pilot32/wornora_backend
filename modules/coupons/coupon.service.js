const Coupon = require('./coupon.model');
const Order = require('../order/order.model');
const ORDER_STATUS = require('../../constants/order.constants');
const { PAYMENT_METHODS, PAYMENT_STATUS } = require('../../constants/payment.constants');
const ApiError = require('../../utils/apiError');

const normalizeCouponCode = (code) => code.trim().toUpperCase();

const calculateCouponDiscount = (coupon, subtotal) => {
    let discount;

    if (coupon.discountType === 'percentage') {
        discount = Math.round((subtotal * coupon.discountValue) / 100);
    } else {
        discount = Math.min(coupon.discountValue, subtotal);
    }

    if (coupon.maximumDiscountAmount !== null && coupon.maximumDiscountAmount !== undefined) {
        discount = Math.min(discount, coupon.maximumDiscountAmount);
    }

    return Math.min(discount, subtotal);
};

const validateCouponRules = (coupon) => {
    if (coupon.discountType === 'percentage' && coupon.discountValue > 100) {
        throw new ApiError(400, 'Percentage discount cannot exceed 100');
    }

    if (
        coupon.startDate &&
        coupon.expiryDate &&
        new Date(coupon.startDate).getTime() > new Date(coupon.expiryDate).getTime()
    ) {
        throw new ApiError(400, 'Expiry date must be after start date');
    }

    if (
        coupon.usageLimit !== null &&
        coupon.usageLimit !== undefined &&
        coupon.usedCount > coupon.usageLimit
    ) {
        throw new ApiError(400, 'Usage limit cannot be less than the current used count');
    }
};

const ensureValidCouponDates = (coupon, now = new Date()) => {
    if (coupon.startDate && coupon.startDate > now) {
        throw new ApiError(400, 'Coupon is not active yet');
    }

    if (coupon.expiryDate && coupon.expiryDate < now) {
        throw new ApiError(400, 'Coupon has expired');
    }
};

const createCouponService = async (data) => {
    const couponData = {
        ...data,
        code: normalizeCouponCode(data.code)
    };
    validateCouponRules(couponData);

    const existingCoupon = await Coupon.findOne({ code: couponData.code });
    if (existingCoupon) {
        throw new ApiError(400, 'Coupon code already exists');
    }

    const coupon = await Coupon.create(couponData);
    return coupon;
};

const escapeRegex = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const getAllCouponsService = async (query = {}) => {
    const { status = 'all', search = '', page, limit } = query;
    const now = new Date();
    const filter = {};
    const andConditions = [];

    if (search) {
        const escaped = escapeRegex(search.trim());
        andConditions.push({
            $or: [
                { code: { $regex: escaped, $options: 'i' } },
                { description: { $regex: escaped, $options: 'i' } },
            ],
        });
    }

    if (status === 'active') {
        andConditions.push(
            { isActive: true },
            { $or: [{ startDate: null }, { startDate: { $lte: now } }] },
            { $or: [{ expiryDate: null }, { expiryDate: { $gte: now } }] }
        );
    } else if (status === 'inactive') {
        andConditions.push({ isActive: false });
    } else if (status === 'expired') {
        andConditions.push({ expiryDate: { $lt: now } });
    } else if (status === 'upcoming' || status === 'scheduled') {
        andConditions.push({ startDate: { $gt: now } });
    }

    if (andConditions.length === 1) {
        Object.assign(filter, andConditions[0]);
    } else if (andConditions.length > 1) {
        filter.$and = andConditions;
    }

    if (page !== undefined || limit !== undefined) {
        const pageNum = Math.max(1, parseInt(page || 1, 10));
        const limitNum = Math.max(1, parseInt(limit || 20, 10));
        const skip = (pageNum - 1) * limitNum;
        const [coupons, total] = await Promise.all([
            Coupon.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limitNum),
            Coupon.countDocuments(filter),
        ]);
        const totalPages = Math.ceil(total / limitNum) || 1;
        return {
            coupons,
            pagination: {
                currentPage: pageNum,
                limit: limitNum,
                totalItems: total,
                totalPages,
                hasNextPage: pageNum < totalPages,
                hasPrevPage: pageNum > 1,
            },
        };
    }

    const coupons = await Coupon.find(filter).sort({ createdAt: -1 });
    return coupons;
};

const getCouponByIdService = async (id) => {
    const coupon = await Coupon.findById(id);
    if (!coupon) {
        throw new ApiError(404, 'Coupon not found');
    }
    return coupon;
};

const updateCouponByIdService = async (id, data) => {
    const updateData = { ...data };
    const currentCoupon = await Coupon.findById(id);

    if (!currentCoupon) {
        throw new ApiError(404, 'Coupon not found');
    }

    if (updateData.code) {
        updateData.code = normalizeCouponCode(updateData.code);
        const existingCoupon = await Coupon.findOne({
            _id: { $ne: id },
            code: updateData.code
        });

        if (existingCoupon) {
            throw new ApiError(400, 'Coupon code already exists');
        }
    }

    validateCouponRules({
        ...currentCoupon.toObject(),
        ...updateData
    });

    const coupon = await Coupon.findByIdAndUpdate(
        id, 
        updateData, 
        { new: true, runValidators: true }
    );
    if (!coupon) {
        throw new ApiError(404, 'Coupon not found');
    }
    return coupon;
};

const updateCouponStatusByIdService = async (id, isActive) => {
    if (typeof isActive !== 'boolean') {
        throw new ApiError(400, 'isActive must be boolean');
    }
    const coupon = await Coupon.findByIdAndUpdate(
        id, 
        { isActive }, 
        { new: true }
    );
    if (!coupon) {
        throw new ApiError(404, 'Coupon not found');
    }
    return coupon;
};

const deleteCouponByIdService = async (id) => {
    const coupon = await Coupon.findByIdAndDelete(id);
    if (!coupon) {
        throw new ApiError(404, 'Coupon not found');
    }
    return coupon;
};

const validateCouponForCartService = async (code, subtotal, now = new Date(), userId = null) => {
    const coupon = await Coupon.findOne({ code: normalizeCouponCode(code) });

    if (!coupon) {
        throw new ApiError(404, 'Invalid coupon code');
    }

    if (!coupon.isActive) {
        throw new ApiError(400, 'Coupon is inactive');
    }

    ensureValidCouponDates(coupon, now);

    if (coupon.usageLimit !== null && coupon.usageLimit !== undefined && coupon.usedCount >= coupon.usageLimit) {
        throw new ApiError(400, 'Coupon usage limit reached');
    }

    if (userId && coupon.perUserLimit) {
        const userUsageCount = await Order.countDocuments({
            userId,
            'appliedCoupon.code': coupon.code,
            orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.RETURNED] },
            $nor: [{
                'payment.method': PAYMENT_METHODS.RAZORPAY,
                orderStatus: ORDER_STATUS.PENDING,
                'payment.status': PAYMENT_STATUS.PENDING
            }]
        });

        if (userUsageCount >= coupon.perUserLimit) {
            throw new ApiError(400, 'You have reached the usage limit for this coupon');
        }
    }

    if (subtotal < (coupon.minimumCartValue || 0)) {
        throw new ApiError(400, `Minimum cart value for this coupon is ${coupon.minimumCartValue}`);
    }

    const discount = calculateCouponDiscount(coupon, subtotal);

    return {
        coupon,
        code: coupon.code,
        discount,
        message: `Coupon ${coupon.code} applied successfully`
    };
};

const assertCouponValidForOrderCompletion = async (code, userId, excludeOrderId = null, session = null, subtotal = null) => {
    if (!code) return null;

    let couponQuery = Coupon.findOne({ code: normalizeCouponCode(code) });
    if (session && typeof couponQuery?.session === 'function') {
        couponQuery = couponQuery.session(session);
    }
    const coupon = await couponQuery;

    if (!coupon || !coupon.isActive) {
        throw new ApiError(400, 'Coupon is no longer valid');
    }

    ensureValidCouponDates(coupon, new Date());

    if (subtotal !== null && subtotal !== undefined && subtotal < (coupon.minimumCartValue || 0)) {
        throw new ApiError(400, `Minimum cart value for this coupon is ${coupon.minimumCartValue}`);
    }

    if (userId && coupon.perUserLimit) {
        const usageFilter = {
            userId,
            'appliedCoupon.code': coupon.code,
            orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.RETURNED] },
            $nor: [{
                'payment.method': PAYMENT_METHODS.RAZORPAY,
                orderStatus: ORDER_STATUS.PENDING,
                'payment.status': PAYMENT_STATUS.PENDING
            }]
        };
        if (excludeOrderId) {
            usageFilter._id = { $ne: excludeOrderId };
        }
        let countQuery = Order.countDocuments(usageFilter);
        if (session && typeof countQuery?.session === 'function') {
            countQuery = countQuery.session(session);
        }
        const userUsageCount = await countQuery;

        if (userUsageCount >= coupon.perUserLimit) {
            throw new ApiError(400, 'You have reached the usage limit for this coupon');
        }
    }

    return coupon;
};

const incrementCouponUsage = async (code, session = null) => {
    if (!code) return null;

    const updatedCoupon = await Coupon.findOneAndUpdate(
        {
            code: normalizeCouponCode(code),
            isActive: true,
            $or: [
                { usageLimit: null },
                { usageLimit: { $exists: false } },
                { $expr: { $lt: ['$usedCount', '$usageLimit'] } }
            ]
        },
        { $inc: { usedCount: 1 } },
        { new: true, session }
    );

    if (!updatedCoupon) {
        throw new ApiError(400, 'Coupon is no longer valid or usage limit reached');
    }

    return updatedCoupon;
};

const decrementCouponUsage = async (code, session = null) => {
    if (!code) return null;

    return Coupon.findOneAndUpdate(
        {
            code: normalizeCouponCode(code),
            usedCount: { $gt: 0 }
        },
        { $inc: { usedCount: -1 } },
        { new: true, session }
    );
};

module.exports = {
    createCouponService,
    getAllCouponsService,
    getCouponByIdService,
    updateCouponByIdService,
    updateCouponStatusByIdService,
    deleteCouponByIdService,
    validateCouponForCartService,
    calculateCouponDiscount,
    incrementCouponUsage,
    decrementCouponUsage,
    assertCouponValidForOrderCompletion
};
