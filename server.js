require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const { connectDatabase, describeDatabaseError } = require('./utils/database');

const app = require('./app');
const { getStartupStatus, printStartupStatus } = require('./utils/startupStatus');

const port = process.env.PORT || 5000;

connectDatabase()
    .then(async () => {
        // Optional provider diagnostics must not hold the HTTP server hostage.
        const server = app.listen(port, () => {
            console.log(`Wornora API listening on port ${port}; database connected.`);
            getStartupStatus().then((status) => printStartupStatus(status, port))
                .catch(() => console.warn('Optional provider status check failed.'));
        });
        server.on('error', (err) => {
            console.error(err.code === 'EADDRINUSE' ? `Port ${port} is already in use.` : 'HTTP server failed to start.');
            process.exit(1);
        });
    })
    .catch((err) => {
        console.error('\n=== Wornora Backend Startup Status ===');
        console.error(`Database : Disconnected -> ${describeDatabaseError(err)}`);
        console.error('======================================\n');
        process.exit(1);
    });
