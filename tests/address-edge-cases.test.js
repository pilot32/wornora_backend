const jwt = require('jsonwebtoken');
const request = require('supertest');

jest.mock('../modules/users/user.models', () => ({
    findById: jest.fn(),
}));
jest.mock('../modules/address/address.model', () => ({
    countDocuments: jest.fn(),
    updateMany: jest.fn(),
    create: jest.fn(),
    findOne: jest.fn(),
    deleteOne: jest.fn(),
}));

const app = require('../app');
const User = require('../modules/users/user.models');
const Address = require('../modules/address/address.model');

const USER_ID = '507f1f77bcf86cd799439011';
const ADDRESS_ID = '507f1f77bcf86cd799439031';
const OTHER_ADDRESS_ID = '507f1f77bcf86cd799439032';

const makeAuthHeader = () => ({
    Authorization: `Bearer ${jwt.sign({ userId: USER_ID, role: 'CUSTOMER' }, process.env.JWT_SECRET, { expiresIn: '1h' })}`,
});

const validAddressPayload = {
    fullName: 'Asha Devi',
    phone: '9876543210',
    addressLine1: '12 Heritage Lane',
    city: 'Jaipur',
    state: 'Rajasthan',
    postalCode: '302001',
};

describe('Customer address edge cases (address.route.js)', () => {
    const originalSecret = process.env.JWT_SECRET;

    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'test-jwt-secret';
        User.findById.mockResolvedValue({
            _id: USER_ID,
            email: 'asha@wornora.com',
            role: 'CUSTOMER',
            isBlocked: false,
        });
        Address.updateMany.mockResolvedValue({ modifiedCount: 1 });
    });

    afterAll(() => {
        if (originalSecret === undefined) {
            delete process.env.JWT_SECRET;
        } else {
            process.env.JWT_SECRET = originalSecret;
        }
    });

    test.each(['fullName', 'phone', 'addressLine1', 'city', 'state', 'postalCode'])(
        'should reject address creation with 400 when required field %s is missing',
        async (missingField) => {
            // Arrange
            const payload = { ...validAddressPayload };
            delete payload[missingField];

            // Act
            const res = await request(app)
                .post('/api/addresses')
                .set(makeAuthHeader())
                .send(payload);

            // Assert
            expect(res.status).toBe(400);
            expect(Address.create).not.toHaveBeenCalled();
        }
    );

    test.each(['12345', 'invalid-phone', ''])(
        'should reject invalid phone format (%p) with 400',
        async (badPhone) => {
            // Act
            const res = await request(app)
                .post('/api/addresses')
                .set(makeAuthHeader())
                .send({ ...validAddressPayload, phone: badPhone });

            // Assert
            expect(res.status).toBe(400);
            expect(Address.create).not.toHaveBeenCalled();
        }
    );

    test('should reject update, delete, and set-default on another user address (404)', async () => {
        // Arrange
        Address.findOne.mockResolvedValue(null);

        // Act
        const updateRes = await request(app)
            .patch(`/api/addresses/${OTHER_ADDRESS_ID}`)
            .set(makeAuthHeader())
            .send({ city: 'Delhi' });

        const deleteRes = await request(app)
            .delete(`/api/addresses/${OTHER_ADDRESS_ID}`)
            .set(makeAuthHeader());

        const defaultRes = await request(app)
            .patch(`/api/addresses/${OTHER_ADDRESS_ID}/default`)
            .set(makeAuthHeader());

        // Assert
        expect(updateRes.status).toBe(404);
        expect(deleteRes.status).toBe(404);
        expect(defaultRes.status).toBe(404);
        expect(Address.deleteOne).not.toHaveBeenCalled();
        expect(Address.updateMany).not.toHaveBeenCalled();
    });

    test('should clear existing default addresses when creating a new default address', async () => {
        // Arrange
        Address.countDocuments.mockResolvedValue(2);
        Address.create.mockImplementation(async (doc) => ({ _id: ADDRESS_ID, ...doc }));

        // Act
        const res = await request(app)
            .post('/api/addresses')
            .set(makeAuthHeader())
            .send({ ...validAddressPayload, isDefault: true });

        // Assert
        expect(res.status).toBe(201);
        expect(Address.updateMany).toHaveBeenCalledWith({ userId: USER_ID }, { isDefault: false });
        expect(Address.create).toHaveBeenCalledWith(
            expect.objectContaining({ userId: USER_ID, isDefault: true })
        );
    });

    test('should clear all other defaults when marking an existing address as default', async () => {
        // Arrange
        const targetAddress = {
            _id: ADDRESS_ID,
            userId: USER_ID,
            ...validAddressPayload,
            isDefault: false,
            save: jest.fn().mockResolvedValue(true),
        };
        Address.findOne.mockResolvedValue(targetAddress);

        // Act
        const res = await request(app)
            .patch(`/api/addresses/${ADDRESS_ID}/default`)
            .set(makeAuthHeader());

        // Assert
        expect(res.status).toBe(200);
        expect(Address.updateMany).toHaveBeenCalledWith(
            { userId: USER_ID, _id: { $ne: ADDRESS_ID } },
            { isDefault: false }
        );
        expect(targetAddress.isDefault).toBe(true);
        expect(targetAddress.save).toHaveBeenCalledTimes(1);
    });
});
