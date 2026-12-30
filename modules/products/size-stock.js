const ApiError = require('../../utils/apiError');
const { findVariant } = require('./product-variants');

function availableStock(product, size, color) {
    if (product.variants?.length) return findVariant(product, size, color)?.stock ?? 0;
    return Array.isArray(product.sizeStock)
        ? product.sizeStock.find((entry) => entry.size === size)?.quantity ?? 0
        : product.stock;
}

function prepareSizeStock(data, current = {}) {
    const { sizeStock, sizes = current.sizes || [] } = data;
    if (sizeStock === undefined) {
        if (Array.isArray(current.sizeStock) && (data.stock !== undefined || data.sizes !== undefined)) {
            throw new ApiError(400, 'Edit stock through the size quantities');
        }
        return;
    }
    const names = new Set(sizeStock.map(({ size }) => size));
    if (!sizes.length || names.size !== sizeStock.length || names.size !== sizes.length
        || sizes.some((size) => !names.has(size))) {
        throw new ApiError(400, 'Enter one stock quantity for each product size');
    }
    if (current.sizeStock?.some(({ size }) => !names.has(size))) {
        throw new ApiError(400, 'Keep previously tracked sizes at zero so returns can restore those sizes');
    }
    data.stock = sizeStock.reduce((total, entry) => total + entry.quantity, 0);
}

// Both the size and total are changed in the caller's order transaction.
async function changeOrderStock(Product, { productId, selectedSize, selectedColor, quantity, variantSku }, session, restore = false) {
    const delta = restore ? quantity : -quantity;
    const filter = { _id: productId };
    if (!restore) Object.assign(filter, { stock: { $gte: quantity }, isActive: true });
    if (variantSku || (restore && (selectedSize || selectedColor))) {
        const entry = { size: selectedSize || '', color: selectedColor || '' };
        if (!restore) entry.stock = { $gte: quantity };
        const result = await Product.updateOne(
            { ...filter, variants: { $elemMatch: entry } },
            { $inc: { stock: delta, 'variants.$.stock': delta } },
            { session }
        );
        if (variantSku && restore && result.matchedCount === 0) throw new ApiError(409, 'The ordered variant is missing from inventory');
        if (variantSku || result?.modifiedCount) return result;
    }
    if (selectedSize) {
        const entry = { size: selectedSize };
        if (!restore) entry.quantity = { $gte: quantity };
        const result = await Product.updateOne(
            { ...filter, sizeStock: { $elemMatch: entry } },
            { $inc: { stock: delta, 'sizeStock.$.quantity': delta } },
            { session }
        );
        if (result?.modifiedCount) return result;
    }
    const result = await Product.updateOne(
        { ...filter, sizeStock: { $exists: false } },
        { $inc: { stock: delta } },
        { session }
    );
    if (restore && result?.matchedCount === 0) {
        // A legacy sale may predate variants and have no exact option to credit.
        // Keep these returned units out of sellable stock until staff allocate them.
        await Product.updateOne({ _id: productId, 'variants.0': { $exists: true } },
            { $inc: { unallocatedReturnStock: quantity } }, { session });
    }
    return result;
}

module.exports = { availableStock, prepareSizeStock, changeOrderStock };
