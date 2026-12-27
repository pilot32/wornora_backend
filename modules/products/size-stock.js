const ApiError = require('../../utils/apiError');

function availableStock(product, size) {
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
async function changeOrderStock(Product, { productId, selectedSize, quantity }, session, restore = false) {
    const delta = restore ? quantity : -quantity;
    const filter = { _id: productId };
    if (!restore) Object.assign(filter, { stock: { $gte: quantity }, isActive: true });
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
    return Product.updateOne(
        { ...filter, sizeStock: { $exists: false } },
        { $inc: { stock: delta } },
        { session }
    );
}

module.exports = { availableStock, prepareSizeStock, changeOrderStock };
