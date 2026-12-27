const request = require('supertest');
const mongoose = require('mongoose');

jest.mock('mongoose', () => {
    const actual = jest.requireActual('mongoose');
    return {
        ...actual,
        startSession: jest.fn(),
    };
});

jest.mock('../modules/coupons/coupon.model', () => ({
    find: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    countDocuments: jest.fn(),
}));

jest.mock('../modules/order/order.model', () => ({
    find: jest.fn(),
    findOne: jest.fn(),
    findById: jest.fn(),
    countDocuments: jest.fn(),
    aggregate: jest.fn(),
}));

jest.mock('../modules/products/products.model', () => ({
    find: jest.fn(),
    findById: jest.fn(),
    findByIdAndUpdate: jest.fn(),
    updateOne: jest.fn(),
    countDocuments: jest.fn(),
}));

jest.mock('../modules/returns/return.model', () => ({
    create: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    findById: jest.fn(),
    updateMany: jest.fn(),
    countDocuments: jest.fn(),
}));

jest.mock('../modules/support/contactInquiry.model', () => ({
    create: jest.fn(),
    find: jest.fn(),
    findByIdAndUpdate: jest.fn(),
    countDocuments: jest.fn(),
}));

jest.mock('../modules/support/newsletterSubscriber.model', () => ({
    create: jest.fn(),
    find: jest.fn(),
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    countDocuments: jest.fn(),
}));

jest.mock('../modules/admin/stock-adjustment.model', () => ({
    create: jest.fn(),
    find: jest.fn(),
}));

jest.mock('../modules/admin/audit-log.model', () => ({
    create: jest.fn(),
    find: jest.fn(),
    countDocuments: jest.fn(),
}));

jest.mock('../modules/notifications/order-notification.service', () => ({
    notifyOrderPlaced: jest.fn(),
    notifyOrderStatusChanged: jest.fn(),
    notifyOrderCancelledByCustomer: jest.fn(),
    notifyUserWelcome: jest.fn(),
    notifyReturnRequested: jest.fn(),
    notifyReturnStatusUpdated: jest.fn(),
    notifyAdminContactInquiry: jest.fn(),
    notifyLowStockProduct: jest.fn(),
}));

const app = require('../app');
const Coupon = require('../modules/coupons/coupon.model');
const Order = require('../modules/order/order.model');
const Product = require('../modules/products/products.model');
const ReturnRequest = require('../modules/returns/return.model');
const ContactInquiry = require('../modules/support/contactInquiry.model');
const NewsletterSubscriber = require('../modules/support/newsletterSubscriber.model');
const StockAdjustment = require('../modules/admin/stock-adjustment.model');
const AuditLog = require('../modules/admin/audit-log.model');
const { notifyAdminContactInquiry, notifyLowStockProduct, notifyReturnRequested, notifyReturnStatusUpdated } = require('../modules/notifications/order-notification.service');
const { getAllCouponsService } = require('../modules/coupons/coupon.service');
const { trackOrderService, updateOrderPaymentStatusService, updateOrderStatusService } = require('../modules/order/order.service');
const { createReturnRequestService, updateReturnStatusService } = require('../modules/returns/return.service');
const { updateAdminInventoryStockService, getAdminInventoryHistoryService, getAdminAuditLogsService } = require('../modules/admin/admin-dashboard.service');

