const mongoose = require('mongoose');

const ids = [{ type: mongoose.Schema.Types.ObjectId }];
const schema = new mongoose.Schema({
    name: { type: String, required: true },
    scope: { type: String, enum: ['SHOP', 'CATEGORIES', 'PRODUCTS'], required: true },
    categoryIds: ids,
    productIds: ids,
    excludedProductIds: ids,
    discountType: { type: String, enum: ['PERCENT', 'FIXED'], required: true },
    discountValue: { type: Number, required: true },
    allowCoupons: { type: Boolean, default: false },
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    state: { type: String, enum: ['DRAFT', 'PUBLISHED', 'PAUSED', 'ENDED'], default: 'DRAFT' },
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ state: 1, startsAt: 1, endsAt: 1 });

module.exports = mongoose.model('Sale', schema);
