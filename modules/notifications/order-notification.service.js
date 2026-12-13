const { sendEmail, normalizeRecipients } = require('./email.service');

const formatCurrency = (amount) => new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
}).format(amount || 0);

const escapeHtml = (value = '') => String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');

const formatItemVariant = (item) => {
    const parts = [
        item.selectedSize ? `Size: ${item.selectedSize}` : '',
        item.selectedColor ? `Color: ${item.selectedColor}` : '',
    ].filter(Boolean);
    return parts.length ? ` (${parts.join(', ')})` : '';
};

const buildItemsHtml = (order) => (order.orderItems || []).map((item) => (
    `<li>${escapeHtml(item.name)}${escapeHtml(formatItemVariant(item))} × ${item.quantity} — ${formatCurrency(item.totalPrice)}</li>`
)).join('');

const buildItemsText = (order) => (order.orderItems || []).map((item) => (
    `- ${item.name}${formatItemVariant(item)} × ${item.quantity}: ${formatCurrency(item.totalPrice)}`
)).join('\n');

const getCustomerEmail = (order) => order.shippingAddress?.email || order.billingAddress?.email;

const getAdminNotificationEmails = () => normalizeRecipients(
    process.env.ADMIN_ORDER_EMAIL || process.env.ADMIN_EMAILS || ''
);

const getFrontendBaseUrl = () => (process.env.FRONTEND_URL || '').trim().replace(/\/+$/, '');

const getPaymentDescription = (order) => {
    if (order.payment?.method === 'RAZORPAY') {
        return 'Paid online with Razorpay';
    }

    return 'Cash on Delivery';
};

const formatAddressText = (address = {}) => [
    address.fullName,
    address.addressLine1,
    address.addressLine2,
    [address.city, address.state, address.postalCode].filter(Boolean).join(', '),
    address.country,
    address.phone ? `Phone: ${address.phone}` : '',
].filter(Boolean).join('\n');

const formatAddressHtml = (address = {}) => escapeHtml(formatAddressText(address)).replace(/\n/g, '<br>');

const getStatusSubject = (order, trackingUpdatedOnly) => {
    const status = String(order.orderStatus || '').toUpperCase();
    if (trackingUpdatedOnly) {
        return `Shipping update for order ${order.orderNumber}`;
    }
    switch (status) {
        case 'CONFIRMED':
            return `Order ${order.orderNumber} is confirmed`;
        case 'SHIPPED':
            return `Order ${order.orderNumber} has shipped`;
        case 'OUT_FOR_DELIVERY':
            return `Order ${order.orderNumber} is out for delivery`;
        case 'DELIVERED':
            return `Order ${order.orderNumber} has been delivered`;
        case 'CANCELLED':
            return `Order ${order.orderNumber} has been cancelled`;
        case 'RETURNED':
            return `Order ${order.orderNumber} has been marked returned`;
        default:
            return `Order ${order.orderNumber} is ${status.replace(/_/g, ' ').toLowerCase()}`;
    }
};

