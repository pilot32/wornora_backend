const mongoose = require('mongoose');
const Product = require('../products/products.model');
const Category = require('../categories/category.model');
const Subcategory = require('../subcategories/subcategory.model');
const Coupon = require('../coupons/coupon.model');
const { validateCouponForCartService } = require('../coupons/coupon.service');
const Order = require('../order/order.model');
const ORDER_STATUS = require('../../constants/order.constants');
const { PAYMENT_METHODS, PAYMENT_STATUS } = require('../../constants/payment.constants');
const { activeSales, storefrontPricing, withStorefrontPricing } = require('../sales/sale-pricing');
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
            campaignOnly,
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
        const sales = await activeSales();
        const populate = [
            { path: 'categoryId', select: 'name slug' },
            { path: 'subcategoryId', select: 'name slug' },
        ];
        const direction = sortOrder === 'asc' ? 1 : -1;
        const sort = sortBy === 'featured' ? { featured: -1, createdAt: -1 }
            : sortBy === 'newest' ? { newArrival: -1, createdAt: -1 }
                : { [sortBy]: direction };
        let products;
        let total;
        const priceSort = sortBy === 'price' || sortBy === 'discount';
        if (priceSort || onSale || campaignOnly || minPrice !== undefined || maxPrice !== undefined) {
            const candidates = await Product.find(filter)
                .select('categoryId isActive price discountedPrice variants.size variants.color variants.price variants.stock')
                .sort(priceSort ? { createdAt: -1, _id: 1 } : { ...sort, _id: 1 }).lean();
            const priced = candidates.map((product) => {
                const pricing = storefrontPricing(product, sales);
                const discount = pricing.originalPrice > 0 ? (pricing.originalPrice - pricing.price) / pricing.originalPrice : 0;
                return { id: product._id, price: pricing.price, onCampaign: pricing.onCampaign, discount };
            }).filter((row) =>
                (!onSale || row.discount > 0 || row.onCampaign)
                && (!campaignOnly || row.onCampaign)
                && (minPrice === undefined || row.price >= Number(minPrice))
                && (maxPrice === undefined || row.price <= Number(maxPrice)));
            if (priceSort) {
                const field = sortBy === 'price' ? 'price' : 'discount';
                priced.sort((a, b) => direction * (a[field] - b[field]));
            }
            total = priced.length;
            const pageIds = priced.slice(skip, skip + limit).map((row) => row.id);
            const docs = await Product.find({ ...filter, _id: { $in: pageIds } }).populate(populate).lean();
            const byId = new Map(docs.map((doc) => [String(doc._id), doc]));
            products = pageIds.map((id) => byId.get(String(id))).filter(Boolean);
        } else {
            [products, total] = await Promise.all([
                Product.find(filter).skip(skip).limit(limit).populate(populate).sort({ ...sort, _id: 1 }).lean(),
                Product.countDocuments(filter),
            ]);
        }

        res.status(200).json({
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
            products: products.map((product) => withStorefrontPricing(product, sales))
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

const addStorefrontPrices = async (products) => {
    const sales = await activeSales();
    return products.map((product) => withStorefrontPricing(product, sales));
};

const getFeaturedProducts = async (req,res) =>{
    try{
        const products = await Product.find({
        isActive: true,
        featured: true
    })
        .populate('categoryId', 'name slug')
        .populate('subcategoryId', 'name slug').lean();
    res.status(200).json({ products: await addStorefrontPrices(products) });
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
        .limit(12).lean();
        res.status(200).json({ products: await addStorefrontPrices(products) });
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
    return res.status(200).json({ product: withStorefrontPricing(product, await activeSales()) });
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

const getSaleNavigation = async (req, res, next) => {
    try {
        const sales = await activeSales();
        res.set('Cache-Control', 'no-store').json({
            active: sales.length > 0,
            name: sales.length === 1 ? sales[0].name : null,
        });
    } catch (error) {
        next(error);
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
    getSaleNavigation,
    validateCustomerCoupon
};
