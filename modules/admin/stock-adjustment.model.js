const mongoose = require('mongoose');

const stockAdjustmentSchema = new mongoose.Schema({
    productId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product',
        required: true,
        index: true,
    },
    productName: {
        type: String,
        trim: true,
        default: '',
    },
    adminId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
    },
    adminEmail: {
        type: String,
        trim: true,
        default: '',
    },
    previousStock: {
        type: Number,
        required: true,
        min: 0,
    },
    newStock: {
        type: Number,
        required: true,
        min: 0,
    },
    delta: {
        type: Number,
        required: true,
    },
    reason: {
        type: String,
        trim: true,
        maxlength: 300,
        default: 'Manual adjustment',
    },
}, { timestamps: true });

module.exports = mongoose.model('StockAdjustment', stockAdjustmentSchema);