const sendCustomerOrderConfirmation = async (order) => {
    const email = getCustomerEmail(order);
    if (!email) {
        console.warn(`Order confirmation skipped for ${order.orderNumber}: customer email is missing`);
        return;
    }

    const total = formatCurrency(order.grandTotal);
    const itemsHtml = buildItemsHtml(order);
    const itemsText = buildItemsText(order);
    const paymentDescription = getPaymentDescription(order);
    const frontendUrl = getFrontendBaseUrl();
    const customerOrderUrl = frontendUrl ? `${frontendUrl}/profile?tab=orders` : '';

    await sendEmail({
        to: email,
        subject: `We received your order ${order.orderNumber}`,
        html: `
            <h2>Thanks for your order, ${escapeHtml(order.shippingAddress?.fullName || 'there')}.</h2>
            <p>Your order <strong>${escapeHtml(order.orderNumber)}</strong> has been placed.</p>
            <ul>${itemsHtml}</ul>
            <p>Subtotal: ${formatCurrency(order.subTotal)}</p>
            ${order.discountAmount > 0 ? `<p>Discount${order.appliedCoupon?.code ? ` (${escapeHtml(order.appliedCoupon.code)})` : ''}: -${formatCurrency(order.discountAmount)}</p>` : ''}
            <p>Delivery: ${order.deliveryCharges > 0 ? formatCurrency(order.deliveryCharges) : 'FREE'}</p>
            <p><strong>Total: ${total}</strong></p>
            <p>Payment: ${escapeHtml(paymentDescription)}</p>
            <p><strong>Delivering to:</strong><br>${formatAddressHtml(order.shippingAddress)}</p>
            ${customerOrderUrl ? `<p><a href="${escapeHtml(customerOrderUrl)}">View your orders</a></p>` : ''}
        `,
        text: [
            `Thanks for your order, ${order.shippingAddress?.fullName || 'there'}.`,
            `Order ${order.orderNumber} has been placed.`,
            '',
            itemsText,
            '',
            `Subtotal: ${formatCurrency(order.subTotal)}`,
            order.discountAmount > 0 ? `Discount: -${formatCurrency(order.discountAmount)}` : null,
            `Delivery: ${order.deliveryCharges > 0 ? formatCurrency(order.deliveryCharges) : 'FREE'}`,
            `Total: ${total}`,
            `Payment: ${paymentDescription}`,
            '',
            'Delivering to:',
            formatAddressText(order.shippingAddress),
            customerOrderUrl ? `\nView your orders: ${customerOrderUrl}` : null,
        ].filter((line) => line !== null).join('\n'),
    });
};

const sendAdminNewOrderAlert = async (order) => {
    const adminEmails = getAdminNotificationEmails();
    if (adminEmails.length === 0) {
        console.warn(`Admin order alert skipped for ${order.orderNumber}: ADMIN_ORDER_EMAIL and ADMIN_EMAILS are not configured`);
        return;
    }

    const frontendUrl = getFrontendBaseUrl();
    const orderUrl = frontendUrl ? `${frontendUrl}/admin/orders/${order._id}` : '';
    const customer = order.shippingAddress || {};
    const itemsHtml = buildItemsHtml(order);
    const itemsText = buildItemsText(order);
    const paymentDescription = getPaymentDescription(order);
    const courierName = order.shippingQuote?.courierName || '';

    await sendEmail({
        to: adminEmails,
        subject: `New order ${order.orderNumber} — ${formatCurrency(order.grandTotal)}`,
        html: `
            <h2>New order received</h2>
            <p><strong>${escapeHtml(order.orderNumber)}</strong> — ${formatCurrency(order.grandTotal)}</p>
            <p>Payment: ${escapeHtml(paymentDescription)} (${escapeHtml(order.payment?.status || 'PENDING')})</p>
            ${courierName ? `<p>Courier quote: ${escapeHtml(courierName)}</p>` : ''}
            <p>Customer: ${escapeHtml(customer.fullName)} (${escapeHtml(customer.email)}, ${escapeHtml(customer.phone)})</p>
            <p><strong>Shipping Address:</strong><br>${formatAddressHtml(customer)}</p>
            <ul>${itemsHtml}</ul>
            <p>Subtotal: ${formatCurrency(order.subTotal)} | Discount: ${formatCurrency(order.discountAmount)} | Delivery: ${formatCurrency(order.deliveryCharges)} | <strong>Grand Total: ${formatCurrency(order.grandTotal)}</strong></p>
            ${orderUrl ? `<p><a href="${escapeHtml(orderUrl)}">Open order in admin</a></p>` : ''}
        `,
        text: [
            `New order ${order.orderNumber}`,
            `Grand Total: ${formatCurrency(order.grandTotal)}`,
            `Payment: ${paymentDescription} (${order.payment?.status || 'PENDING'})`,
            courierName ? `Courier quote: ${courierName}` : null,
            `Customer: ${customer.fullName} (${customer.email}, ${customer.phone})`,
            '',
            'Shipping Address:',
            formatAddressText(customer),
            '',
            itemsText,
            '',
            `Subtotal: ${formatCurrency(order.subTotal)} | Discount: ${formatCurrency(order.discountAmount)} | Delivery: ${formatCurrency(order.deliveryCharges)} | Grand Total: ${formatCurrency(order.grandTotal)}`,
            orderUrl ? `Admin link: ${orderUrl}` : null,
        ].filter((line) => line !== null).join('\n'),
    });
};

