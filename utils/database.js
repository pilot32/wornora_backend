const mongoose = require('mongoose');

const connectDatabase = async (uri = process.env.MONGO_DB_URI) => {
    if (!uri) throw new Error('MONGO_DB_URI is missing. Configure the backend .env file.');
    return mongoose.connect(uri, { serverSelectionTimeoutMS: 15000 });
};

// The driver's top-level Atlas error often suggests an IP access-list issue even
// when the actual cause is TLS. Report nested error codes, never credentials.
const describeDatabaseError = (error) => {
    const errors = [error, error.cause];
    for (const server of error.reason?.servers?.values() || []) {
        errors.push(server.error, server.error?.cause);
    }
    const codes = errors.filter(Boolean).map((item) => item.code);
    if (codes.some((code) => ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY'].includes(code))) {
        return 'TLS certificate trust failed. Use npm start (Node --use-system-ca). For a private CA, configure NODE_EXTRA_CA_CERTS with its trusted CA file. Do not disable TLS verification.';
    }
    if (codes.includes(18) || error.name === 'MongoAuthenticationError') {
        return 'MongoDB authentication failed. Check the database user and URI credentials.';
    }
    if (codes.some((code) => ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'].includes(code))) {
        return 'MongoDB DNS/network lookup or connection was refused. Check DNS, network access and the configured host.';
    }
    if (!process.env.MONGO_DB_URI) return 'MONGO_DB_URI is missing. Configure the backend .env file.';
    return 'MongoDB connection failed. Check network reachability, Atlas cluster availability, TLS trust and the Atlas IP access list. Run npm run diagnose:db.';
};

module.exports = { connectDatabase, describeDatabaseError };
