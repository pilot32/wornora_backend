const mockSendTransacEmail = jest.fn();

jest.mock('@getbrevo/brevo', () => ({
    BrevoClient: jest.fn().mockImplementation(() => ({
        transactionalEmails: {
            sendTransacEmail: mockSendTransacEmail,
        },
    })),
}));

jest.mock('mongoose', () => {
    const actual = jest.requireActual('mongoose');
    return {
        ...actual,
        startSession: jest.fn(),
    };
});

jest.mock('../modules/order/order.model', () => ({
    findById: jest.fn(),
    findOne: jest.fn(),
}));

jest.mock('../modules/products/products.model', () => ({
    updateOne: jest.fn(),
}));

jest.mock('../modules/coupons/coupon.service', () => ({
    validateCouponForCartService: jest.fn(),
    incrementCouponUsage: jest.fn(),
    decrementCouponUsage: jest.fn(),
}));

const mongoose = require('mongoose');
const { BrevoClient } = require('@getbrevo/brevo');
const Order = require('../modules/order/order.model');
const { isEmailConfigured, sendEmail } = require('../modules/notifications/email.service');
const {
    getAdminNotificationEmails,
    sendCustomerOrderConfirmation,
    sendAdminNewOrderAlert,
    sendCustomerStatusUpdate,
    sendAdminOrderCancelledAlert,
    notifyOrderPlaced,
} = require('../modules/notifications/order-notification.service');
const {
    updateOrderStatusService,
    cancelMyOrderService,
} = require('../modules/order/order.service');

const sampleOrder = {
    _id: '507f1f77bcf86cd799439022',
    orderNumber: 'ORD-20261213-TEST01',
    orderStatus: 'PLACED',
    subTotal: 2000,
    discountAmount: 200,
    deliveryCharges: 50,
    grandTotal: 1850,
    appliedCoupon: { code: 'WELCOME10' },
    payment: { method: 'COD', status: 'PENDING' },
    shippingQuote: { courierName: 'Mock Surface' },
    trackingNumber: 'TRK123456',
    trackingUrl: 'https://track.example.com/TRK123456',
    shippingAddress: {
        fullName: 'Priya Sharma',
        email: 'priya@example.com',
        phone: '9876543210',
        addressLine1: '12 Heritage Lane',
        city: 'Jaipur',
        state: 'Rajasthan',
        postalCode: '302001',
        country: 'India',
    },
    orderItems: [
        {
            name: 'Red Printed Kurti',
            quantity: 1,
            selectedSize: 'M',
            selectedColor: 'Red',
            totalPrice: 1800,
        },
    ],
};

const flushPromises = () => new Promise((resolve) => setImmediate(resolve));