const sendCustomerStatusUpdate = async (order, { trackingUpdatedOnly = false } = {}) => {
    const email = getCustomerEmail(order);
    if (!email) {
        console.warn(`Order status email skipped for ${order.orderNumber}: customer email is missing`);
        return;
    }

    const status = String(order.orderStatus || '').replace(/_/g, ' ');
    const courierName = order.shippingQuote?.courierName || '';
    const frontendUrl = getFrontendBaseUrl();
    const customerOrderUrl = frontendUrl ? `${frontendUrl}/profile?tab=orders` : '';

    const trackingHtmlParts = [];
    if (courierName) trackingHtmlParts.push(`<p>Courier: <strong>${escapeHtml(courierName)}</strong></p>`);
    if (order.trackingNumber) trackingHtmlParts.push(`<p>Tracking number: <strong>${escapeHtml(order.trackingNumber)}</strong></p>`);
    if (order.trackingUrl) trackingHtmlParts.push(`<p><a href="${escapeHtml(order.trackingUrl)}">Track your shipment</a></p>`);

    const trackingTextParts = [];
    if (courierName) trackingTextParts.push(`Courier: ${courierName}`);
    if (order.trackingNumber) trackingTextParts.push(`Tracking number: ${order.trackingNumber}`);
    if (order.trackingUrl) trackingTextParts.push(`Track your shipment: ${order.trackingUrl}`);

    const leadHtml = trackingUpdatedOnly
        ? `<p>Here is the latest shipping update for your order <strong>${escapeHtml(order.orderNumber)}</strong> (status: <strong>${escapeHtml(status)}</strong>).</p>`
        : `<p>Your order <strong>${escapeHtml(order.orderNumber)}</strong> is now <strong>${escapeHtml(status)}</strong>.</p>`;

    const leadText = trackingUpdatedOnly
        ? `Shipping update for your order ${order.orderNumber} (status: ${status}).`
        : `Your order ${order.orderNumber} is now ${status}.`;

    await sendEmail({
        to: email,
        subject: getStatusSubject(order, trackingUpdatedOnly),
        html: `
            ${leadHtml}
            ${trackingHtmlParts.join('')}
            ${customerOrderUrl ? `<p><a href="${escapeHtml(customerOrderUrl)}">View order details</a></p>` : ''}
        `,
        text: [
            leadText,
            ...trackingTextParts,
            customerOrderUrl ? `View order details: ${customerOrderUrl}` : null,
        ].filter(Boolean).join('\n'),
    });
};

const sendAdminOrderCancelledAlert = async (order) => {
    const adminEmails = getAdminNotificationEmails();
    if (adminEmails.length === 0) {
        return;
    }

    const frontendUrl = getFrontendBaseUrl();
    const orderUrl = frontendUrl ? `${frontendUrl}/admin/orders/${order._id}` : '';
    const customer = order.shippingAddress || {};

    await sendEmail({
        to: adminEmails,
        subject: `Order ${order.orderNumber} cancelled by customer`,
        html: `
            <h2>Order cancelled by customer</h2>
            <p><strong>${escapeHtml(order.orderNumber)}</strong> (${formatCurrency(order.grandTotal)}) has been cancelled.</p>
            <p>Customer: ${escapeHtml(customer.fullName)} (${escapeHtml(customer.email)})</p>
            ${order.adminNote ? `<p>${escapeHtml(order.adminNote)}</p>` : ''}
            ${orderUrl ? `<p><a href="${escapeHtml(orderUrl)}">View order in admin</a></p>` : ''}
        `,
        text: [
            `Order ${order.orderNumber} (${formatCurrency(order.grandTotal)}) has been cancelled by the customer.`,
            `Customer: ${customer.fullName} (${customer.email})`,
            order.adminNote || null,
            orderUrl ? `Admin link: ${orderUrl}` : null,
        ].filter(Boolean).join('\n'),
    });
};

const runSafely = (label, task) => {
    return Promise.resolve()
        .then(task)
        .catch((error) => {
            console.error(`${label} email failed:`, error.message);
        });
};

const notifyOrderPlaced = (order) => {
    runSafely('Customer order confirmation', () => sendCustomerOrderConfirmation(order));
    runSafely('Admin new-order alert', () => sendAdminNewOrderAlert(order));
};

