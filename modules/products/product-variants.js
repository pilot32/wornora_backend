const ApiError = require('../../utils/apiError');

const key = (size, color) => JSON.stringify([size || '', color || '']);
const findVariant = (product, size, color) => product.variants?.find((row) => key(row.size, row.color) === key(size, color));

function prepareVariants(data, current = {}) {
    if (data.variants === undefined) {
        if (current.variants?.length && ['stock', 'sizeStock', 'sizes', 'colors'].some((field) => data[field] !== undefined)) {
            throw new ApiError(400, 'Edit stock and options through the variant matrix');
        }
        return false;
    }
    const sizes = data.sizes ?? current.sizes ?? [];
    const colors = (data.colors ?? current.colors ?? []).map(({ name }) => name);
    if (!sizes.length && !colors.length) throw new ApiError(400, 'Add sizes or colors before creating variants');
    const combinations = new Set();
    const skus = new Set();
    for (const row of data.variants) {
        const combination = key(row.size, row.color);
        if (combinations.has(combination) || skus.has(row.sku.toLowerCase())) {
            throw new ApiError(400, 'Variant combinations and SKUs must be unique within the product');
        }
        if ((sizes.length ? !sizes.includes(row.size) : row.size)
            || (colors.length ? !colors.includes(row.color) : row.color)) {
            throw new ApiError(400, 'Each variant must use one of the configured sizes and colors');
        }
        combinations.add(combination);
        skus.add(row.sku.toLowerCase());
    }
    if (current.variants?.some((row) => !combinations.has(key(row.size, row.color)))) {
        throw new ApiError(400, 'Keep retired variants at zero stock so past orders can return inventory');
    }
    if (current.sizeStock?.some((row) => !data.variants.some(({ size }) => size === row.size))) {
        throw new ApiError(400, 'Include each previously tracked size in the variant matrix');
    }
    data.stock = data.variants.reduce((total, row) => total + row.stock, 0);
    data.sizeStock = null;
    return true;
}

function resolveSelection(product, size, color) {
    const variant = findVariant(product, size, color);
    const normalPrice = product.discountedPrice > 0 && product.discountedPrice < product.price ? product.discountedPrice : product.price;
    return {
        variant,
        price: variant?.price ?? normalPrice,
        originalPrice: variant?.price ?? product.price,
        image: variant?.image || product.images?.[0] || '',
    };
}

module.exports = { prepareVariants, resolveSelection, findVariant };
