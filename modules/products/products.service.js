const Product = require('./products.model');
const Category = require('../categories/category.model');
const Subcategory = require('../subcategories/subcategory.model');
const slugify = require('slugify');
const ApiError = require('../../utils/apiError');
const { prepareVariants } = require('./product-variants');
const { prepareSizeStock } = require('./size-stock');

const requirePublishableProduct = ({ isActive, images, colors }) => {
    if (isActive === false) return;
    if (!images?.[0]?.trim()) throw new ApiError(400, 'Add a primary image before publishing this product');
    if (!colors?.length || colors.some((color) => !color?.name?.trim())) {
        throw new ApiError(400, 'Add at least one named color before publishing this product');
    }
};

const parseBooleanFilter = (value) => value === true || value === 'true';
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function preparePublication(data, current = {}) {
    if (data.publishAt) {
        if (new Date(data.publishAt) <= new Date()) throw new ApiError(400, 'Choose a publish time in the future');
        data.isActive = false;
    }
    if (data.isActive === true) data.publishAt = null;
    const scheduled = data.publishAt === undefined ? current.publishAt : data.publishAt;
    requirePublishableProduct({
        isActive: scheduled ? true : data.isActive ?? current.isActive,
        images: data.images ?? current.images,
        colors: data.colors ?? current.colors,
    });
}

const createProductService = async (data) => {
    data.isActive ??= false;
    if (!prepareVariants(data)) prepareSizeStock(data);
    const {
        name,
        categoryId,
        subcategoryId,
        description,
        price,
        discountedPrice,
        stock,
        images,
        style,
        material,
        colors,
        sizes,
        tags,
        careInstructions,
        shippingDimensions,
        featured,
        newArrival,
    } = data;

    // Validate category exists
    const category = await Category.findById(categoryId);
    if (!category) {
        throw new ApiError(404, 'Please enter a valid category ID');
    }

    // Validate subcategory exists
    const subcategory = await Subcategory.findById(subcategoryId);
    if (!subcategory) {
        throw new ApiError(404, 'Please enter a valid subcategory ID');
    }

    // Checking the relationship if it's valid or not
    if (subcategory.categoryId.toString() !== categoryId) {
        throw new ApiError(400, 'No active relationship found between category and subcategory');
    }

    // Generate slug from name and check for duplicates
    const generatedSlug = data.slug || slugify(name, {
        lower: true,
        strict: true
    });

    const existingProduct = await Product.findOne({ slug: generatedSlug });
    if (existingProduct) {
        throw new ApiError(400, 'Product already exists');
    }

    if (discountedPrice !== undefined && discountedPrice !== null && discountedPrice > price) {
        throw new ApiError(400, 'Discounted price cannot exceed actual price');
    }

    preparePublication(data);

    // Create product
    const product = await Product.create({
        name,
        slug: generatedSlug,
        description,
        categoryId,
        subcategoryId,
        price,
        discountedPrice: discountedPrice ?? null,
        stock: stock ?? 0,
        sizeStock: data.sizeStock,
        variants: data.variants,
        sku: data.sku,
        barcode: data.barcode,
        metaTitle: data.metaTitle,
        metaDescription: data.metaDescription,
        imageAlt: data.imageAlt,
        hsnCode: data.hsnCode,
        gstRate: data.gstRate,
        publishAt: data.publishAt,
        images: images || [],
        style: style || '',
        material: material || '',
        colors: colors || [],
        sizes: sizes || [],
        tags: tags || [],
        careInstructions: careInstructions || '',
        shippingDimensions,
        isActive: data.isActive,
        featured: featured !== undefined ? featured : false,
        newArrival: newArrival !== undefined ? newArrival : false
    });

    await product.populate([
        { path: 'categoryId', select: 'name slug' },
        { path: 'subcategoryId', select: 'name slug' }
    ]);

    return product;
};

const getAllProductsService = async (query) => {
    const {
        categoryId,
        subcategoryId,
        featured,
        newArrival,
        isActive,
        page = 1,
        limit = 10,
        search,
        style,
        color,
        size,
        tag,
        minPrice,
        maxPrice,
        sortBy = 'createdAt',
        sortOrder = 'desc'
    } = query;

    const filter = {};
    if (categoryId) filter.categoryId = categoryId;
    if (subcategoryId) filter.subcategoryId = subcategoryId;
    if (featured !== undefined) filter.featured = parseBooleanFilter(featured);
    if (newArrival !== undefined) filter.newArrival = parseBooleanFilter(newArrival);
    if (isActive !== undefined) filter.isActive = parseBooleanFilter(isActive);
    if (style) filter.style = { $regex: `^${escapeRegex(style)}$`, $options: 'i' };
    if (color) filter['colors.name'] = { $regex: `^${escapeRegex(color)}$`, $options: 'i' };
    if (size) filter.sizes = { $regex: `^${escapeRegex(size)}$`, $options: 'i' };
    if (tag) filter.tags = { $regex: `^${escapeRegex(tag)}$`, $options: 'i' };

    if (search) {
        const escapedSearch = escapeRegex(search);
        filter.$or = [
            { name: { $regex: escapedSearch, $options: 'i' } },
            { description: { $regex: escapedSearch, $options: 'i' } },
            { style: { $regex: escapedSearch, $options: 'i' } },
            { material: { $regex: escapedSearch, $options: 'i' } },
            { tags: { $regex: escapedSearch, $options: 'i' } },
            { 'colors.name': { $regex: escapedSearch, $options: 'i' } }
        ];
    }
    if (minPrice !== undefined || maxPrice !== undefined) {
        const effectivePriceExpr = {
            $cond: [
                { $and: [{ $ne: ['$discountedPrice', null] }, { $gt: ['$discountedPrice', 0] }] },
                '$discountedPrice',
                '$price'
            ]
        };
        const priceConditions = [];
        if (minPrice !== undefined) priceConditions.push({ $gte: [effectivePriceExpr, parseFloat(minPrice)] });
        if (maxPrice !== undefined) priceConditions.push({ $lte: [effectivePriceExpr, parseFloat(maxPrice)] });
        filter.$expr = priceConditions.length === 1 ? priceConditions[0] : { $and: priceConditions };
    }

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.max(1, parseInt(limit));
    const skip = (pageNum - 1) * limitNum;

    const sort = {};
    sort[sortBy] = sortOrder === 'desc' ? -1 : 1;
    sort._id = sort[sortBy];

    const [products, total] = await Promise.all([
        Product.find(filter)
            .populate('categoryId', 'name slug')
            .populate('subcategoryId', 'name slug')
            .sort(sort)
            .skip(skip)
            .limit(limitNum),
        Product.countDocuments(filter)
    ]);

    return {
        products,
        pagination: {
            currentPage: pageNum,
            limit: limitNum,
            totalItems: total,
            totalPages: Math.ceil(total / limitNum),
            hasNextPage: pageNum < Math.ceil(total / limitNum),
            hasPrevPage: pageNum > 1
        }
    };
};

