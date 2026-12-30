const mongoose = require('mongoose');

const authSlideSchema = new mongoose.Schema({
    eyebrow: { type: String, trim: true, maxlength: 40 },
    title: { type: String, trim: true, maxlength: 120 },
    subtitle: { type: String, trim: true, maxlength: 280 },
    cta: {
        label: { type: String, trim: true, maxlength: 40 },
        to: { type: String, trim: true, maxlength: 500 },
    },
    image: { type: String, required: true, trim: true },
    isActive: { type: Boolean, default: true },
    order: { type: Number, default: 0 },
}, { timestamps: true });

module.exports = mongoose.model('AuthSlide', authSlideSchema);
