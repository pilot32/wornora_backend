require('dotenv').config({ path: require('path').join(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const { connectDatabase, describeDatabaseError } = require('../utils/database');

(async () => {
    try {
        await connectDatabase();
        await mongoose.connection.db.admin().ping();
        const hello = await mongoose.connection.db.admin().command({ hello: 1 });
        console.log('Database connection and ping: OK');
        console.log(`Transaction-capable topology: ${hello.setName || hello.msg === 'isdbgrid' ? 'yes' : 'no (orders require a replica set or mongos)'}`);
    } catch (error) {
        console.error(describeDatabaseError(error));
        process.exitCode = 1;
    } finally {
        await mongoose.disconnect();
    }
})();
