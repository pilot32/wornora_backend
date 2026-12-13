const mongoose = require('mongoose');
const ReturnRequest = require('./return.model');
const Order = require('../order/order.model');
const Product = require('../products/products.model');
const { decrementCouponUsage } = require('../coupons/coupon.service');
const ORDER_STATUS = require('../../constants/order.constants');
const { PAYMENT_STATUS } = require('../../constants/payment.constants');
const ApiError = require('../../utils/apiError');
const {
    notifyReturnRequested,
    notifyReturnStatusUpdated,
} = require('../notifications/order-notification.service');
const { logAdminAction } = require('../admin/audit.service');

const escapeRegex = (value) => String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const RETURN_WINDOW_DAYS = Number(process.env.RETURN_WINDOW_DAYS || 7);

const RETURN_TRANSITIONS = {
    REQUESTED: ['APPROVED', 'REJECTED'],
    APPROVED: ['PICKUP_SCHEDULED', 'RECEIVED', 'REFUNDED', 'REJECTED'],
    PICKUP_SCHEDULED: ['RECEIVED', 'REFUNDED'],
    RECEIVED: ['REFUNDED'],
    REJECTED: [],
    REFUNDED: [],
};

const createReturnRequestService = async (userId, orderId, data) => {
    const order = await Order.findOne({ _id: orderId, userId });
    if (!order) {
        throw new ApiError(404, 'Order not found');
    }

    if (order.orderStatus !== ORDER_STATUS.DELIVERED) {
        throw new ApiError(400, 'Returns can only be requested for delivered orders');
    }

    const referenceDate = order.deliveryDate || order.updatedAt || order.createdAt;
    const elapsedDays = (Date.now() - new Date(referenceDate).getTime()) / (1000 * 60 * 60 * 24);
    if (elapsedDays > RETURN_WINDOW_DAYS) {
        throw new ApiError(400, `The ${RETURN_WINDOW_DAYS}-day return window for this order has closed`);
    }

    const existingOpen = await ReturnRequest.findOne({
        orderId: order._id,
        status: { $ne: 'REJECTED' },
    });
    if (existingOpen) {
        throw new ApiError(400, 'A return request is already active for this order');
    }

    const refundableSubtotal = Math.max((order.subTotal || 0) - (order.discountAmount || 0), 0);
    const items = (order.orderItems || []).map((item) => ({
        productId: item.productId,
        name: item.name,
        quantity: item.quantity,
        selectedSize: item.selectedSize || '',
        selectedColor: item.selectedColor || '',
        unitPrice: item.unitPrice,
    }));

    const returnRequest = await ReturnRequest.create({
        orderId: order._id,
        userId,
        orderNumber: order.orderNumber,
        items,
        reason: data.reason.trim(),
        comments: (data.comments || '').trim(),
        preferredResolution: data.preferredResolution || 'REFUND',
        status: 'REQUESTED',
        refundAmount: refundableSubtotal,
        refundStatus: data.preferredResolution === 'EXCHANGE' ? 'NOT_APPLICABLE' : 'PENDING',
    });

    notifyReturnRequested(returnRequest, order);
    return returnRequest;
};

const getMyReturnRequestsService = async (userId) => {
    return ReturnRequest.find({ userId })
        .sort({ createdAt: -1 })
        .select('-adminNote')
        .lean();
};

const getAdminReturnRequestsService = async (query = {}) => {
    const { page = 1, limit = 20, status = 'all', search = '' } = query;
    const filter = {};
    if (status && status !== 'all') {
        filter.status = status;
    }
    if (search) {
        const escaped = escapeRegex(search.trim());
        filter.$or = [
            { orderNumber: { $regex: escaped, $options: 'i' } },
            { reason: { $regex: escaped, $options: 'i' } },
            { refundReference: { $regex: escaped, $options: 'i' } },
        ];
    }

    const pageNum = Math.max(1, parseInt(page, 10));
    const limitNum = Math.max(1, parseInt(limit, 10));
    const skip = (pageNum - 1) * limitNum;

    const [returns, total] = await Promise.all([
        ReturnRequest.find(filter)
            .populate('userId', 'name email phone')
            .populate('orderId', 'orderNumber grandTotal orderStatus payment shippingAddress')
            .sort({ createdAt: -1 })
            .skip(skip)
            .limit(limitNum)
            .lean(),
        ReturnRequest.countDocuments(filter),
    ]);

    const totalPages = Math.ceil(total / limitNum) || 1;
    return {
        returns,
        pagination: {
            currentPage: pageNum,
            limit: limitNum,
            totalItems: total,
            totalPages,
            hasNextPage: pageNum < totalPages,
            hasPrevPage: pageNum > 1,
        },
    };
};

