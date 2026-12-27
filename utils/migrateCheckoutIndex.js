const migrateCheckoutIndex = async (collection) => {
    // Create the replacement first, so keyed checkouts remain protected even
    // while the obsolete compound sparse index is removed. No documents change.
    await collection.createIndex({ userId: 1, checkoutRequestId: 1 }, {
        name: 'unique_checkout_request', unique: true,
        partialFilterExpression: { checkoutRequestId: { $type: 'string' } },
    });
    const indexes = await collection.indexes();
    const legacy = indexes.find((index) => index.name === 'userId_1_checkoutRequestId_1');
    if (legacy) {
        if (!legacy.unique || !legacy.sparse || legacy.key.userId !== 1
            || legacy.key.checkoutRequestId !== 1 || Object.keys(legacy.key).length !== 2) {
            throw new Error('Unexpected legacy index definition; refusing to drop it automatically.');
        }
        await collection.dropIndex(legacy.name);
    }
    return { replacement: 'unique_checkout_request', removedLegacy: Boolean(legacy) };
};

module.exports = { migrateCheckoutIndex };
