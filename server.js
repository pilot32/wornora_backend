require('dotenv').config();
const mongoose = require('mongoose');

const app = require('./app');
const { getStartupStatus, printStartupStatus } = require('./utils/startupStatus');

const port = process.env.PORT || 5000;

mongoose.connect(process.env.MONGO_DB_URI)
    .then(async () => {
        const status = await getStartupStatus();
        app.listen(port, () => {
            printStartupStatus(status, port);
        });
    })
    .catch((err) => {
        console.error('\n=== Wornora Backend Startup Status ===');
        console.error(`Database : Disconnected -> ${err.message}`);
        console.error('======================================\n');
        process.exit(1);
    });