const updateReturnStatusService = async (returnId, data, actor = null) => {
    const session = await mongoose.startSession();
    let updatedReturn;
    let linkedOrder;

    try {
        await session.withTransaction(async () => {
            const returnRequest = await ReturnRequest.findById(returnId).session(session);
            if (!returnRequest) {
                throw new ApiError(404, 'Return request not found');
            }

            if (returnRequest.status !== data.status) {
                const allowed = RETURN_TRANSITIONS[returnRequest.status] || [];
                if (!allowed.includes(data.status)) {
                    throw new ApiError(400, `Cannot change return status from ${returnRequest.status} to ${data.status}`);
                }
            }

            const order = await Order.findById(returnRequest.orderId).session(session);
            if (!order) {
                throw new ApiError(404, 'Linked order not found');
            }

            const shouldRestoreInventory = (
                ['RECEIVED', 'REFUNDED'].includes(data.status) &&
                !returnRequest.inventoryRestored &&
                order.orderStatus !== ORDER_STATUS.RETURNED
            );
            if (shouldRestoreInventory) {
                const itemsToRestore = returnRequest.items?.length ? returnRequest.items : order.orderItems;
                for (const item of itemsToRestore) {
                    await Product.updateOne(
                        { _id: item.productId },
                        { $inc: { stock: item.quantity } },
                        { session }
                    );
                }

                if (order.orderStatus === ORDER_STATUS.DELIVERED) {
                    order.orderStatus = ORDER_STATUS.RETURNED;
                    if (order.appliedCoupon?.code) {
                        await decrementCouponUsage(order.appliedCoupon.code, session);
                    }
                }
                returnRequest.inventoryRestored = true;
            } else if (
                ['RECEIVED', 'REFUNDED'].includes(data.status) &&
                order.orderStatus === ORDER_STATUS.RETURNED
            ) {
                returnRequest.inventoryRestored = true;
            }

            returnRequest.status = data.status;
            if (data.refundAmount !== undefined) {
                returnRequest.refundAmount = Math.min(data.refundAmount, order.grandTotal);
            }
            if (data.refundReference !== undefined) {
                returnRequest.refundReference = data.refundReference.trim();
            }
            if (data.adminNote !== undefined) {
                returnRequest.adminNote = data.adminNote.trim();
            }

            if (data.status === 'REJECTED') {
                returnRequest.refundStatus = 'NOT_APPLICABLE';
                if (!returnRequest.processedAt) {
                    returnRequest.processedAt = new Date();
                }
            } else if (data.status === 'REFUNDED') {
                returnRequest.refundStatus = 'PROCESSED';
                if (!returnRequest.processedAt) {
                    returnRequest.processedAt = new Date();
                }
                order.payment.status = PAYMENT_STATUS.REFUNDED;
            }

            await order.save({ session });
            await returnRequest.save({ session });

            updatedReturn = returnRequest;
            linkedOrder = order;
        });

        await logAdminAction({
            actor,
            action: 'UPDATE_RETURN_STATUS',
            entityType: 'ReturnRequest',
            entityId: updatedReturn._id,
            summary: `Updated return for ${updatedReturn.orderNumber} to ${updatedReturn.status}`,
            metadata: {
                orderId: updatedReturn.orderId,
                status: updatedReturn.status,
                refundAmount: updatedReturn.refundAmount,
            },
        });

        notifyReturnStatusUpdated(updatedReturn, linkedOrder);
        return updatedReturn;
    } finally {
        await session.endSession();
    }
};

module.exports = {
    createReturnRequestService,
    getMyReturnRequestsService,
    getAdminReturnRequestsService,
    updateReturnStatusService,
};
