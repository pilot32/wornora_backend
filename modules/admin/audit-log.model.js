const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema({
    actorId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        default: null,
    },
    actorEmail: {
        type: String,
        trim: true,
        default: '',
    },
    action: {
        type: String,
        required: true,
        trim: true,
        index: true,
    },
    entityType: {
        type: String,
        required: true,
        trim: true,
        index: true,
    },
    entityId: {
        type: String,
        trim: true,
        default: '',
    },
    summary: {
        type: String,
        trim: true,
        maxlength: 500,
        default: '',
    },
    metadata: {
        type: mongoose.Schema.Types.Mixed,
        default: {},
    },
}, { timestamps: true });

module.exports = mongoose.model('AuditLog', auditLogSchema);
