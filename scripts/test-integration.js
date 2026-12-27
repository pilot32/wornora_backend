// Own a fresh loopback-only replica set for this test run. Never use Atlas or
// MONGO_DB_URI, and never attach to or shut down someone else's MongoDB process.
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const { MongoClient } = require('mongoose').mongo;

const root = path.resolve(__dirname, '..');
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const findMongod = () => {
    if (process.env.MONGOD_BINARY) return process.env.MONGOD_BINARY;
    if (process.platform === 'win32') {
        const base = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'MongoDB', 'Server');
        if (fs.existsSync(base)) {
            for (const version of fs.readdirSync(base).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))) {
                const binary = path.join(base, version, 'bin', 'mongod.exe');
                if (fs.existsSync(binary)) return binary;
            }
        }
    }
    return 'mongod';
};

const availablePort = async () => {
    const server = net.createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const port = server.address().port;
    await new Promise((resolve) => server.close(resolve));
    return port;
};

(async () => {
    let mongo;
    let tests;
    let client;
    let spawnError;
    try {
        fs.mkdirSync(path.join(root, '.local-data'), { recursive: true });
        const dataPath = fs.mkdtempSync(path.join(root, '.local-data', 'integration-'));
        const port = await availablePort();
        const address = `127.0.0.1:${port}`;
        const directUri = `mongodb://${address}/admin?directConnection=true`;
        mongo = spawn(findMongod(), [
            '--bind_ip', '127.0.0.1', '--port', String(port),
            '--replSet', 'wornoraTest', '--dbpath', dataPath,
            '--logpath', path.join(dataPath, 'mongod.log'),
        ], { windowsHide: true, stdio: 'ignore' });
        mongo.on('error', (error) => { spawnError = error; });

        const deadline = Date.now() + 30000;
        while (Date.now() < deadline) {
            if (spawnError || mongo.exitCode !== null) {
                throw new Error('Could not start MongoDB. Install MongoDB Server or set MONGOD_BINARY; see .local-data/integration-*/mongod.log.');
            }
            client = new MongoClient(directUri, { serverSelectionTimeoutMS: 500 });
            try { await client.connect(); break; }
            catch { await client.close(); client = null; await delay(250); }
        }
        if (!client) throw new Error('Local MongoDB did not become ready within 30 seconds.');
        await client.db('admin').command({ replSetInitiate: {
            _id: 'wornoraTest', members: [{ _id: 0, host: address }],
        } });
        let primary = false;
        const electionDeadline = Date.now() + 30000;
        while (Date.now() < electionDeadline) {
            if ((await client.db('admin').command({ hello: 1 })).isWritablePrimary) { primary = true; break; }
            await delay(250);
        }
        if (!primary) throw new Error('Local test replica set did not elect a primary.');
        console.log('Isolated local MongoDB replica set ready. Application database is not used.');
        tests = spawn(process.execPath, [
            '--use-system-ca', path.join(root, 'node_modules/jest/bin/jest.js'),
            '--runInBand', '--runTestsByPath', 'tests/ecommerce-flow.test.js',
        ], {
            cwd: root, windowsHide: true, stdio: 'inherit',
            env: {
                ...process.env, NODE_ENV: 'test', EMAIL_PROVIDER: 'console',
                SHIPPING_PROVIDER: 'mock', ADMIN_EMAILS: '',
                JWT_SECRET: randomBytes(32).toString('hex'),
                RAZORPAY_KEY_ID: 'rzp_test_local_integration',
                RAZORPAY_KEY_SECRET: randomBytes(32).toString('hex'),
                ADMIN_ORDER_EMAIL: '',
                MONGO_TEST_URI: `mongodb://${address}/wornora_integration?replicaSet=wornoraTest`,
            },
        });
        const [code] = await once(tests, 'exit');
        process.exitCode = code ?? 1;
    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    } finally {
        if (tests && tests.exitCode === null) tests.kill();
        if (client) {
            // The server closes this connection as part of a successful shutdown.
            if (mongo && mongo.exitCode === null) {
                await client.db('admin').command({ shutdown: 1 }).catch(() => {});
            }
            await client.close();
        }
        if (mongo && mongo.exitCode === null) mongo.kill();
    }
})();