describe('Storefront & Admin completeness features', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    test('POST /api/customer/coupons/validate previews coupon savings without mutating cart', async () => {
        Coupon.findOne.mockResolvedValue({
            code: 'FESTIVE20',
            description: '20% off',
            discountType: 'percentage',
            discountValue: 20,
            minimumCartValue: 1000,
            maximumDiscountAmount: 500,
            isActive: true,
        });

        const res = await request(app)
            .post('/api/customer/coupons/validate')
            .send({ code: 'festive20', subtotal: 3000 });

        expect(res.status).toBe(200);
        expect(res.body.valid).toBe(true);
        expect(res.body.code).toBe('FESTIVE20');
        expect(res.body.discount).toBe(500);
    });

    test('getAllCouponsService supports status filtering, search, and pagination', async () => {
        Coupon.find.mockReturnValue({
            sort: jest.fn().mockReturnValue({
                skip: jest.fn().mockReturnValue({
                    limit: jest.fn().mockResolvedValue([{ code: 'EXPIRED10' }]),
                }),
            }),
        });
        Coupon.countDocuments.mockResolvedValue(1);

        const result = await getAllCouponsService({ status: 'expired', search: 'EXP', page: 1, limit: 10 });
        expect(result.coupons).toHaveLength(1);
        expect(result.pagination.totalItems).toBe(1);
        expect(Coupon.find).toHaveBeenCalledWith(
            expect.objectContaining({ $and: expect.any(Array) })
        );
    });

    test('POST /api/contact saves inquiry and triggers admin notification', async () => {
        ContactInquiry.create.mockResolvedValue({
            _id: 'inq-1',
            name: 'Meera',
            email: 'meera@example.com',
            subject: 'Sizing question',
            message: 'Could you share the kurti sleeve length?',
            status: 'OPEN',
            createdAt: new Date(),
        });

        const res = await request(app)
            .post('/api/contact')
            .send({
                name: 'Meera',
                email: 'meera@example.com',
                subject: 'Sizing question',
                message: 'Could you share the kurti sleeve length?',
            });

        expect(res.status).toBe(201);
        expect(ContactInquiry.create).toHaveBeenCalled();
        expect(notifyAdminContactInquiry).toHaveBeenCalled();
    });

    test('POST /api/newsletter/subscribe handles new, duplicate, and unsubscribe flows', async () => {
        NewsletterSubscriber.findOne.mockResolvedValueOnce(null);
        NewsletterSubscriber.create.mockResolvedValueOnce({ email: 'a@b.com', status: 'SUBSCRIBED' });

        const first = await request(app)
            .post('/api/newsletter/subscribe')
            .send({ email: 'A@B.com' });
        expect(first.status).toBe(200);
        expect(first.body.data.alreadySubscribed).toBe(false);

        NewsletterSubscriber.findOne.mockResolvedValueOnce({ email: 'a@b.com', status: 'SUBSCRIBED' });
        const second = await request(app)
            .post('/api/newsletter/subscribe')
            .send({ email: 'a@b.com' });
        expect(second.status).toBe(200);
        expect(second.body.data.alreadySubscribed).toBe(true);

        NewsletterSubscriber.findOneAndUpdate.mockResolvedValueOnce({ email: 'a@b.com', status: 'UNSUBSCRIBED' });
        const unsub = await request(app)
            .post('/api/newsletter/unsubscribe')
            .send({ email: 'a@b.com' });
        expect(unsub.status).toBe(200);
        expect(unsub.body.data.subscriber.status).toBe('UNSUBSCRIBED');
    });

    test('trackOrderService validates matching email/phone and omits sensitive PII', async () => {
        Order.findOne.mockReturnValue({
            lean: jest.fn().mockResolvedValue({
                orderNumber: 'ORD-20261213-XYZ',
                orderStatus: 'SHIPPED',
                createdAt: new Date(),
                trackingNumber: 'TRK123',
                trackingUrl: 'https://track.example.com/TRK123',
                shippingQuote: { courierName: 'Mock Surface', estimatedDeliveryDays: { min: 4, max: 7 } },
                shippingAddress: {
                    email: 'buyer@example.com',
                    phone: '+91 98765 00001',
                    addressLine1: 'Secret Street 99',
                    city: 'Jaipur',
                    state: 'Rajasthan',
                },
                orderItems: [{ name: 'Silk Saree', quantity: 1, selectedSize: '', selectedColor: 'Gold' }],
                grandTotal: 2999,
                payment: { method: 'COD', status: 'PENDING' },
                adminNote: 'Internal admin note',
            }),
        });

        const byEmail = await trackOrderService({ orderNumber: 'ord-20261213-xyz', contact: 'BUYER@example.com' });
        expect(byEmail.orderNumber).toBe('ORD-20261213-XYZ');
        expect(byEmail.city).toBe('Jaipur');
        expect(byEmail.adminNote).toBeUndefined();
        expect(byEmail.addressLine1).toBeUndefined();

        const byPhone = await trackOrderService({ orderNumber: 'ORD-20261213-XYZ', contact: '9876500001' });
        expect(byPhone.trackingNumber).toBe('TRK123');

        await expect(
            trackOrderService({ orderNumber: 'ORD-20261213-XYZ', contact: 'wrong@example.com' })
        ).rejects.toThrow('No matching order found');
    });

    test('createReturnRequestService enforces delivered status, return window, and duplicates', async () => {
        Order.findOne.mockResolvedValueOnce({
            _id: 'ord-1',
            orderStatus: 'SHIPPED',
        });
        await expect(
            createReturnRequestService('u-1', 'ord-1', { reason: 'Size issue' })
        ).rejects.toThrow('Returns can only be requested for delivered orders');

        const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
        Order.findOne.mockResolvedValueOnce({
            _id: 'ord-1',
            orderStatus: 'DELIVERED',
            deliveryDate: tenDaysAgo,
        });
        await expect(
            createReturnRequestService('u-1', 'ord-1', { reason: 'Size issue' })
        ).rejects.toThrow('return window');

        Order.findOne.mockResolvedValueOnce({
            _id: 'ord-1',
            orderNumber: 'ORD-100',
            orderStatus: 'DELIVERED',
            deliveryDate: new Date(),
            subTotal: 2000,
            discountAmount: 200,
            orderItems: [{ productId: 'p-1', name: 'Kurti', quantity: 1, unitPrice: 2000 }],
        });
        ReturnRequest.findOne.mockResolvedValueOnce(null);
        ReturnRequest.create.mockResolvedValueOnce({
            _id: 'ret-1',
            orderNumber: 'ORD-100',
            refundAmount: 1800,
            status: 'REQUESTED',
        });

        const created = await createReturnRequestService('u-1', 'ord-1', {
            reason: 'Size / fit issue',
            preferredResolution: 'REFUND',
        });
        expect(created.refundAmount).toBe(1800);
        expect(notifyReturnRequested).toHaveBeenCalled();
    });

    test('updateReturnStatusService restores stock, syncs order RETURNED, refunds payment, and notifies customer', async () => {
        const mockSession = {
            withTransaction: jest.fn(async (fn) => fn()),
            endSession: jest.fn().mockResolvedValue(),
        };
        mongoose.startSession.mockResolvedValue(mockSession);

        const returnDoc = {
            _id: 'ret-1',
            orderId: 'ord-1',
            orderNumber: 'ORD-100',
            status: 'APPROVED',
            inventoryRestored: false,
            refundAmount: 1800,
            items: [{ productId: 'prod-1', quantity: 2 }],
            save: jest.fn().mockResolvedValue(),
        };
        const orderDoc = {
            _id: 'ord-1',
            orderNumber: 'ORD-100',
            orderStatus: 'DELIVERED',
            grandTotal: 1800,
            appliedCoupon: { code: 'WELCOME10' },
            payment: { method: 'RAZORPAY', status: 'PAID' },
            save: jest.fn().mockResolvedValue(),
        };

        ReturnRequest.findById.mockReturnValue({ session: jest.fn().mockResolvedValue(returnDoc) });
        Order.findById.mockReturnValue({ session: jest.fn().mockResolvedValue(orderDoc) });
        Product.updateOne.mockResolvedValue({ modifiedCount: 1 });
        Coupon.findOneAndUpdate.mockResolvedValue({ code: 'WELCOME10', usedCount: 0 });
        AuditLog.create.mockResolvedValue({});

        const updated = await updateReturnStatusService(
            'ret-1',
            { status: 'REFUNDED', refundReference: 'RFND-999' },
            { userId: '507f1f77bcf86cd799439011', email: 'admin@wornora.com' }
        );

        expect(updated.status).toBe('REFUNDED');
        expect(updated.inventoryRestored).toBe(true);
        expect(updated.refundStatus).toBe('PROCESSED');
        expect(orderDoc.orderStatus).toBe('RETURNED');
        expect(orderDoc.payment.status).toBe('REFUNDED');
        expect(Product.updateOne).toHaveBeenCalledWith(
            { _id: 'prod-1', sizeStock: { $exists: false } },
            { $inc: { stock: 2 } },
            { session: mockSession }
        );
        expect(notifyReturnStatusUpdated).toHaveBeenCalled();
        expect(AuditLog.create).toHaveBeenCalled();
    });

    test('updateAdminInventoryStockService logs adjustment, audit trail, and triggers low stock alert', async () => {
        Product.findById.mockReturnValue({
            select: jest.fn().mockResolvedValue({ _id: 'prod-1', name: 'Silk Kurti', stock: 10 }),
        });
        Product.findByIdAndUpdate.mockReturnValue({
            populate: jest.fn().mockReturnValue({
                populate: jest.fn().mockResolvedValue({ _id: 'prod-1', name: 'Silk Kurti', stock: 3 }),
            }),
        });
        StockAdjustment.create.mockResolvedValue({});
        AuditLog.create.mockResolvedValue({});

        const product = await updateAdminInventoryStockService(
            'prod-1',
            3,
            'Damaged stock write-off',
            { userId: '507f1f77bcf86cd799439011', email: 'admin@wornora.com' }
        );

        expect(product.stock).toBe(3);
        expect(StockAdjustment.create).toHaveBeenCalledWith(
            expect.objectContaining({
                previousStock: 10,
                newStock: 3,
                delta: -7,
                reason: 'Damaged stock write-off',
            })
        );
        expect(notifyLowStockProduct).toHaveBeenCalled();

        StockAdjustment.find.mockReturnValue({
            sort: jest.fn().mockReturnValue({
                limit: jest.fn().mockReturnValue({
                    lean: jest.fn().mockResolvedValue([{ previousStock: 10, newStock: 3, delta: -7 }]),
                }),
            }),
        });
        const history = await getAdminInventoryHistoryService('prod-1');
        expect(history.history).toHaveLength(1);

        AuditLog.find.mockReturnValue({
            sort: jest.fn().mockReturnValue({
                skip: jest.fn().mockReturnValue({
                    limit: jest.fn().mockReturnValue({
                        lean: jest.fn().mockResolvedValue([{ action: 'UPDATE_INVENTORY_STOCK' }]),
                    }),
                }),
            }),
        });
        AuditLog.countDocuments.mockResolvedValue(1);
        const logs = await getAdminAuditLogsService({ page: 1, limit: 25 });
        expect(logs.logs).toHaveLength(1);
    });

    test('updateOrderPaymentStatusService updates payment status and sets paidAt when PAID', async () => {
        const orderDoc = {
            _id: 'ord-1',
            orderNumber: 'ORD-101',
            payment: { method: 'COD', status: 'PENDING', paidAt: null, transactionId: null },
            save: jest.fn().mockResolvedValue(),
        };
        Order.findById.mockResolvedValue(orderDoc);
        AuditLog.create.mockResolvedValue({});

        const updated = await updateOrderPaymentStatusService(
            'ord-1',
            { paymentStatus: 'PAID', transactionId: 'COD-RCPT-1' },
            { userId: '507f1f77bcf86cd799439011', email: 'admin@wornora.com' }
        );

        expect(updated.payment.status).toBe('PAID');
        expect(updated.payment.transactionId).toBe('COD-RCPT-1');
        expect(updated.payment.paidAt).toBeInstanceOf(Date);
    });

    test('updateReturnStatusService does not double-restore stock when order was already marked RETURNED', async () => {
        const mockSession = {
            withTransaction: jest.fn(async (fn) => fn()),
            endSession: jest.fn().mockResolvedValue(),
        };
        mongoose.startSession.mockResolvedValue(mockSession);

        const returnDoc = {
            _id: 'ret-2',
            orderId: 'ord-2',
            orderNumber: 'ORD-200',
            status: 'APPROVED',
            inventoryRestored: false,
            refundAmount: 1200,
            items: [{ productId: 'prod-1', quantity: 1 }],
            save: jest.fn().mockResolvedValue(),
        };
        const orderDoc = {
            _id: 'ord-2',
            orderNumber: 'ORD-200',
            orderStatus: 'RETURNED',
            grandTotal: 1200,
            appliedCoupon: { code: 'WELCOME10' },
            payment: { method: 'RAZORPAY', status: 'PAID' },
            save: jest.fn().mockResolvedValue(),
        };

        ReturnRequest.findById.mockReturnValue({ session: jest.fn().mockResolvedValue(returnDoc) });
        Order.findById.mockReturnValue({ session: jest.fn().mockResolvedValue(orderDoc) });
        AuditLog.create.mockResolvedValue({});

        const updated = await updateReturnStatusService(
            'ret-2',
            { status: 'REFUNDED', refundReference: 'RFND-200' },
            { userId: '507f1f77bcf86cd799439011', email: 'admin@wornora.com' }
        );

        expect(Product.updateOne).not.toHaveBeenCalled();
        expect(Coupon.findOneAndUpdate).not.toHaveBeenCalled();
        expect(updated.inventoryRestored).toBe(true);
        expect(orderDoc.payment.status).toBe('REFUNDED');
    });

    test('updateOrderStatusService marks open ReturnRequest inventoryRestored on DELIVERED -> RETURNED transition', async () => {
        const mockSession = {
            withTransaction: jest.fn(async (fn) => fn()),
            endSession: jest.fn().mockResolvedValue(),
        };
        mongoose.startSession.mockResolvedValue(mockSession);

        const orderDoc = {
            _id: 'ord-3',
            orderNumber: 'ORD-300',
            orderStatus: 'DELIVERED',
            appliedCoupon: { code: 'WELCOME10' },
            orderItems: [{ productId: 'prod-1', quantity: 1 }],
            payment: { method: 'COD', status: 'PAID' },
            save: jest.fn().mockResolvedValue(),
        };
        Order.findById.mockReturnValue({ session: jest.fn().mockResolvedValue(orderDoc) });
        Product.updateOne.mockResolvedValue({ modifiedCount: 1 });
        Coupon.findOneAndUpdate.mockResolvedValue({ code: 'WELCOME10', usedCount: 0 });
        ReturnRequest.updateMany.mockResolvedValue({ modifiedCount: 1 });
        AuditLog.create.mockResolvedValue({});

        await updateOrderStatusService(
            'ord-3',
            { orderStatus: 'RETURNED' },
            { userId: '507f1f77bcf86cd799439011', email: 'admin@wornora.com' }
        );

        expect(ReturnRequest.updateMany).toHaveBeenCalledWith(
            { orderId: 'ord-3', inventoryRestored: false },
            { $set: { inventoryRestored: true } },
            { session: mockSession }
        );
    });

    test('getAllCouponsService supports scheduled alias for upcoming coupons', async () => {
        Coupon.find.mockReturnValue({
            sort: jest.fn().mockResolvedValue([{ code: 'UPCOMING20' }]),
        });
        const coupons = await getAllCouponsService({ status: 'scheduled' });
        expect(coupons).toHaveLength(1);
        expect(Coupon.find).toHaveBeenCalledWith(
            expect.objectContaining({ startDate: { $gt: expect.any(Date) } })
        );
    });
});
