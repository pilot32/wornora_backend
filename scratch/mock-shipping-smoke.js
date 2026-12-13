require('dotenv').config();

const bcrypt = require('bcrypt');
const mongoose = require('mongoose');

const User = require('../modules/users/user.models');
const Category = require('../modules/categories/category.model');
const Subcategory = require('../modules/subcategories/subcategory.model');
const Product = require('../modules/products/products.model');
const Address = require('../modules/address/address.model');
const Cart = require('../modules/cart/cart.model');
const Order = require('../modules/order/order.model');

const baseUrl = 'http://127.0.0.1:5000/api';
const marker = `MOCK-SHIPPING-${Date.now()}`;
const customerEmail = `${marker.toLowerCase()}-customer@example.com`;
const adminEmail = `${marker.toLowerCase()}-admin@example.com`;

const request = async (path, { token, method = 'GET', body } = {}) => {
    const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
    });
    const payload = await response.json();

    if (!response.ok) {
        throw new Error(`${method} ${path} failed (${response.status}): ${payload.message || payload.error || 'unknown error'}`);
    }

    return payload;
};

const cleanup = async () => {
    const users = await User.find({ email: { $in: [customerEmail, adminEmail] } }).select('_id');
    const userIds = users.map((user) => user._id);

    await Order.deleteMany({ userId: { $in: userIds } });
    await Cart.deleteMany({ userId: { $in: userIds } });
    await Address.deleteMany({ userId: { $in: userIds } });
    await Product.deleteMany({ name: { $regex: `^${marker}` } });
    await Subcategory.deleteMany({ name: { $regex: `^${marker}` } });
    await Category.deleteMany({ name: { $regex: `^${marker}` } });
    await User.deleteMany({ email: { $in: [customerEmail, adminEmail] } });
};

const run = async () => {
    if (!process.env.MONGO_DB_URI) {
        throw new Error('MONGO_DB_URI is required for this smoke test');
    }

    await mongoose.connect(process.env.MONGO_DB_URI);
    await cleanup();

    try {
        await request('/auth/register', {
            method: 'POST',
            body: { name: `${marker} Customer`, email: customerEmail, password: 'MockShippingCustomer123!' }
        });

        const customerLogin = await request('/auth/login', {
            method: 'POST',
            body: { email: customerEmail, password: 'MockShippingCustomer123!' }
        });
        const customerToken = customerLogin.token;

        await User.create({
            name: `${marker} Admin`,
            email: adminEmail,
            password: await bcrypt.hash('MockShippingAdmin123!', 10),
            role: 'ADMIN'
        });
        const adminLogin = await request('/auth/login', {
            method: 'POST',
            body: { email: adminEmail, password: 'MockShippingAdmin123!' }
        });
        const adminToken = adminLogin.token;

        const category = await request('/categories', {
            token: adminToken,
            method: 'POST',
            body: { name: `${marker} Category` }
        });
        const subcategory = await request('/subcategories', {
            token: adminToken,
            method: 'POST',
            body: { name: `${marker} Subcategory`, categoryId: category.data._id }
        });
        const product = await request('/products', {
            token: adminToken,
            method: 'POST',
            body: {
                name: `${marker} Product`,
                description: 'Temporary product used to verify the mock shipping checkout flow.',
                categoryId: category.data._id,
                subcategoryId: subcategory.data._id,
                price: 1000,
                stock: 5,
                shippingDimensions: { weightKg: 0.25, lengthCm: 20, widthCm: 15, heightCm: 5 }
            }
        });
        const address = await request('/addresses', {
            token: customerToken,
            method: 'POST',
            body: {
                fullName: `${marker} Customer`,
                phone: '9876543210',
                addressLine1: 'Temporary test address',
                city: 'Bengaluru',
                state: 'Karnataka',
                postalCode: '560001',
                country: 'India',
                isDefault: true
            }
        });
        await request('/cart/add', {
            token: customerToken,
            method: 'POST',
            body: { productId: product.data._id, quantity: 2 }
        });
        const quote = await request('/shipping/quote', {
            token: customerToken,
            method: 'POST',
            body: { shippingAddressId: address.data._id, paymentMethod: 'COD' }
        });
        const order = await request('/orders', {
            token: customerToken,
            method: 'POST',
            body: { shippingAddressId: address.data._id, paymentMethod: 'COD' }
        });

        const shippingQuote = quote.data;
        const createdOrder = order.data.order;
        const expectedGrandTotal = createdOrder.subTotal + createdOrder.deliveryCharges;

        if (
            shippingQuote.provider !== 'mock'
            || !shippingQuote.serviceable
            || createdOrder.deliveryCharges !== shippingQuote.deliveryCharge
            || createdOrder.grandTotal !== expectedGrandTotal
            || createdOrder.shippingQuote?.provider !== 'mock'
        ) {
            throw new Error('Shipping quote and saved order totals did not match');
        }

        console.log(JSON.stringify({
            productDimensions: product.data.shippingDimensions,
            quote: {
                provider: shippingQuote.provider,
                courier: shippingQuote.recommendedCourier.courierName,
                deliveryCharge: shippingQuote.deliveryCharge,
                chargeableWeightKg: shippingQuote.shipment.chargeableWeightKg,
                estimatedDeliveryDays: shippingQuote.recommendedCourier.estimatedDeliveryDays
            },
            order: {
                orderNumber: createdOrder.orderNumber,
                subtotal: createdOrder.subTotal,
                deliveryCharges: createdOrder.deliveryCharges,
                grandTotal: createdOrder.grandTotal,
                storedProvider: createdOrder.shippingQuote.provider
            }
        }, null, 2));
    } finally {
        await cleanup();
        await mongoose.disconnect();
    }
};

run().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
});