const notifyOrderStatusChanged = (order, options = {}) => {
    runSafely('Customer order status update', () => sendCustomerStatusUpdate(order, options));
};

const notifyOrderCancelledByCustomer = (order) => {
    runSafely('Customer order cancellation update', () => sendCustomerStatusUpdate(order));
    runSafely('Admin order cancellation alert', () => sendAdminOrderCancelledAlert(order));
};

const sendUserWelcomeEmail = async (user) => {
    if (!user?.email) return;
    const frontendUrl = getFrontendBaseUrl();
    const shopUrl = frontendUrl ? `${frontendUrl}/shop` : '';

    await sendEmail({
        to: user.email,
        subject: 'Welcome to Wornora — Handcrafted Ethnic Elegance',
        html: `
            <h2>Welcome to Wornora, ${escapeHtml(user.name || 'there')}.</h2>
            <p>Your account is now verified. Discover handcrafted sarees, lehengas, kurtis, and jewellery crafted by artisans across India.</p>
            ${shopUrl ? `<p><a href="${escapeHtml(shopUrl)}">Explore the collection</a></p>` : ''}
        `,
        text: [
            `Welcome to Wornora, ${user.name || 'there'}.`,
            'Your account is now verified.',
            shopUrl ? `Explore the collection: ${shopUrl}` : null,
        ].filter(Boolean).join('\n'),
    });
};

const sendReturnRequestedEmails = async (returnRequest, order) => {
    const customerEmail = getCustomerEmail(order);
    const adminEmails = getAdminNotificationEmails();
    const frontendUrl = getFrontendBaseUrl();

    if (customerEmail) {
        const ordersUrl = frontendUrl ? `${frontendUrl}/orders/${order._id}` : '';
        await sendEmail({
            to: customerEmail,
            subject: `Return request received for order ${returnRequest.orderNumber}`,
            html: `
                <h2>We received your return request</h2>
                <p>Order <strong>${escapeHtml(returnRequest.orderNumber)}</strong> · Resolution: <strong>${escapeHtml(returnRequest.preferredResolution)}</strong></p>
                <p>Reason: ${escapeHtml(returnRequest.reason)}</p>
                <p>Estimated refund amount: ${formatCurrency(returnRequest.refundAmount)}</p>
                ${ordersUrl ? `<p><a href="${escapeHtml(ordersUrl)}">View your order</a></p>` : ''}
            `,
            text: [
                `Return request received for order ${returnRequest.orderNumber}.`,
                `Resolution: ${returnRequest.preferredResolution}`,
                `Reason: ${returnRequest.reason}`,
                `Estimated refund: ${formatCurrency(returnRequest.refundAmount)}`,
                ordersUrl ? `View your order: ${ordersUrl}` : null,
            ].filter(Boolean).join('\n'),
        });
    }

    if (adminEmails.length > 0) {
        const returnsUrl = frontendUrl ? `${frontendUrl}/admin/returns` : '';
        await sendEmail({
            to: adminEmails,
            subject: `New return request for ${returnRequest.orderNumber}`,
            html: `
                <h2>New return request</h2>
                <p>Order <strong>${escapeHtml(returnRequest.orderNumber)}</strong></p>
                <p>Reason: ${escapeHtml(returnRequest.reason)}</p>
                ${returnRequest.comments ? `<p>Comments: ${escapeHtml(returnRequest.comments)}</p>` : ''}
                ${returnsUrl ? `<p><a href="${escapeHtml(returnsUrl)}">Manage returns in admin</a></p>` : ''}
            `,
            text: [
                `New return request for order ${returnRequest.orderNumber}`,
                `Reason: ${returnRequest.reason}`,
                returnRequest.comments ? `Comments: ${returnRequest.comments}` : null,
                returnsUrl ? `Admin returns: ${returnsUrl}` : null,
            ].filter(Boolean).join('\n'),
        });
    }
};

