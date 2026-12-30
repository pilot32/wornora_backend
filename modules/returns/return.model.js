const mongoose = require('mongoose');

const returnItemSchema = new mongoose.Schema({
    productId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Product',
        required: true,
    },
    name: {
        type: String,
        required: true,
        trim: true,
    },
    quantity: {
        type: Number,
        required: true,
        min: 1,
    },
    selectedSize: {
        type: String,
        default: '',
    },
    variantSku: String,
    selectedColor: {
        type: String,
        default: '',
    },
    unitPrice: {
        type: Number,
        required: true,
        min: 0,
    },
}, { _id: false });

const returnRequestSchema = new mongoose.Schema({
    orderId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Order',
        required: true,
        index: true,
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
        index: true,
    },
    orderNumber: {
        type: String,
        required: true,
        index: true,
    },
    items: {
        type: [returnItemSchema],
        default: [],
    },
    reason: {
        type: String,
        required: true,
        trim: true,
        maxlength: 200,
    },
    comments: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: '',
    },
    preferredResolution: {
        type: String,
        enum: ['REFUND', 'EXCHANGE'],
        default: 'REFUND',
    },
    status: {
        type: String,
        enum: ['REQUESTED', 'APPROVED', 'REJECTED', 'PICKUP_SCHEDULED', 'RECEIVED', 'REFUNDED'],
        default: 'REQUESTED',
        index: true,
    },
    refundAmount: {
        type: Number,
        default: 0,
        min: 0,
    },
    refundStatus: {
        type: String,
        enum: ['NOT_APPLICABLE', 'PENDING', 'PROCESSED', 'FAILED'],
        default: 'PENDING',
    },
    refundReference: {
        type: String,
        trim: true,
        maxlength: 120,
        default: '',
    },
    adminNote: {
        type: String,
        trim: true,
        maxlength: 1000,
        default: '',
    },
    inventoryRestored: {
        type: Boolean,
        default: false,
    },
    processedAt: {
        type: Date,
        default: null,
    },
}, { timestamps: true });

module.exports = mongoose.model('ReturnRequest', returnRequestSchema);
