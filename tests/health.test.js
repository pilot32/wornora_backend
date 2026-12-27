const request = require('supertest');
const app = require('../app');
const mongoose = require('mongoose');

describe('Health and API 404 endpoints', () => {
    test.each([[0, 503], [1, 200]])('readiness for database state %s returns %s', async (state, expected) => {
        const original = mongoose.connection.readyState;
        try {
            mongoose.connection.readyState = state;
            const res = await request(app).get('/api/ready');
            expect(res.status).toBe(expected);
            expect(res.body.success).toBe(state === 1);
        } finally {
            mongoose.connection.readyState = original;
        }
    });
    test('GET /health returns 200 with status ok', async () => {
        const res = await request(app).get('/health');
        expect(res.status).toBe(200);
        expect(res.body).toEqual(
            expect.objectContaining({
                success: true,
                status: 'ok',
            })
        );
    });

    test('GET /api/health returns 200 with status ok', async () => {
        const res = await request(app).get('/api/health');
        expect(res.status).toBe(200);
        expect(res.body).toEqual(
            expect.objectContaining({
                success: true,
                status: 'ok',
            })
        );
    });

    test('GET /api/non-existent-route returns JSON 404', async () => {
        const res = await request(app).get('/api/non-existent-route');
        expect(res.status).toBe(404);
        expect(res.body).toEqual(
            expect.objectContaining({
                success: false,
                message: expect.stringContaining('Route not found'),
            })
        );
    });
});