const sendReturnStatusEmail = async (returnRequest, order) => {
    const customerEmail = getCustomerEmail(order);
    if (!customerEmail) return;
    const frontendUrl = getFrontendBaseUrl();
    const ordersUrl = frontendUrl ? `${frontendUrl}/orders/${order._id}` : '';
    const statusLabel = String(returnRequest.status || '').replace(/_/g, ' ');

    await sendEmail({
        to: customerEmail,
        subject: `Return update for order ${returnRequest.orderNumber}: ${statusLabel}`,
        html: `
            <h2>Return request update</h2>
            <p>Your return request for order <strong>${escapeHtml(returnRequest.orderNumber)}</strong> is now <strong>${escapeHtml(statusLabel)}</strong>.</p>
            ${returnRequest.status === 'REFUNDED' ? `<p>Refund processed: <strong>${formatCurrency(returnRequest.refundAmount)}</strong>${returnRequest.refundReference ? ` (Ref: ${escapeHtml(returnRequest.refundReference)})` : ''}</p>` : ''}
            ${returnRequest.adminNote ? `<p>Note: ${escapeHtml(returnRequest.adminNote)}</p>` : ''}
            ${ordersUrl ? `<p><a href="${escapeHtml(ordersUrl)}">View order details</a></p>` : ''}
        `,
        text: [
            `Your return request for order ${returnRequest.orderNumber} is now ${statusLabel}.`,
            returnRequest.status === 'REFUNDED' ? `Refund processed: ${formatCurrency(returnRequest.refundAmount)}` : null,
            returnRequest.adminNote ? `Note: ${returnRequest.adminNote}` : null,
            ordersUrl ? `View order: ${ordersUrl}` : null,
        ].filter(Boolean).join('\n'),
    });
};

const sendAdminContactInquiryAlert = async (inquiry) => {
    const adminEmails = getAdminNotificationEmails();
    if (adminEmails.length === 0) return;

    await sendEmail({
        to: adminEmails,
        subject: `New customer inquiry: ${inquiry.subject || 'Storefront message'}`,
        html: `
            <h2>New storefront inquiry</h2>
            <p><strong>From:</strong> ${escapeHtml(inquiry.name)} (${escapeHtml(inquiry.email)})</p>
            <p><strong>Subject:</strong> ${escapeHtml(inquiry.subject || 'General')}</p>
            <p>${escapeHtml(inquiry.message)}</p>
        `,
        text: [
            `New storefront inquiry from ${inquiry.name} (${inquiry.email})`,
            `Subject: ${inquiry.subject || 'General'}`,
            '',
            inquiry.message,
        ].join('\n'),
    });
};

const sendLowStockAdminAlert = async (product) => {
    const adminEmails = getAdminNotificationEmails();
    if (adminEmails.length === 0 || !product) return;

    await sendEmail({
        to: adminEmails,
        subject: `Low stock alert: ${product.name} (${product.stock} left)`,
        html: `
            <h2>Low stock alert</h2>
            <p><strong>${escapeHtml(product.name)}</strong> now has <strong>${product.stock}</strong> unit(s) remaining.</p>
        `,
        text: `Low stock alert: ${product.name} now has ${product.stock} unit(s) remaining.`,
    });
};

const notifyUserWelcome = (user) => {
    runSafely('Customer welcome', () => sendUserWelcomeEmail(user));
};

const notifyReturnRequested = (returnRequest, order) => {
    runSafely('Return request emails', () => sendReturnRequestedEmails(returnRequest, order));
};

const notifyReturnStatusUpdated = (returnRequest, order) => {
    runSafely('Return status update', () => sendReturnStatusEmail(returnRequest, order));
};

const notifyAdminContactInquiry = (inquiry) => {
    runSafely('Admin contact inquiry', () => sendAdminContactInquiryAlert(inquiry));
};

const notifyLowStockProduct = (product) => {
    runSafely('Admin low stock alert', () => sendLowStockAdminAlert(product));
};

module.exports = {
    getAdminNotificationEmails,
    notifyOrderPlaced,
    notifyOrderStatusChanged,
    notifyOrderCancelledByCustomer,
    notifyUserWelcome,
    notifyReturnRequested,
    notifyReturnStatusUpdated,
    notifyAdminContactInquiry,
    notifyLowStockProduct,
    sendCustomerOrderConfirmation,
    sendAdminNewOrderAlert,
    sendCustomerStatusUpdate,
    sendAdminOrderCancelledAlert,
};
