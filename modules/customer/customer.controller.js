const mongoose = require('mongoose');
const Product = require('../products/products.model');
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
            search,
            featured,
            inStock,
            style,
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
        }
        if(subcategoryId){
            filter.subcategoryId=subcategoryId;
        }
        if(featured !== undefined){
            filter.featured = featured;
        }
        if(style){
            filter.style = { $regex: `^${escapeRegex(style)}$`, $options: 'i' };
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
        if(minPrice !== undefined || maxPrice !== undefined){
            const effectivePriceExpr = {
                $cond: [
                    { $and: [{ $ne: ['$discountedPrice', null] }, { $gt: ['$discountedPrice', 0] }] },
                    '$discountedPrice',
                    '$price'
                ]
            };
            const priceConditions = [];
            if(minPrice !== undefined) priceConditions.push({ $gte: [effectivePriceExpr, Number(minPrice)] });
            if(maxPrice !== undefined) priceConditions.push({ $lte: [effectivePriceExpr, Number(maxPrice)] });
            filter.$expr = priceConditions.length === 1 ? priceConditions[0] : { $and: priceConditions };
        }

        let products;
        let total;

        if (sortBy === 'price') {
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

            const [aggregated, countResult] = await Promise.all([
                Product.aggregate([
                    { $match: matchFilter },
                    { $addFields: { effectivePrice: effectivePriceField } },
                    { $sort: { effectivePrice: sortDir, createdAt: -1 } },
                    { $skip: skip },
                    { $limit: limit },
                    { $project: { effectivePrice: 0 } }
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
            sort[sortBy] = sortOrder === 'asc' ? 1 : -1;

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
    });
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
        .sort({createdAt:-1})
        .limit(12);
        res.status(200).json({products});
    }
    catch(err){
        res.status(500).json({message:err.message});
    }
}

/**
 * Function to get the specific products according to the id 
 * for the product page in the customer side;
 */

const getProductById = async(req,res)=>{
    try{
        const product = await Product.findOne({
        _id: req.params.id,
        isActive:true
    })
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
module.exports = {
    getAllProducts,
    getFeaturedProducts,
    getNewArrivals,
    getProductById
};