describe('Brevo order & shipping email notifications', () => {
    const originalEnv = { ...process.env };

    beforeEach(() => {
        jest.clearAllMocks();
        process.env = { ...originalEnv };
        process.env.EMAIL_PROVIDER = 'brevo';
        process.env.BREVO_API_KEY = 'brevo-test-key';
        process.env.EMAIL_FROM = 'Wornora <orders@wornora.com>';
        process.env.FRONTEND_URL = 'https://test.wornora.com';
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    test('email.service supports Brevo configuration and sends multi-recipient emails', async () => {
        expect(isEmailConfigured()).toBe(true);
        mockSendTransacEmail.mockResolvedValue({ messageId: 'msg-1' });

        const result = await sendEmail({
            to: 'admin1@wornora.com, admin2@wornora.com',
            subject: 'Test subject',
            html: '<p>Hello</p>',
            text: 'Hello',
        });

        expect(result).toEqual({
            sent: true,
            provider: 'brevo',
            to: ['admin1@wornora.com', 'admin2@wornora.com'],
        });
        expect(BrevoClient).toHaveBeenCalledWith({ apiKey: 'brevo-test-key' });
        expect(mockSendTransacEmail).toHaveBeenCalledWith(
            expect.objectContaining({
                sender: { name: 'Wornora', email: 'orders@wornora.com' },
                to: [{ email: 'admin1@wornora.com' }, { email: 'admin2@wornora.com' }],
                subject: 'Test subject',
            })
        );
    });

    test('getAdminNotificationEmails uses ADMIN_ORDER_EMAIL and falls back to ADMIN_EMAILS', () => {
        delete process.env.ADMIN_ORDER_EMAIL;
        process.env.ADMIN_EMAILS = 'owner@wornora.com, ops@wornora.com';
        expect(getAdminNotificationEmails()).toEqual(['owner@wornora.com', 'ops@wornora.com']);

        process.env.ADMIN_ORDER_EMAIL = 'orders-admin@wornora.com';
        expect(getAdminNotificationEmails()).toEqual(['orders-admin@wornora.com']);
    });

    test('sends customer confirmation and admin new-order alert via Brevo', async () => {
        process.env.ADMIN_ORDER_EMAIL = 'admin@wornora.com';
        mockSendTransacEmail.mockResolvedValue({ messageId: 'msg-2' });

        await sendCustomerOrderConfirmation(sampleOrder);
        await sendAdminNewOrderAlert(sampleOrder);

        expect(mockSendTransacEmail).toHaveBeenCalledTimes(2);
        expect(mockSendTransacEmail).toHaveBeenNthCalledWith(
            1,
            expect.objectContaining({
                to: [{ email: 'priya@example.com' }],
                subject: expect.stringContaining(sampleOrder.orderNumber),
                htmlContent: expect.stringContaining('WORNORA'),
                htmlContent: expect.stringContaining('Size: M, Color: Red'),
            })
        );
        expect(mockSendTransacEmail).toHaveBeenNthCalledWith(
            2,
            expect.objectContaining({
                to: [{ email: 'admin@wornora.com' }],
                subject: expect.stringContaining(`New order ${sampleOrder.orderNumber}`),
                htmlContent: expect.stringContaining(`https://test.wornora.com/admin/orders/${sampleOrder._id}`),
            })
        );
    });

    test('sends shipping update email when tracking is updated without status change', async () => {
        mockSendTransacEmail.mockResolvedValue({ messageId: 'msg-3' });
        const mockSession = {
            withTransaction: jest.fn(async (fn) => fn()),
            endSession: jest.fn().mockResolvedValue(),
        };
        mongoose.startSession.mockResolvedValue(mockSession);

        const orderDoc = {
            ...sampleOrder,
            orderStatus: 'SHIPPED',
            trackingNumber: null,
            trackingUrl: null,
            save: jest.fn().mockResolvedValue(),
        };
        Order.findById.mockReturnValue({ session: jest.fn().mockResolvedValue(orderDoc) });

        await updateOrderStatusService(sampleOrder._id, {
            orderStatus: 'SHIPPED',
            trackingNumber: 'BLR998877',
            trackingUrl: 'https://track.example.com/BLR998877',
        });
        await flushPromises();

        expect(mockSendTransacEmail).toHaveBeenCalledWith(
            expect.objectContaining({
                to: [{ email: 'priya@example.com' }],
                subject: `Shipping update for order ${sampleOrder.orderNumber}`,
                htmlContent: expect.stringContaining('BLR998877'),
            })
        );
    });

    test('cancelMyOrderService notifies both customer and admin', async () => {
        process.env.ADMIN_ORDER_EMAIL = 'admin@wornora.com';
        mockSendTransacEmail.mockResolvedValue({ messageId: 'msg-4' });
        const mockSession = {
            withTransaction: jest.fn(async (fn) => fn()),
            endSession: jest.fn().mockResolvedValue(),
        };
        mongoose.startSession.mockResolvedValue(mockSession);

        const orderDoc = {
            ...sampleOrder,
            orderStatus: 'PLACED',
            payment: { method: 'COD', status: 'PENDING' },
            appliedCoupon: { code: null },
            save: jest.fn().mockResolvedValue(),
        };
        Order.findOne.mockReturnValue({ session: jest.fn().mockResolvedValue(orderDoc) });

        await cancelMyOrderService('user-1', sampleOrder._id, { cancellationReason: 'Ordered by mistake' });
        await flushPromises();

        expect(mockSendTransacEmail).toHaveBeenCalledTimes(2);
        expect(mockSendTransacEmail).toHaveBeenCalledWith(
            expect.objectContaining({
                to: [{ email: 'admin@wornora.com' }],
                subject: `Order ${sampleOrder.orderNumber} cancelled by customer`,
            })
        );
    });

    test('notifyOrderPlaced catches email failures without throwing', async () => {
        process.env.ADMIN_ORDER_EMAIL = 'admin@wornora.com';
        mockSendTransacEmail.mockRejectedValue(new Error('Brevo outage'));
        const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

        expect(() => notifyOrderPlaced(sampleOrder)).not.toThrow();
        await flushPromises();

        expect(errSpy).toHaveBeenCalled();
        errSpy.mockRestore();
    });

    test('sendCustomerStatusUpdate includes tracking URL and courier name', async () => {
        mockSendTransacEmail.mockResolvedValue({ messageId: 'msg-5' });

        await sendCustomerStatusUpdate({
            ...sampleOrder,
            orderStatus: 'OUT_FOR_DELIVERY',
        });

        expect(mockSendTransacEmail).toHaveBeenCalledWith(
            expect.objectContaining({
                subject: `Order ${sampleOrder.orderNumber} is out for delivery`,
                htmlContent: expect.stringContaining('Mock Surface'),
                textContent: expect.stringContaining('https://track.example.com/TRK123456'),
            })
        );
    });
});
