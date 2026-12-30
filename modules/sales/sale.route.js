const express = require('express');
const Joi = require('joi');
const Sale = require('./sale.model');
const Product = require('../products/products.model');
const { activeSales, campaignPrice, priceSelection, targetsProduct } = require('./sale-pricing');
const { resolveSelection } = require('../products/product-variants');
const { logAdminAction } = require('../admin/audit.service');
const auth = require('../../middlewares/auth.middleware');
const role = require('../../middlewares/role.middleware');
const validation = require('../../middlewares/validation.middleware');
const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/apiError');
const { ADMIN } = require('../../constants/roles');

const router = express.Router();
const id = Joi.string().lowercase().hex().length(24);
const idArray = Joi.array().items(id).unique().max(1000);
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const productOptionsSchema = Joi.object({
    scope: Joi.string().valid('SHOP', 'CATEGORIES', 'PRODUCTS').required(),
    categoryIds: idArray.default([]),
    selectedIds: idArray.default([]),
    search: Joi.string().trim().max(120).allow('').default(''),
    page: Joi.number().integer().min(1).max(10000).default(1),
});
const saleSchema = Joi.object({
    name: Joi.string().trim().max(100).required(),
    scope: Joi.string().valid('SHOP', 'CATEGORIES', 'PRODUCTS').required(),
    categoryIds: idArray.when('scope', { is: 'CATEGORIES', then: idArray.min(1).required(), otherwise: idArray.length(0).default([]) }),
    productIds: idArray.when('scope', { is: 'PRODUCTS', then: idArray.min(1).required(), otherwise: idArray.length(0).default([]) }),
    excludedProductIds: idArray.default([]),
    discountType: Joi.string().valid('PERCENT', 'FIXED').required(),
    discountValue: Joi.number().positive().precision(2).when('discountType', {
        is: 'PERCENT', then: Joi.number().less(100), otherwise: Joi.number().max(10000000),
    }).required(),
    allowCoupons: Joi.boolean().default(false),
    startsAt: Joi.date().iso().allow(null).default(null),
    endsAt: Joi.date().iso().allow(null).when('startsAt', {
        is: Joi.date().required(), then: Joi.date().greater(Joi.ref('startsAt')),
    }).default(null),
});

async function getSale(id) {
    const sale = await Sale.findById(id);
    if (!sale) throw new ApiError(404, 'Sale not found');
    return sale;
}

function serialize(sale) {
    const now = Date.now();
    let status = sale.state;
    if (sale.state !== 'DRAFT' && sale.state !== 'ENDED' && sale.endsAt && +sale.endsAt <= now) status = 'EXPIRED';
    else if (sale.state === 'PUBLISHED') status = sale.startsAt && +sale.startsAt > now ? 'SCHEDULED' : 'LIVE';
    return { ...sale.toObject(), status };
}

async function saveSale(sale, req, action) {
    try {
        await sale.save();
    } catch (error) {
        if (error.name === 'VersionError') throw new ApiError(409, 'This sale changed. Reload and try again.');
        throw error;
    }
    await logAdminAction({
        actor: req.user, action: `SALE_${action}`, entityType: 'Sale', entityId: sale._id,
        summary: `${action} sale ${sale.name}`, metadata: {
            state: sale.state, scope: sale.scope, startsAt: sale.startsAt, endsAt: sale.endsAt,
            discountType: sale.discountType, discountValue: sale.discountValue, allowCoupons: sale.allowCoupons,
            categoryIds: sale.categoryIds, productIds: sale.productIds, excludedProductIds: sale.excludedProductIds,
        },
    });
    return serialize(sale);
}

router.use(auth, role(ADMIN));
router.param('id', (req, res, next, value) => {
    if (id.required().validate(value).error) return next(new ApiError(400, 'Invalid sale ID'));
    return next();
});

router.get('/', asyncHandler(async (req, res) => {
    const sales = await Sale.find().sort({ createdAt: -1 });
    res.json({ sales: sales.map(serialize) });
}));

