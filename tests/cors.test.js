const request = require('supertest');
const app = require('../app');

describe('CORS configuration', () => {
    test('allows https://wornora.vercel.app preflight OPTIONS on /api/auth/request-otp', async () => {
        const res = await request(app)
            .options('/api/auth/request-otp')
            .set('Origin', 'https://wornora.vercel.app')
            .set('Access-Control-Request-Method', 'POST')
            .set('Access-Control-Request-Headers', 'content-type,authorization');

        expect(res.status).toBe(204);
        expect(res.headers['access-control-allow-origin']).toBe('https://wornora.vercel.app');
        expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    test('allows Vercel preview deployments for wornora', async () => {
        const previewOrigin = 'https://wornora-git-feat-email-otp-auth-akshat-ojhas-projects.vercel.app';
        const res = await request(app)
            .options('/api/auth/verify-otp')
            .set('Origin', previewOrigin)
            .set('Access-Control-Request-Method', 'POST');

        expect(res.status).toBe(204);
        expect(res.headers['access-control-allow-origin']).toBe(previewOrigin);
    });

    test('allows https://test.wornora.com preflight OPTIONS on /api/auth/request-otp', async () => {
        const res = await request(app)
            .options('/api/auth/request-otp')
            .set('Origin', 'https://test.wornora.com')
            .set('Access-Control-Request-Method', 'POST')
            .set('Access-Control-Request-Headers', 'content-type,authorization');

        expect(res.status).toBe(204);
        expect(res.headers['access-control-allow-origin']).toBe('https://test.wornora.com');
        expect(res.headers['access-control-allow-credentials']).toBe('true');
    });

    test('blocks untrusted third-party origins with 403', async () => {
        const res = await request(app)
            .options('/api/auth/request-otp')
            .set('Origin', 'https://untrusted.example.com')
            .set('Access-Control-Request-Method', 'POST');

        expect(res.status).toBe(403);
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
});
