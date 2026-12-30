const request = require('supertest');
const jwt = require('jsonwebtoken');

jest.mock('../modules/home/authSlide.model', () => ({
    find: jest.fn(),
    create: jest.fn(),
    findByIdAndUpdate: jest.fn(),
    findByIdAndDelete: jest.fn(),
}));

jest.mock('../modules/users/user.models', () => ({
    findById: jest.fn(),
}));

const app = require('../app');
const AuthSlide = require('../modules/home/authSlide.model');
const User = require('../modules/users/user.models');

const ADMIN_ID = '507f1f77bcf86cd799439011';
const SLIDE_ID = '507f1f77bcf86cd799439012';
const createToken = (role) => jwt.sign({ userId: ADMIN_ID, role }, process.env.JWT_SECRET);
const adminHeaders = () => ({ Authorization: `Bearer ${createToken('ADMIN')}` });

describe('auth page slides API', () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
        jest.clearAllMocks();
        process.env = { ...originalEnv, JWT_SECRET: 'test-secret' };
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    test('public listing returns active slides in display order', async () => {
        const slides = [{ _id: SLIDE_ID, image: 'https://cdn.example.com/auth.jpg', isActive: true }];
        const sort = jest.fn().mockResolvedValue(slides);
        AuthSlide.find.mockReturnValue({ sort });

        const response = await request(app).get('/api/home/auth-slides');

        expect(response.status).toBe(200);
        expect(response.body.data).toEqual(slides);
        expect(AuthSlide.find).toHaveBeenCalledWith({ isActive: true });
        expect(sort).toHaveBeenCalledWith({ order: 1, createdAt: -1 });
    });

    test('management listing requires an admin account', async () => {
        const unauthenticated = await request(app).get('/api/home/auth-slides/manage');
        expect(unauthenticated.status).toBe(401);

        User.findById.mockResolvedValue({
            _id: ADMIN_ID,
            email: 'customer@example.com',
            role: 'CUSTOMER',
            isBlocked: false,
        });
        const customer = await request(app)
            .get('/api/home/auth-slides/manage')
            .set('Authorization', `Bearer ${createToken('CUSTOMER')}`);
        expect(customer.status).toBe(403);

        User.findById.mockResolvedValue({
            _id: ADMIN_ID,
            email: 'admin@example.com',
            role: 'ADMIN',
            isBlocked: false,
        });
        const sort = jest.fn().mockResolvedValue([]);
        AuthSlide.find.mockReturnValue({ sort });
        const admin = await request(app)
            .get('/api/home/auth-slides/manage')
            .set(adminHeaders());

        expect(admin.status).toBe(200);
        expect(AuthSlide.find).toHaveBeenCalledWith({});
    });

    test('admin can create, edit, toggle, and delete an auth slide', async () => {
        User.findById.mockResolvedValue({
            _id: ADMIN_ID,
            email: 'admin@example.com',
            role: 'ADMIN',
            isBlocked: false,
        });
        const headers = adminHeaders();
        const created = {
            _id: SLIDE_ID,
            image: 'https://cdn.example.com/auth.jpg',
            title: 'Find your festive look',
            cta: { label: 'Shop now', to: '/shop' },
            isActive: true,
            order: 1,
        };
        AuthSlide.create.mockResolvedValue(created);

        const createResponse = await request(app)
            .post('/api/home/auth-slides')
            .set(headers)
            .send({
                image: created.image,
                title: created.title,
                cta: created.cta,
                order: created.order,
            });
        expect(createResponse.status).toBe(201);
        expect(AuthSlide.create).toHaveBeenCalledWith(expect.objectContaining({
            title: created.title,
            image: created.image,
            order: created.order,
        }));

        AuthSlide.findByIdAndUpdate
            .mockResolvedValueOnce({ ...created, title: 'A new collection' })
            .mockResolvedValueOnce({ ...created, isActive: false });
        const updateResponse = await request(app)
            .patch(`/api/home/auth-slides/${SLIDE_ID}`)
            .set(headers)
            .send({ title: 'A new collection' });
        const statusResponse = await request(app)
            .patch(`/api/home/auth-slides/${SLIDE_ID}/status`)
            .set(headers)
            .send({ isActive: false });

        expect(updateResponse.status).toBe(200);
        expect(AuthSlide.findByIdAndUpdate).toHaveBeenNthCalledWith(
            1,
            SLIDE_ID,
            { title: 'A new collection' },
            { new: true, runValidators: true }
        );
        expect(statusResponse.status).toBe(200);
        expect(AuthSlide.findByIdAndUpdate).toHaveBeenNthCalledWith(
            2,
            SLIDE_ID,
            { isActive: false },
            { new: true, runValidators: true }
        );

        AuthSlide.findByIdAndDelete.mockResolvedValue(created);
        const deleteResponse = await request(app)
            .delete(`/api/home/auth-slides/${SLIDE_ID}`)
            .set(headers);
        expect(deleteResponse.status).toBe(200);
        expect(AuthSlide.findByIdAndDelete).toHaveBeenCalledWith(SLIDE_ID);
    });

    test('slide validation requires an image and rejects external CTA destinations', async () => {
        User.findById.mockResolvedValue({
            _id: ADMIN_ID,
            email: 'admin@example.com',
            role: 'ADMIN',
            isBlocked: false,
        });

        const missingImage = await request(app)
            .post('/api/home/auth-slides')
            .set(adminHeaders())
            .send({ title: 'A slide' });
        expect(missingImage.status).toBe(400);

        const externalCta = await request(app)
            .post('/api/home/auth-slides')
            .set(adminHeaders())
            .send({
                image: 'https://cdn.example.com/auth.jpg',
                cta: { label: 'Go', to: '//outside.example.com' },
            });
        expect(externalCta.status).toBe(400);
        expect(AuthSlide.create).not.toHaveBeenCalled();
    });
});
