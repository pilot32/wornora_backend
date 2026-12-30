const { resolveSelection } = require('../products/product-variants');
const Sale = require('./sale.model');

const paise = (value) => Math.round(Number(value) * 100);
const id = (value) => String(value?._id ?? value ?? '');
const includes = (ids, value) => ids?.some((entry) => id(entry) === id(value));

function targetsProduct(sale, product) {
    if (!product?.isActive || includes(sale.excludedProductIds, product._id)) return false;
    return sale.scope === 'SHOP'
        || (sale.scope === 'CATEGORIES' && includes(sale.categoryIds, product.categoryId))
        || (sale.scope === 'PRODUCTS' && includes(sale.productIds, product._id));
}

function campaignPrice(sale, regularPrice) {
    const regular = paise(regularPrice);
    const discount = sale.discountType === 'PERCENT'
        ? Math.round(regular * paise(sale.discountValue) / 10000)
        : paise(sale.discountValue);
    const price = regular - discount;
    return price > 0 && price < regular ? price / 100 : null;
}

async function activeSales(now = new Date()) {
    return Sale.find({
        state: 'PUBLISHED',
        $and: [
            { $or: [{ startsAt: null }, { startsAt: { $lte: now } }] },
            { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] },
        ],
    }).sort({ _id: 1 }).lean();
}

function priceSelection(product, size, color, sales) {
    const selected = resolveSelection(product, size, color);
    let { price } = selected;
    let sale = null;
    for (const campaign of sales) {
        if (!targetsProduct(campaign, product)) continue;
        const candidate = campaignPrice(campaign, selected.originalPrice);
        if (candidate === null) continue;
        if (candidate < price || (candidate === price && sale && !sale.allowCoupons && campaign.allowCoupons)) {
            price = candidate;
            sale = { id: id(campaign._id), name: campaign.name, allowCoupons: campaign.allowCoupons };
        }
    }
    return { ...selected, price, sale };
}

function storefrontPricing(product, sales) {
    const rows = product.variants?.length ? product.variants : [{}];
    const available = rows.filter((row) => row.stock > 0);
    const selections = rows.map((row) => {
        const { price, originalPrice, sale } = priceSelection(product, row.size, row.color, sales);
        return { size: row.size || '', color: row.color || '', price, originalPrice, sale };
    });
    const options = available.length ? selections.filter((_, index) => rows[index].stock > 0) : selections;
    const display = options.reduce((lowest, row) => row.price < lowest.price ? row : lowest);
    return { ...display, onCampaign: options.some((row) => row.sale), selections };
}

function withStorefrontPricing(product, sales) {
    const data = typeof product.toObject === 'function' ? product.toObject() : product;
    return { ...data, storefrontPricing: storefrontPricing(data, sales) };
}

function priceCart(cart, sales) {
    const lines = (cart?.items || []).map((item) => {
        const price = item.productId?.price !== undefined
            ? priceSelection(item.productId, item.selectedSize, item.selectedColor, sales)
            : { price: item.priceAddition || 0, sale: null };
        return { ...price, total: paise(price.price) * item.quantity };
    });
    return {
        lines,
        subtotal: lines.reduce((sum, line) => sum + line.total, 0) / 100,
        couponSubtotal: lines.reduce((sum, line) => sum + (line.sale?.allowCoupons === false ? 0 : line.total), 0) / 100,
    };
}

module.exports = { activeSales, targetsProduct, campaignPrice, priceSelection, priceCart, storefrontPricing, withStorefrontPricing, paise };
