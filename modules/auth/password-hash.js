const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const ApiError = require('../../utils/apiError');

const derive = promisify(scrypt);
// OWASP's scrypt N=2^15, r=8, p=3 option uses about 32 MiB per derivation.
const options = { N: 32768, r: 8, p: 3, maxmem: 48 * 1024 * 1024 };
let active = 0;

async function derivePassword(password, salt) {
    if (active >= 3) throw new ApiError(503, 'Sign-in is busy. Try again shortly.');
    active += 1;
    try { return await derive(password, salt, 32, options); }
    finally { active -= 1; }
}

async function hashPassword(password) {
    const salt = randomBytes(16).toString('hex');
    const hash = await derivePassword(password, salt);
    return `scrypt-v1:${salt}:${hash.toString('hex')}`;
}

async function checkPassword(password, stored) {
    const match = /^scrypt-v1:([0-9a-f]{32}):([0-9a-f]{64})$/.exec(stored || '');
    const actual = await derivePassword(password, match?.[1] || 'dummy-login-salt');
    const expected = match ? Buffer.from(match[2], 'hex') : Buffer.alloc(32);
    return timingSafeEqual(actual, expected) && Boolean(match);
}

module.exports = { hashPassword, checkPassword };
