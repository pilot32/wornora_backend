const Product = require('./products.model');

const publishScheduledProducts = (now = new Date()) => Product.updateMany(
    { isActive: false, publishAt: { $lte: now }, 'images.0': { $exists: true }, 'colors.0.name': { $exists: true } },
    { $set: { isActive: true }, $unset: { publishAt: '' } }
);

module.exports = { publishScheduledProducts };