const getProductByIdService = async (id) => {
    const product = await Product.findById(id)
        .populate('categoryId', 'name')
        .populate('subcategoryId', 'name');

    if (!product) {
        throw new ApiError(404, 'No Product found');
    }

    return product;
};

const updateProductByIdService = async (id, data) => {
    const updateData = { ...data };
    const inventoryVersion = updateData.inventoryVersion;
    delete updateData.inventoryVersion;

    // Get the current product from the db to compare with updated values
    const currentProduct = await Product.findById(id);
    if (!currentProduct) {
        throw new ApiError(404, 'Product not found');
    }
    if (!prepareVariants(updateData, currentProduct)) prepareSizeStock(updateData, currentProduct);

    // Check if duplicate slug exists
    if (updateData.slug) {
        const existingProduct = await Product.findOne({
            _id: { $ne: id },
            slug: updateData.slug
        });
        if (existingProduct) {
            throw new ApiError(400, 'Product with same name already exists');
        }
    }

    // Resolve category and subcategory IDs
    const categoryId = updateData.categoryId || currentProduct.categoryId;
    const subcategoryId = updateData.subcategoryId || currentProduct.subcategoryId;

    // Validate category and subcategory exist
    const category = await Category.findById(categoryId);
    if (!category) {
        throw new ApiError(404, 'Category not found');
    }
    const subcategory = await Subcategory.findById(subcategoryId);
    if (!subcategory) {
        throw new ApiError(404, 'Subcategory not found');
    }

    // Validate relationship
    if (subcategory.categoryId.toString() !== categoryId.toString()) {
        throw new ApiError(400, 'Subcategory does not belong to selected category');
    }

    // Determine the final price of the product
    const finalPrice = updateData.price ?? currentProduct.price;
    const finalDiscountedPrice = updateData.discountedPrice !== undefined
        ? updateData.discountedPrice
        : currentProduct.discountedPrice;

    if (finalPrice < 0) {
        throw new ApiError(400, 'Price cannot be negative');
    }
    if (finalDiscountedPrice && finalDiscountedPrice > finalPrice) {
        throw new ApiError(400, 'Discounted price cannot exceed actual price');
    }

    preparePublication(updateData, currentProduct);

    // Update product
    const options = { new: true, runValidators: true };
    const update = updateData.variants
        ? Product.findOneAndUpdate(
            { _id: id, updatedAt: inventoryVersion ?? currentProduct.updatedAt }, updateData, options
        )
        : Product.findByIdAndUpdate(id, updateData, options);
    const product = await update
        .populate('categoryId', 'name slug')
        .populate('subcategoryId', 'name slug');

    if (!product) throw new ApiError(409, 'This product changed while you were editing. Reopen it and check the latest stock.');
    return product;
};

const updateProductStatusByIdService = async (id, isActive) => {
    if (isActive) {
        const currentProduct = await Product.findById(id);
        if (!currentProduct) throw new ApiError(404, 'Product not found');
        requirePublishableProduct({ isActive, images: currentProduct.images, colors: currentProduct.colors });
    }
    const product = await Product.findByIdAndUpdate(
        id,
        { isActive, publishAt: null },
        { new: true }
    )
        .populate('categoryId', 'name')
        .populate('subcategoryId', 'name');

    if (!product) {
        throw new ApiError(404, 'Product not found');
    }

    return product;
};

const updateProductFeaturedStatusByIdService = async (id, featured) => {
    const product = await Product.findByIdAndUpdate(
        id,
        { featured },
        { new: true }
    )
        .populate('categoryId', 'name')
        .populate('subcategoryId', 'name');

    if (!product) {
        throw new ApiError(404, 'Product not found');
    }

    return product;
};

const deleteProductByIdService = async (id) => {
    const product = await Product.findByIdAndUpdate(
        id,
        { isActive: false, publishAt: null },
        { new: true }
    );

    if (!product) {
        throw new ApiError(404, 'Product not found');
    }

    return {
        id: product._id,
        name: product.name,
        isActive: product.isActive
    };
};

module.exports = {
    createProductService,
    getAllProductsService,
    getProductByIdService,
    updateProductByIdService,
    updateProductStatusByIdService,
    updateProductFeaturedStatusByIdService,
    deleteProductByIdService
};
