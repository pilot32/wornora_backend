const mongoose = require('mongoose');
const Product = require('../products/products.model');
const Category = require('../categories/category.model');
const Subcategory = require('../subcategories/subcategory.model');
const Coupon = require('../coupons/coupon.model');
const { validateCouponForCartService } = require('../coupons/coupon.service');
const Order = require('../order/order.model');
const ORDER_STATUS = require('../../constants/order.constants');
const { PAYMENT_METHODS, PAYMENT_STATUS } = require('../../constants/payment.constants');
const { getPagination } = require('../../utils/pagination');

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Function to return the all active producst from the
 * Database.Which will serve the front-end for the homepage and products page too.
 */
const getAllProducts = async (req,res)=>{
    try{
        const { page, skip, limit } = getPagination(req);
        const {
            categoryId,
            subcategoryId,
            category,
            subcategory,
            search,
            featured,
            newArrival,
            onSale,
            inStock,
            style,
            material,
            color,
            size,
            tag,
            minPrice,
            maxPrice,
            minRating,
            sortBy = 'createdAt',
            sortOrder = 'desc'
        } = req.query;

        const filter = {
            isActive: true
        };

        if(categoryId){
            filter.categoryId=categoryId;
        } else if (category) {
            const matchedCategory = await Category.findOne({ slug: category.toLowerCase(), isActive: true }).select('_id').lean();
            if (!matchedCategory) {
                return res.status(200).json({ page, limit, total: 0, totalPages: 0, products: [] });
            }
            filter.categoryId = matchedCategory._id;
        }
        if(subcategoryId){
            filter.subcategoryId=subcategoryId;
        } else if (subcategory) {
            const matchedSubcategory = await Subcategory.findOne({ slug: subcategory.toLowerCase(), isActive: true }).select('_id').lean();
            if (!matchedSubcategory) {
                return res.status(200).json({ page, limit, total: 0, totalPages: 0, products: [] });
            }
            filter.subcategoryId = matchedSubcategory._id;
        }
        if(featured !== undefined){
            filter.featured = featured;
        }
        if(newArrival !== undefined){
            filter.newArrival = newArrival;
        }
        if(style){
            filter.style = { $regex: `^${escapeRegex(style)}$`, $options: 'i' };
        }
        if (material) {
            filter.material = { $regex: `^${escapeRegex(material)}$`, $options: 'i' };
        }
        if(color){
            filter['colors.name'] = { $regex: `^${escapeRegex(color)}$`, $options: 'i' };
        }
        if(size){
            filter.sizes = { $regex: `^${escapeRegex(size)}$`, $options: 'i' };
        }
        if(tag){
            filter.tags = { $regex: `^${escapeRegex(tag)}$`, $options: 'i' };
        }
        if(inStock === true){
            filter.stock = { $gt: 0 };
            if (size) {
                filter.$and = [
                    ...(filter.$and || []),
                    { $or: [
                        { sizeStock: { $exists: false }, 'variants.0': { $exists: false } },
                        { sizeStock: { $elemMatch: { size: filter.sizes, quantity: { $gt: 0 } } } },
                        { variants: { $elemMatch: { size: filter.sizes, stock: { $gt: 0 } } } },
                    ] },
                ];
            }
        }
        if(minRating !== undefined){
            filter.averageRating = { $gte: Number(minRating) };
        }
        if(search){
            const escapedSearch = escapeRegex(search);
            filter.$or = [
                { name: { $regex: escapedSearch, $options: 'i' } },
                { description: { $regex: escapedSearch, $options: 'i' } },
                { slug: { $regex: escapedSearch, $options: 'i' } },
                { style: { $regex: escapedSearch, $options: 'i' } },
                { material: { $regex: escapedSearch, $options: 'i' } },
                { tags: { $regex: escapedSearch, $options: 'i' } },
                { 'colors.name': { $regex: escapedSearch, $options: 'i' } }
            ];
        }
        const exprConditions = [];
        if(minPrice !== undefined || maxPrice !== undefined){
            const effectivePriceExpr = {
                $cond: [
                    { $and: [{ $ne: ['$discountedPrice', null] }, { $gt: ['$discountedPrice', 0] }] },
                    '$discountedPrice',
                    '$price'
                ]
            };
            if(minPrice !== undefined) exprConditions.push({ $gte: [effectivePriceExpr, Number(minPrice)] });
            if(maxPrice !== undefined) exprConditions.push({ $lte: [effectivePriceExpr, Number(maxPrice)] });
        }
        if(onSale === true){
            exprConditions.push({
                $and: [
                    { $ne: ['$discountedPrice', null] },
                    { $gt: ['$discountedPrice', 0] },
                    { $lt: ['$discountedPrice', '$price'] }
                ]
            });
        }
        if(exprConditions.length === 1){
            filter.$expr = exprConditions[0];
        } else if (exprConditions.length > 1){
            filter.$expr = { $and: exprConditions };
        }

        let products;
        let total;

        if (sortBy === 'price' || sortBy === 'discount') {
            const matchFilter = { ...filter };
            if (typeof matchFilter.categoryId === 'string' && mongoose.Types.ObjectId.isValid(matchFilter.categoryId)) {
                matchFilter.categoryId = new mongoose.Types.ObjectId(matchFilter.categoryId);
            }
            if (typeof matchFilter.subcategoryId === 'string' && mongoose.Types.ObjectId.isValid(matchFilter.subcategoryId)) {
                matchFilter.subcategoryId = new mongoose.Types.ObjectId(matchFilter.subcategoryId);
            }
            const sortDir = sortOrder === 'asc' ? 1 : -1;
            const effectivePriceField = {
                $cond: [
                    { $and: [{ $ne: ['$discountedPrice', null] }, { $gt: ['$discountedPrice', 0] }] },
                    '$discountedPrice',
                    '$price'
                ]
            };
            const discountRatioField = {
                $cond: [
                    {
                        $and: [
                            { $gt: ['$price', 0] },
                            { $ne: ['$discountedPrice', null] },
                            { $gt: ['$discountedPrice', 0] },
                            { $lt: ['$discountedPrice', '$price'] }
                        ]
                    },
                    { $divide: [{ $subtract: ['$price', '$discountedPrice'] }, '$price'] },
                    0
                ]
            };
            const sortSpec = sortBy === 'discount'
                ? { discountRatio: sortDir, createdAt: -1 }
                : { effectivePrice: sortDir, createdAt: -1 };

            const [aggregated, countResult] = await Promise.all([
                Product.aggregate([
                    { $match: matchFilter },
                    { $addFields: { effectivePrice: effectivePriceField, discountRatio: discountRatioField } },
                    { $sort: sortSpec },
                    { $skip: skip },
                    { $limit: limit },
                    { $project: { effectivePrice: 0, discountRatio: 0 } }
                ]),
                Product.countDocuments(filter)
            ]);

            products = await Product.populate(aggregated, [
                { path: 'categoryId', select: 'name slug' },
                { path: 'subcategoryId', select: 'name slug' }
            ]);
            total = countResult;
        } else {
            const sort = {};
            if (sortBy === 'featured') {
                sort.featured = -1;
                sort.createdAt = -1;
            } else if (sortBy === 'newest') {
                sort.newArrival = -1;
                sort.createdAt = -1;
            } else {
                sort[sortBy] = sortOrder === 'asc' ? 1 : -1;
            }

            [products, total] = await Promise.all([
                Product.find(filter)
                    .skip(skip)
                    .limit(limit)
                    .populate('categoryId','name slug')
                    .populate('subcategoryId','name slug')
                    .sort(sort),
                Product.countDocuments(filter)
            ]);
        }

        res.status(200).json({
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
            products
        });
    }
    catch(err){
        res.status(500).json({message: err.message});
    }
}
/**
 * Function to get the all featured products for home page and product pages too
 * since we have less products that why 
 */