router.post('/product-options', validation(productOptionsSchema), asyncHandler(async (req, res) => {
    const { scope, categoryIds, selectedIds, search, page } = req.body;
    const target = scope === 'CATEGORIES' ? { categoryId: { $in: categoryIds } } : {};
    const filter = { ...target, isActive: true, _id: { $nin: selectedIds } };
    if (search) filter.name = { $regex: escapeRegex(search), $options: 'i' };
    const limit = 12;
    const [products, total, selected] = await Promise.all([
        Product.find(filter).select('name').sort({ name: 1, _id: 1 }).skip((page - 1) * limit).limit(limit).lean(),
        Product.countDocuments(filter),
        selectedIds.length ? Product.find({ ...target, _id: { $in: selectedIds } }).select('name').sort({ name: 1 }).lean() : [],
    ]);
    res.json({ products, selected, totalPages: Math.ceil(total / limit) });
}));

async function normalizeSaleTargets(data) {
    if (data.scope !== 'CATEGORIES' || !data.excludedProductIds.length) return data;
    const excluded = await Product.find({
        _id: { $in: data.excludedProductIds }, categoryId: { $in: data.categoryIds },
    }).select('_id').lean();
    return { ...data, excludedProductIds: excluded.map(({ _id }) => _id) };
}

router.post(['/preview', '/:id/preview'], validation(saleSchema), asyncHandler(async (req, res) => {
    const sale = req.body;
    if (req.params.id) await getSale(req.params.id);
    const previewTime = sale.startsAt && +sale.startsAt > Date.now() ? sale.startsAt : new Date();
    const [products, sales] = await Promise.all([
        Product.find({ isActive: true }).select('name isActive categoryId price discountedPrice variants').sort({ name: 1 }).lean(),
        activeSales(previewTime),
    ]);
    const otherSales = sales.filter((other) => String(other._id) !== req.params.id);
    const rows = products.filter((product) => targetsProduct(sale, product)).flatMap((product) =>
        (product.variants?.length ? product.variants : [{}]).map(({ size, color, sku }) => {
            const { originalPrice } = resolveSelection(product, size, color);
            const { price: currentPrice } = priceSelection(product, size, color, otherSales);
            const candidate = campaignPrice(sale, originalPrice);
            return {
                productId: product._id, name: product.name, size, color, sku, originalPrice, currentPrice,
                salePrice: candidate === null ? currentPrice : Math.min(candidate, currentPrice),
                warning: candidate === null ? 'Discount would leave no valid lower price' : '',
            };
        }));
    res.json({ rows });
}));

router.post('/', validation(saleSchema), asyncHandler(async (req, res) => {
    const sale = new Sale(await normalizeSaleTargets(req.body));
    res.status(201).json({ sale: await saveSale(sale, req, 'CREATE') });
}));

router.put('/:id', validation(saleSchema), asyncHandler(async (req, res) => {
    const sale = await getSale(req.params.id);
    if (['ENDED', 'EXPIRED'].includes(serialize(sale).status)) throw new ApiError(409, 'This sale has ended');
    if (sale.state !== 'DRAFT' && req.body.endsAt && +req.body.endsAt <= Date.now()) {
        throw new ApiError(400, 'Choose an end time in the future');
    }
    sale.set(await normalizeSaleTargets(req.body));
    res.json({ sale: await saveSale(sale, req, 'EDIT') });
}));

const transitions = {
    publish: { from: ['DRAFT'], to: 'PUBLISHED' },
    pause: { from: ['LIVE'], to: 'PAUSED' },
    resume: { from: ['PAUSED'], to: 'PUBLISHED' },
    end: { from: ['LIVE', 'SCHEDULED', 'PAUSED'], to: 'ENDED' },
};

router.post('/:id/:action', asyncHandler(async (req, res) => {
    if (!Object.hasOwn(transitions, req.params.action)) throw new ApiError(404, 'Unknown sale action');
    const sale = await getSale(req.params.id);
    const action = transitions[req.params.action];
    if (!action.from.includes(serialize(sale).status)) throw new ApiError(409, 'This sale cannot perform that action');
    if (action.to === 'PUBLISHED' && sale.endsAt && +sale.endsAt <= Date.now()) {
        throw new ApiError(400, 'Choose an end time in the future');
    }
    sale.state = action.to;
    res.json({ sale: await saveSale(sale, req, req.params.action.toUpperCase()) });
}));

module.exports = router;
