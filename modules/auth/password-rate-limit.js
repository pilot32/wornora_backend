const { createHmac } = require('node:crypto');
const mongoose = require('mongoose');

const WINDOW_MS = 15 * 60 * 1000;
const schema = new mongoose.Schema({
    _id: String,
    count: Number,
    expiresAt: { type: Date, expires: 0 },
}, { versionKey: false });
const Bucket = mongoose.model('PasswordAuthRateLimit', schema);

async function takeAttempt(scope, identifier, limit) {
    const start = Math.floor(Date.now() / WINDOW_MS) * WINDOW_MS;
    const id = createHmac('sha256', process.env.JWT_SECRET)
        .update(JSON.stringify([scope, identifier, start])).digest('hex');
    const filter = { _id: id };
    const increment = { $inc: { count: 1 } };
    let bucket;
    try {
        bucket = await Bucket.findOneAndUpdate(filter, {
            ...increment, $setOnInsert: { expiresAt: new Date(start + WINDOW_MS) },
        }, { upsert: true, returnDocument: 'after' });
    } catch (error) {
        if (error.code !== 11000) throw error;
        bucket = await Bucket.findOneAndUpdate(filter, increment, { returnDocument: 'after' });
    }
    return Boolean(bucket && bucket.count <= limit);
}

module.exports = { takeAttempt };