const getFeaturedProducts = async (req,res) =>{
    try{
        const products = await Product.find({
        isActive: true,
        featured: true
    })
        .populate('categoryId', 'name slug')
        .populate('subcategoryId', 'name slug');
    res.status(200).json({products});
    }
    catch(err){
    
    res.status(500).json({message:err.message});
    }
}
/**
 * Funciton to get the new Arrivals using the logic of createdAt=-1 so that it returns the latest
 * products uploaded to the database;
 */

const getNewArrivals = async(req,res)=>{
    try{
        const products = await Product.find({isActive: true})
        .populate('categoryId', 'name slug')
        .populate('subcategoryId', 'name slug')
        .sort({newArrival:-1, createdAt:-1})
        .limit(12);
        res.status(200).json({products});
    }
    catch(err){
        res.status(500).json({message:err.message});
    }
}

/**
 * Function to get the specific products according to the id or slug
 * for the product page in the customer side;
 */

const getProductById = async(req,res)=>{
    try{
        const rawId = String(req.params.id || '').trim();
        const query = mongoose.isValidObjectId(rawId)
            ? { _id: rawId, isActive: true }
            : { slug: rawId.toLowerCase(), isActive: true };
        const product = await Product.findOne(query)
            .populate('categoryId', 'name slug')
            .populate('subcategoryId', 'name slug');

    if(!product){
        return res.status(404).json({'message':'no product found'});
    }
    return res.status(200).json({product});
    }
    catch(err){
        res.status(500).json({
            message: err.message
        });
    }
}
const getCustomerCategories = async (req, res) => {
    try {
        const categories = await Category.find({ isActive: true })
            .sort({ createdAt: 1, name: 1 })
            .select('name slug image')
            .lean();
        return res.status(200).json({ categories });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

const getCustomerSubcategories = async (req, res) => {
    try {
        const { categoryId, category } = req.query;
        const filter = { isActive: true };

        if (categoryId) {
            filter.categoryId = categoryId;
        } else if (category) {
            const matchedCategory = await Category.findOne({
                slug: String(category).trim().toLowerCase(),
                isActive: true,
            }).select('_id').lean();
            if (!matchedCategory) {
                return res.status(200).json({ subcategories: [] });
            }
            filter.categoryId = matchedCategory._id;
        }

        const subcategories = await Subcategory.find(filter)
            .populate('categoryId', 'name slug')
            .sort({ name: 1 })
            .select('name slug image categoryId')
            .lean();
        return res.status(200).json({ subcategories });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

const getAvailableCoupons = async (req, res) => {
    try {
        const now = new Date();
        const coupons = await Coupon.find({
            isActive: true,
            $and: [
                { $or: [{ startDate: null }, { startDate: { $lte: now } }] },
                { $or: [{ expiryDate: null }, { expiryDate: { $gte: now } }] },
                {
                    $or: [
                        { usageLimit: null },
                        { usageLimit: { $exists: false } },
                        { $expr: { $lt: ['$usedCount', '$usageLimit'] } },
                    ],
                },
            ],
        })
            .sort({ createdAt: -1 })
            .select('code description discountType discountValue minimumCartValue maximumDiscountAmount expiryDate perUserLimit')
            .lean();

        if (!req.user?.userId || coupons.length === 0) {
            return res.status(200).json({ coupons });
        }

        const codes = coupons.map((c) => c.code);
        const userUsage = await Order.aggregate([
            {
                $match: {
                    userId: new mongoose.Types.ObjectId(req.user.userId),
                    'appliedCoupon.code': { $in: codes },
                    orderStatus: { $nin: [ORDER_STATUS.CANCELLED, ORDER_STATUS.RETURNED] },
                    $nor: [{
                        'payment.method': PAYMENT_METHODS.RAZORPAY,
                        orderStatus: ORDER_STATUS.PENDING,
                        'payment.status': PAYMENT_STATUS.PENDING,
                    }],
                },
            },
            { $group: { _id: '$appliedCoupon.code', count: { $sum: 1 } } },
        ]);

        const usageByCode = userUsage.reduce((acc, row) => {
            acc[row._id] = row.count;
            return acc;
        }, {});

        const eligibleCoupons = coupons.filter((coupon) => {
            if (!coupon.perUserLimit) return true;
            return (usageByCode[coupon.code] || 0) < coupon.perUserLimit;
        });

        return res.status(200).json({ coupons: eligibleCoupons });
    } catch (err) {
        return res.status(500).json({ message: err.message });
    }
};

const validateCustomerCoupon = async (req, res) => {
    try {
        const { code, subtotal } = req.body;
        const result = await validateCouponForCartService(
            code,
            Number(subtotal),
            new Date(),
            req.user?.userId || null
        );
        const c = result.coupon;

        return res.status(200).json({
            valid: true,
            code: result.code,
            discount: result.discount,
            message: result.message,
            coupon: {
                code: c.code,
                description: c.description || '',
                discountType: c.discountType,
                discountValue: c.discountValue,
                minimumCartValue: c.minimumCartValue || 0,
                maximumDiscountAmount: c.maximumDiscountAmount ?? null,
                expiryDate: c.expiryDate || null,
            },
        });
    } catch (err) {
        return res.status(err.statusCode || 500).json({ message: err.message });
    }
};

module.exports = {
    getAllProducts,
    getFeaturedProducts,
    getNewArrivals,
    getProductById,
    getCustomerCategories,
    getCustomerSubcategories,
    getAvailableCoupons,
    validateCustomerCoupon
};
