require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const { migrateCheckoutIndex } = require('../utils/migrateCheckoutIndex');
const { describeDatabaseError } = require('../utils/database');

(async () => {
    try {
        if (!process.env.MONGO_DB_URI) throw new Error('MONGO_DB_URI is missing.');
        await mongoose.connect(process.env.MONGO_DB_URI, { autoIndex: false, serverSelectionTimeoutMS: 15000 });
        console.log(await migrateCheckoutIndex(mongoose.connection.db.collection('orders')));
    } catch (error) {
        console.error(error.name?.includes('Mongo') ? describeDatabaseError(error) : error.message);
        process.exitCode = 1;
    } finally {
        await mongoose.disconnect();
    }
})();
