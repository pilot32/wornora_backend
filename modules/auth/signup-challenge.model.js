const mongoose = require('mongoose');

const schema = new mongoose.Schema({
    _id: { type: String, required: true }, // normalized email, one pending signup per address
    challengeId: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    passwordHash: { type: String, required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, required: true },
    sentAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true, expires: 0 },
}, { versionKey: false });

module.exports = mongoose.model('SignupChallenge', schema);
