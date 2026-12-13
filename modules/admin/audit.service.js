const mongoose = require('mongoose');
const AuditLog = require('./audit-log.model');

const canWriteModel = (Model) => {
    if (!Model || typeof Model.create !== 'function') return false;
    const isMocked = Boolean(Model.create.mock || Model.create._isMockFunction);
    return isMocked || mongoose?.connection?.readyState === 1;
};

const logAdminAction = async ({
    actor = null,
    action,
    entityType,
    entityId = '',
    summary = '',
    metadata = {},
}) => {
    try {
        if (!canWriteModel(AuditLog)) return null;
        return await AuditLog.create({
            actorId: actor?.userId || actor?._id || null,
            actorEmail: actor?.email || '',
            action,
            entityType,
            entityId: entityId ? String(entityId) : '',
            summary,
            metadata,
        });
    } catch (err) {
        console.error('Audit log write failed:', err.message);
        return null;
    }
};

module.exports = {
    logAdminAction,
};
