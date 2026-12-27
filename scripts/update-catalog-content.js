require('dotenv').config({ path: require('node:path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const Product = require('../modules/products/products.model');
const { refreshProductRating } = require('../modules/reviews/review.service');
const content = require('./catalog-content');

async function main() {
    await mongoose.connect(process.env.MONGO_DB_URI, { autoIndex: false, serverSelectionTimeoutMS: 15000 });
    const products = await Product.find({ slug: { $in: Object.keys(content) } }, 'slug images').lean();
    if (products.length !== Object.keys(content).length) {
        throw new Error('The configured database does not contain all 11 catalogue products.');
    }

    const ruby = products.find((product) => product.slug === 'ruby-drop-earrings');
    const photo = new URL(ruby.images[0]);
    if (photo.protocol !== 'https:' || photo.hostname !== 'res.cloudinary.com' || !photo.pathname.endsWith('/113404.jpg')) {
        throw new Error('Ruby Drop Earrings must reference its original Cloudinary product photo.');
    }
    // Preserve the original at full resolution. A format-only delivery URL also
    // avoids any cached failure from the previous image request.
    if (!photo.pathname.includes('/image/upload/f_auto/')) {
        photo.pathname = photo.pathname.replace('/image/upload/', '/image/upload/f_auto/');
    }
    const response = await fetch(photo, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
        throw new Error('The replacement Ruby Drop image did not return an image response.');
    }

    for (const product of products) {
        const update = { ...content[product.slug] };
        if (product._id.equals(ruby._id)) {
            update.images = [photo.href, ...ruby.images.slice(1)];
            update.newArrival = true;
        }
        await Product.updateOne({ _id: product._id }, { $set: update }, { runValidators: true });
        await refreshProductRating(product._id);
    }
    console.log(`Updated content and recalculated ratings for ${products.length} catalogue products.`);
}

main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
}).finally(() => mongoose.disconnect());
