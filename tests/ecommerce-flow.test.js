require('dotenv').config();

const crypto = require('crypto');
const mongoose = require('mongoose');
const request = require('supertest');
const app = require('../app');

const User = require('../modules/users/user.models');
const SignupChallenge = require('../modules/auth/signup-challenge.model');
const USER_ROLES = require('../constants/roles');
const Category = require('../modules/categories/category.model');
const Subcategory = require('../modules/subcategories/subcategory.model');
const Product = require('../modules/products/products.model');
const { publishScheduledProducts } = require('../modules/products/publish-scheduled');
const Address = require('../modules/address/address.model');
const Cart = require('../modules/cart/cart.model');
const Coupon = require('../modules/coupons/coupon.model');
const Order = require('../modules/order/order.model');
const Sale = require('../modules/sales/sale.model');
const { activeSales } = require('../modules/sales/sale-pricing');
const { migrateCheckoutIndex } = require('../utils/migrateCheckoutIndex');

// This suite creates and deletes database records. Never fall back to the
// application's database URI: a missing test setting must fail safely.
const mongoUri = process.env.MONGO_TEST_URI;
const marker = `SMOKE-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
const otpCode = '123456';


let customer;
let admin;
let customerToken;
let adminToken;
let categoryId;
let subcategoryId;
let productId;
let addressId;
let couponCode;
let firstOrderId;
let randomIntSpy;
let previousEmailProvider;

const auth = (token) => ({ Authorization: `Bearer ${token}` });

const cleanup = async () => {
    const users = await User.find({ email: { $regex: `^${marker}` } }).select('_id');
    const userIds = users.map((user) => user._id);

    await Order.deleteMany({
        $or: [
            { userId: { $in: userIds } },
            { deliveryNotes: { $regex: `^${marker}` } }
        ]
    });
    await Cart.deleteMany({ userId: { $in: userIds } });
    await Address.deleteMany({
        $or: [
            { userId: { $in: userIds } },
            { fullName: { $regex: `^${marker}` } }
        ]
    });
    await Coupon.deleteMany({ code: { $regex: `^${marker}` } });
    await Sale.deleteMany({ name: { $regex: `^${marker}` } });
    await Product.deleteMany({ $or: [{ name: { $regex: `^${marker}` } }, { slug: { $regex: `^${marker.toLowerCase()}` } }] });
    await Subcategory.deleteMany({ $or: [{ name: { $regex: `^${marker}` } }, { slug: { $regex: `^${marker.toLowerCase()}` } }] });
    await Category.deleteMany({ $or: [{ name: { $regex: `^${marker}` } }, { slug: { $regex: `^${marker.toLowerCase()}` } }] });
    await User.deleteMany({ email: { $regex: `^${marker}` } });
};

beforeAll(async () => {
    if (!mongoUri) {
        throw new Error('Full API smoke tests require MONGO_TEST_URI. Refusing to use MONGO_DB_URI.');
    }
    const testDatabase = new URL(mongoUri).pathname;
    const applicationDatabase = process.env.MONGO_DB_URI ? new URL(process.env.MONGO_DB_URI).pathname : '';
    if (!testDatabase || testDatabase === '/' || testDatabase === applicationDatabase) {
        throw new Error('Integration tests require an explicitly named database distinct from the application database.');
    }

    previousEmailProvider = process.env.EMAIL_PROVIDER;
    process.env.EMAIL_PROVIDER = 'console';
    randomIntSpy = jest.spyOn(crypto, 'randomInt').mockReturnValue(Number(otpCode));

    await mongoose.connect(mongoUri);
    await cleanup();
}, 30000);

afterAll(async () => {
    randomIntSpy?.mockRestore();
    if (previousEmailProvider === undefined) {
        delete process.env.EMAIL_PROVIDER;
    } else {
        process.env.EMAIL_PROVIDER = previousEmailProvider;
    }
    if (mongoose.connection.readyState === 1) {
        await cleanup();
        await mongoose.disconnect();
    }
}, 30000);

describe('e-commerce API smoke flow', () => {
    test('activates the password only after signup verification and keeps admin access on email OTP', async () => {
        const email = `${marker.toLowerCase()}-password@example.com`;
        const password = 'A long test password for signup';
        const signup = await request(app).post('/api/auth/signup').send({ name: 'Signup Customer', email, password });
        expect(signup.status).toBe(202);
        const { challengeId } = signup.body;
        const verify = (code, id = challengeId) => request(app).post('/api/auth/signup/verify').send({ challengeId: id, code });
        const passwordLogin = (value = password) => request(app).post('/api/auth/password-login').send({ email, password: value });

        expect(await User.exists({ email })).toBeNull();
        expect((await passwordLogin()).status).toBe(401);
        expect((await request(app).post('/api/auth/verify-otp').send({ email, code: otpCode })).status).toBe(400);
        expect((await verify(otpCode, crypto.randomUUID())).status).toBe(400);
        expect((await verify('654321')).status).toBe(400);
        expect((await request(app).post('/api/auth/signup/resend').send({ challengeId })).status).toBe(429);

        await SignupChallenge.updateOne({ challengeId }, { sentAt: new Date(Date.now() - 61000) });
        randomIntSpy.mockReturnValueOnce(345678);
        expect((await request(app).post('/api/auth/signup/resend').send({ challengeId })).status).toBe(202);
        expect((await verify(otpCode)).status).toBe(400);
        const verified = await verify('345678');
        expect(verified.status).toBe(201);
        expect(verified.body.user).toMatchObject({ email, emailVerified: true, role: USER_ROLES.USER });
        expect(verified.body.user).not.toHaveProperty('passwordHash');
        expect((await verify('345678')).status).toBe(400);
        expect((await passwordLogin('an incorrect password')).status).toBe(401);
        const signedIn = await passwordLogin();
        expect(signedIn.status).toBe(200);
        expect(signedIn.body.user).not.toHaveProperty('passwordHash');

        const duplicate = await request(app).post('/api/auth/signup').send({ name: 'Duplicate Signup', email, password: 'A different test password' });
        expect(duplicate.status).toBe(202);
        expect((await verify(otpCode, duplicate.body.challengeId)).status).toBe(400);

        await User.updateOne({ email }, { role: USER_ROLES.ADMIN });
        expect((await passwordLogin()).status).toBe(401);
        expect((await request(app).get('/api/auth/profile').set(auth(signedIn.body.token))).status).toBe(401);
        expect((await request(app).post('/api/auth/request-otp').send({ email })).status).toBe(200);
        const otpLogin = await request(app).post('/api/auth/verify-otp').send({ email, code: otpCode });
        expect(otpLogin.status).toBe(200);
        expect((await request(app).post('/api/auth/test-admin').set(auth(otpLogin.body.token))).status).toBe(200);
    }, 20000);

    test('migrates legacy checkout index while preserving unique keyed requests', async () => {
        const collection = mongoose.connection.db.collection('checkout_index_migration_test');
        await collection.createIndex({ userId: 1, checkoutRequestId: 1 }, { unique: true, sparse: true });
        await collection.insertOne({ userId: 'customer', checkoutRequestId: 'existing' });
        const result = await migrateCheckoutIndex(collection);
        expect(result.removedLegacy).toBe(true);
        await collection.insertMany([{ userId: 'customer' }, { userId: 'customer' }]);
        await expect(collection.insertOne({ userId: 'customer', checkoutRequestId: 'existing' }))
            .rejects.toMatchObject({ code: 11000 });
        expect((await migrateCheckoutIndex(collection)).removedLegacy).toBe(false);
    });
    test('completes the customer, catalog, cart, order, and cancellation flow', async () => {
        const customerEmail = `${marker.toLowerCase()}-customer@example.com`;
        const adminEmail = `${marker.toLowerCase()}-admin@example.com`;

        let response = await request(app)
            .post('/api/auth/request-otp')
            .send({ name: `${marker} Customer`, email: customerEmail });
        expect(response.status).toBe(200);

        response = await request(app)
            .post('/api/auth/verify-otp')
            .send({ email: customerEmail, code: otpCode });
        expect(response.status).toBe(200);
        expect(response.body.token).toEqual(expect.any(String));
        customerToken = response.body.token;
        customer = await User.findOne({ email: customerEmail });
        expect(customer).toBeTruthy();

        admin = await User.create({
            name: `${marker} Admin`,
            email: adminEmail,
            // Passwordless email OTP user
            role: 'ADMIN'
        });

        response = await request(app)
            .post("/api/auth/request-otp")
            .send({ email: adminEmail });
        expect(response.status).toBe(200);

        response = await request(app)
            .post('/api/auth/verify-otp')
            .send({ email: adminEmail, code: otpCode });
        expect(response.status).toBe(200);
        expect(response.body.token).toEqual(expect.any(String));
        adminToken = response.body.token;

        response = await request(app)
            .post('/api/categories')
            .set(auth(adminToken))
            .send({ name: `${marker} Category`, slug: `${marker.toLowerCase()}-category` });
        expect(response.status).toBe(201);
        categoryId = response.body.data._id;

        response = await request(app)
            .post('/api/subcategories')
            .set(auth(adminToken))
            .send({ name: `${marker} Subcategory`, slug: `${marker.toLowerCase()}-subcategory`, categoryId });
        expect(response.status).toBe(201);
        subcategoryId = response.body.data._id;

        const incompleteProduct = {
            name: `${marker} Draft`, categoryId, subcategoryId,
            description: 'An incomplete draft for testing publish validation.', price: 1000,
        };
        response = await request(app).post('/api/products').set(auth(adminToken)).send({ ...incompleteProduct, isActive: true });
        expect(response.status).toBe(400);
        expect(response.body.message).toMatch(/primary image/i);

        response = await request(app).post('/api/products').set(auth(adminToken))
            .send({ ...incompleteProduct, images: ['https://example.com/product.jpg'] });
        expect(response.status).toBe(201);
        expect(response.body.data.isActive).toBe(false);
        const draftId = response.body.data._id;
        response = await request(app).patch(`/api/products/${draftId}/status`).set(auth(adminToken))
            .send({ isActive: true });
        expect(response.status).toBe(400);
        expect(response.body.message).toMatch(/named color/i);

        const createProduct = (name, slug, stock, attributes = {}) => request(app)
            .post('/api/products')
            .set(auth(adminToken))
            .send({
                name,
                slug,
                description: `${marker} smoke product description`,
                categoryId,
                subcategoryId,
                price: 1000,
                discountedPrice: 800,
                stock,
                images: ['https://example.com/product.jpg'],
                colors: [{ name: 'Red' }],
                isActive: true,
                ...attributes,
                shippingDimensions: {
                    weightKg: 0.25,
                    lengthCm: 20,
                    widthCm: 15,
                    heightCm: 5
                }
            });

        response = await createProduct(`${marker} Product One`, `${marker.toLowerCase()}-product-one`, 5, {
            sizes: ['S', 'M'],
            sizeStock: [{ size: 'S', quantity: 5 }, { size: 'M', quantity: 0 }],
        });
        expect(response.status).toBe(201);
        productId = response.body.data._id;

        response = await request(app).get(`/api/customer/products?search=${encodeURIComponent(marker)}`);
        expect(response.status).toBe(200);
        expect(response.body.products.some((product) => product._id === productId)).toBe(true);
        response = await request(app).get(`/api/customer/products?search=${encodeURIComponent(marker)}&size=M&inStock=true`);
        expect(response.status).toBe(200);
        expect(response.body.products).toHaveLength(0);

        response = await request(app)
            .post('/api/addresses')
            .set(auth(customerToken))
            .send({
                fullName: `${marker} Address`,
                phone: '9876543210',
                addressLine1: `${marker} Street`,
                city: 'Bengaluru',
                state: 'Karnataka',
                postalCode: '560001',
                country: 'India',
                addressType: 'Home',
                isDefault: true
            });
        expect(response.status).toBe(201);
        addressId = response.body.data._id;

        response = await request(app).get('/api/addresses/default').set(auth(customerToken));
        expect(response.status).toBe(200);
        expect(response.body.data._id).toBe(addressId);

        couponCode = `${marker}-COUPON`;
        response = await request(app)
            .post('/api/coupon')
            .set(auth(adminToken))
            .send({ code: couponCode, discountType: 'fixed', discountValue: 100, minimumCartValue: 500 });
        expect(response.status).toBe(201);

        response = await request(app)
            .post('/api/cart/add')
            .set(auth(customerToken))
            .send({ productId, quantity: 1, selectedSize: 'M' });
        expect(response.status).toBe(400);

        response = await request(app)
            .post('/api/cart/add')
            .set(auth(customerToken))
            .send({ productId, quantity: 2, selectedSize: 'S' });
        expect(response.status).toBe(200);
        expect(response.body.cart.items).toHaveLength(1);
        expect(response.body.summary.subtotal).toBe(1600);

        response = await request(app)
            .post('/api/cart/apply-coupon')
            .set(auth(customerToken))
            .send({ code: couponCode });
        expect(response.status).toBe(200);
        expect(response.body.coupon.discount).toBe(100);
        expect(response.body.summary.discount).toBe(100);
        expect(response.body.summary.grandTotal).toBe(1500);

        response = await request(app)
            .post('/api/shipping/quote')
            .set(auth(customerToken))
            .send({ shippingAddressId: addressId, paymentMethod: 'COD' });
        expect(response.status).toBe(200);
        expect(response.body.data.provider).toBe('mock');
        expect(response.body.data.serviceable).toBe(true);
        expect(response.body.data.deliveryCharge).toBeGreaterThan(0);
        expect(response.body.data.shipment.usedFallbackDimensions).toBe(false);
        const quotedDeliveryCharge = response.body.data.deliveryCharge;

        const checkoutRequestId = `${marker}-checkout`;
        response = await request(app)
            .post('/api/orders')
            .set(auth(customerToken))
            .set('Idempotency-Key', checkoutRequestId)
            .send({ shippingAddressId: addressId, paymentMethod: 'COD', deliveryNotes: `${marker} delivery` });
        expect(response.status).toBe(201);
        const firstOrder = response.body.data.order;
        firstOrderId = firstOrder._id;
        expect(firstOrder.orderStatus).toBe('PLACED');
        expect(firstOrder.payment.method).toBe('COD');
        expect(firstOrder.payment.status).toBe('PENDING');
        expect(firstOrder.subTotal).toBe(1600);
        expect(firstOrder.discountAmount).toBe(100);
        expect(firstOrder.deliveryCharges).toBe(quotedDeliveryCharge);
        expect(firstOrder.grandTotal).toBe(1500 + quotedDeliveryCharge);
        expect(firstOrder.shippingQuote.provider).toBe('mock');

        response = await request(app)
            .post('/api/orders')
            .set(auth(customerToken))
            .set('Idempotency-Key', checkoutRequestId)
            .send({ shippingAddressId: addressId, paymentMethod: 'COD', deliveryNotes: `${marker} delivery` });
        expect(response.status).toBe(201);
        expect(response.body.data.order._id).toBe(firstOrderId);
        expect(await Order.countDocuments({ userId: customer._id })).toBe(1);

        expect((await Product.findById(productId)).stock).toBe(3);
        expect((await Product.findById(productId)).sizeStock.map(({ quantity }) => quantity)).toEqual([3, 0]);
        expect((await Coupon.findOne({ code: couponCode })).usedCount).toBe(1);
        expect((await Cart.findOne({ userId: customer._id })).items).toHaveLength(0);
        expect(await Order.exists({ _id: firstOrderId, userId: customer._id })).toBeTruthy();

        response = await request(app).get('/api/orders/me').set(auth(customerToken));
        expect(response.status).toBe(200);
        expect(response.body.data.orders.some((order) => order._id === firstOrderId)).toBe(true);

        response = await request(app).get(`/api/orders/${firstOrderId}`).set(auth(customerToken));
        expect(response.status).toBe(200);
        expect(response.body.data.order._id).toBe(firstOrderId);

        response = await request(app)
            .get(`/api/orders?search=${encodeURIComponent(firstOrder.orderNumber)}`)
            .set(auth(adminToken));
        expect(response.status).toBe(200);
        expect(response.body.data.orders.some((order) => order._id === firstOrderId)).toBe(true);

        response = await request(app)
            .patch(`/api/orders/${firstOrderId}/status`)
            .set(auth(adminToken))
            .send({ orderStatus: 'CONFIRMED', adminNote: `${marker} confirmed` });
        expect(response.status).toBe(200);
        expect(response.body.data.order.orderStatus).toBe('CONFIRMED');

        response = await request(app)
            .patch(`/api/orders/${firstOrderId}/status`)
            .set(auth(adminToken))
            .send({ orderStatus: 'DELIVERED' });
        expect(response.status).toBe(400);

        response = await createProduct(`${marker} Product Two`, `${marker.toLowerCase()}-product-two`, 1, {
            sizes: ['S'], colors: [{ name: 'Red' }, { name: 'Blue' }],
            variants: [{ size: 'S', color: 'Red', sku: 'TEST-S-RED', stock: 1, price: 725, image: 'https://example.com/red.jpg' },
                { size: 'S', color: 'Blue', sku: 'TEST-S-BLUE', stock: 0 }],
        });
        expect(response.status).toBe(201);
        const secondProductId = response.body.data._id;
        const originalVersion = response.body.data.updatedAt;
        const restock = {
            inventoryVersion: originalVersion,
            variants: [{ size: 'S', color: 'Red', sku: 'TEST-S-RED', stock: 1, price: 725, image: 'https://example.com/red.jpg' },
                { size: 'S', color: 'Blue', sku: 'TEST-S-BLUE', stock: 0 }],
        };
        response = await request(app).patch(`/api/products/${secondProductId}`).set(auth(adminToken)).send(restock);
        expect(response.status).toBe(200);
        response = await request(app).patch(`/api/products/${secondProductId}`).set(auth(adminToken)).send(restock);
        expect(response.status).toBe(409);

        response = await request(app)
            .post('/api/cart/add')
            .set(auth(customerToken))
            .send({ productId: secondProductId, quantity: 1, selectedSize: 'S', selectedColor: 'Blue' });
        expect(response.status).toBe(400);

        response = await request(app)
            .post('/api/cart/add')
            .set(auth(customerToken))
            .send({ productId: secondProductId, quantity: 1, selectedSize: 'S', selectedColor: 'Red' });
        expect(response.status).toBe(200);
        expect(response.body.summary.subtotal).toBe(725);

        response = await request(app)
            .post('/api/orders')
            .set(auth(customerToken))
            .send({ shippingAddressId: addressId, paymentMethod: 'COD', deliveryNotes: `${marker} cancellation` });
        expect(response.status).toBe(201);
        const secondOrderId = response.body.data.order._id;
        expect(response.body.data.order.orderItems[0]).toMatchObject({
            unitPrice: 725, variantSku: 'TEST-S-RED', image: 'https://example.com/red.jpg',
        });
        expect((await Product.findById(secondProductId)).stock).toBe(0);

        response = await request(app)
            .patch(`/api/orders/${secondOrderId}/status`)
            .set(auth(adminToken))
            .send({ orderStatus: 'CANCELLED', adminNote: `${marker} cancelled` });
        expect(response.status).toBe(200);
        expect(response.body.data.order.orderStatus).toBe('CANCELLED');
        expect((await Product.findById(secondProductId)).stock).toBe(1);
        expect((await Product.findById(secondProductId)).variants.map(({ stock }) => stock)).toEqual([1, 0]);

        const tomorrow = new Date(Date.now() + 86400000);
        response = await createProduct(`${marker} Scheduled`, `${marker.toLowerCase()}-scheduled`, 1, {
            publishAt: tomorrow.toISOString(),
        });
        expect(response.status).toBe(201);
        const scheduledId = response.body.data._id;
        expect(response.body.data.isActive).toBe(false);
        await publishScheduledProducts();
        expect((await Product.findById(scheduledId)).isActive).toBe(false);
        await publishScheduledProducts(tomorrow);
        expect((await Product.findById(scheduledId)).isActive).toBe(true);
    }, 60000);

    test('concurrent and repeated payment verification commits stock once in a real transaction', async () => {
        const snapshot = (await Order.findById(firstOrderId)).toObject();
        delete snapshot._id;
        delete snapshot.__v;
        snapshot.checkoutRequestId = `${marker}-payment-retry`;
        snapshot.orderNumber = `${marker}-PAYMENT`;
        snapshot.orderStatus = 'PENDING';
        snapshot.appliedCoupon = { code: null };
        snapshot.discountAmount = 0;
        snapshot.grandTotal = snapshot.subTotal + snapshot.deliveryCharges;
        snapshot.payment = {
            method: 'RAZORPAY', status: 'PENDING',
            paymentDetails: { razorpayOrderId: 'order_local_integration', amount: Math.round(snapshot.grandTotal * 100), currency: 'INR' },
        };
        const pending = await Order.create(snapshot);
        const retry = await request(app).post('/api/payments/razorpay/order').set(auth(customerToken))
            .set('Idempotency-Key', snapshot.checkoutRequestId)
            .send({ shippingAddressId: addressId, expectedPricingKey: 'a'.repeat(64) });
        expect(retry.body.data).toMatchObject({
            orderId: String(pending._id), amount: Math.round(snapshot.grandTotal * 100),
        });
        const before = (await Product.findById(productId)).stock;
        const payload = {
            orderId: String(pending._id),
            razorpayOrderId: 'order_local_integration',
            razorpayPaymentId: 'pay_local_integration',
            razorpaySignature: crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
                .update('order_local_integration|pay_local_integration').digest('hex'),
        };
        const verify = () => request(app).post('/api/payments/razorpay/verify')
            .set(auth(customerToken)).send(payload);
        const responses = await Promise.all([verify(), verify()]);
        expect(responses.map((response) => response.status)).toEqual([200, 200]);
        expect((await verify()).status).toBe(200);
        expect((await Product.findById(productId)).stock).toBe(before - 2);
        expect((await Product.findById(productId)).sizeStock.map(({ quantity }) => quantity)).toEqual([before - 2, 0]);
        expect((await Order.findById(pending._id)).payment.status).toBe('PAID');
        expect((await Cart.findOne({ userId: customer._id })).items).toHaveLength(0);
    }, 30000);

    test('admin sales synchronize variants, the catalog, mixed-cart coupons, and checkout totals', async () => {
        const variant = await Product.findOne({ slug: `${marker.toLowerCase()}-product-two` });
        const portal = '/api/admin/sales';
        const campaign = {
            name: `${marker} Sale`, scope: 'PRODUCTS', productIds: [String(variant._id)],
            discountType: 'FIXED', discountValue: 125, allowCoupons: false,
        };
        const queryProduct = () => request(app).get(`/api/customer/products/${variant._id}`);
        const adminPost = (path) => request(app).post(`${portal}${path}`).set(auth(adminToken));
        const saleNavigation = () => request(app).get('/api/customer/sale-navigation');
        const quote = () => request(app).post('/api/shipping/quote').set(auth(customerToken))
            .send({ shippingAddressId: addressId, paymentMethod: 'COD' });
        expect((await request(app).post(`${portal}/product-options`).set(auth(customerToken)).send({ scope: 'SHOP' })).status).toBe(403);
        const options = await adminPost('/product-options').send({
            scope: 'CATEGORIES', categoryIds: [categoryId], search: 'product two', selectedIds: [productId],
        });
        expect(options.status).toBe(200);
        expect(options.body.products.map(({ _id }) => _id)).toEqual([String(variant._id)]);
        expect(options.body.selected.map(({ _id }) => _id)).toEqual([productId]);
        const outOfScope = await adminPost('/product-options').send({
            scope: 'CATEGORIES', categoryIds: [String(new mongoose.Types.ObjectId())], selectedIds: [productId],
        });
        expect(outOfScope.body).toMatchObject({ products: [], selected: [] });
        for (const search of ['smoke product description', '.*']) {
            const result = await adminPost('/product-options').send({ scope: 'PRODUCTS', search });
            expect(result.body.products).toHaveLength(0);
        }
        expect((await request(app).post(portal).set(auth(customerToken)).send(campaign)).status).toBe(403);
        const preview = await adminPost('/preview').send(campaign);
        expect(preview.status).toBe(200);
        expect(preview.body.rows).toEqual(expect.arrayContaining([expect.objectContaining({ sku: 'TEST-S-RED', salePrice: 600 })]));
        const draft = await adminPost('').send(campaign);
        expect(draft.status).toBe(201);
        const saleId = draft.body.sale._id;
        expect((await saleNavigation()).body).toEqual({ active: false, name: null });
        expect((await queryProduct()).body.product.storefrontPricing.price).toBe(725);
        expect((await adminPost(`/${saleId}/publish`)).body.sale.status).toBe('LIVE');

        const future = new Date(Date.now() + 3600000);
        const end = new Date(+future + 3600000);
        const scheduled = await adminPost('').send({
            name: `${marker} Scheduled Sale`, scope: 'CATEGORIES', categoryIds: [categoryId],
            excludedProductIds: [productId, String(new mongoose.Types.ObjectId())], discountType: 'PERCENT', discountValue: 20,
            startsAt: future.toISOString(), endsAt: end.toISOString(),
        });
        expect(scheduled.status).toBe(201);
        expect(scheduled.body.sale.excludedProductIds).toEqual([productId]);
        const scheduledId = scheduled.body.sale._id;
        expect((await adminPost(`/${scheduledId}/publish`)).body.sale.status).toBe('SCHEDULED');
        expect((await saleNavigation()).body).toEqual({ active: true, name: campaign.name });
        expect((await activeSales(future)).some((row) => String(row._id) === scheduledId)).toBe(true);
        expect((await activeSales(end)).some((row) => String(row._id) === scheduledId)).toBe(false);
        const overlap = await Sale.create({ ...campaign, name: `${marker} Overlap`, state: 'PUBLISHED' });
        expect((await saleNavigation()).body).toEqual({ active: true, name: null });
        expect((await adminPost(`/${overlap._id}/end`)).body.sale.status).toBe('ENDED');

        expect((await queryProduct()).body.product.storefrontPricing).toMatchObject({ price: 600, originalPrice: 725, onCampaign: true });
        const catalog = await request(app).get('/api/customer/products').query({ campaignOnly: true, maxPrice: 600, sortBy: 'price' });
        expect(catalog.body.products.map((product) => product._id)).toEqual([String(variant._id)]);
        const add = (data) => request(app).post('/api/cart/add').set(auth(customerToken)).send(data);
        expect((await add({ productId: variant._id, quantity: 1, selectedSize: 'S', selectedColor: 'Red' })).body.summary)
            .toMatchObject({ subtotal: 600, couponSubtotal: 0 });
        expect((await add({ productId, quantity: 1, selectedSize: 'S' })).body.summary)
            .toMatchObject({ subtotal: 1400, couponSubtotal: 800 });
        const saleCouponCode = `${marker}-SALE-COUPON`;
        expect((await request(app).post('/api/coupon').set(auth(adminToken)).send({
            code: saleCouponCode, discountType: 'fixed', discountValue: 100, minimumCartValue: 500,
        })).status).toBe(201);
        const coupon = await request(app).post('/api/cart/apply-coupon').set(auth(customerToken)).send({ code: saleCouponCode });
        expect(coupon.status).toBe(200);
        expect(coupon.body.summary).toMatchObject({ subtotal: 1400, couponSubtotal: 800, discount: 100 });
        const reviewed = await quote();
        expect(reviewed.body.data).toMatchObject({ subtotal: 1400, discount: 100, pricingKey: expect.any(String) });
        expect(reviewed.body.data.itemPrices[0]).toMatchObject({ price: 600, originalPrice: 725 });

        const orderKey = `${marker}-sale-checkout`;
        const checkout = (expectedPricingKey) => request(app).post('/api/orders').set(auth(customerToken))
            .set('Idempotency-Key', orderKey).send({ shippingAddressId: addressId, expectedPricingKey });
        expect((await adminPost(`/${saleId}/pause`)).body.sale.status).toBe('PAUSED');
        expect((await saleNavigation()).body).toEqual({ active: false, name: null });
        expect((await checkout(reviewed.body.data.pricingKey)).status).toBe(409);
        expect((await adminPost(`/${saleId}/resume`)).body.sale.status).toBe('LIVE');
        const ready = (await quote()).body.data;
        const placed = await checkout(ready.pricingKey);
        expect(placed.status).toBe(201);
        expect(placed.body.data.order).toMatchObject({ grandTotal: ready.grandTotal, couponSubtotal: 800 });
        expect(placed.body.data.order.orderItems[0]).toMatchObject({ unitPrice: 600, sale: { id: saleId } });
        expect((await adminPost(`/${saleId}/end`)).body.sale.status).toBe('ENDED');
        expect((await saleNavigation()).body).toEqual({ active: false, name: null });
        await Sale.updateOne({ _id: scheduledId }, {
            startsAt: new Date(Date.now() - 180000), endsAt: new Date(Date.now() - 60000),
        });
        expect((await saleNavigation()).body).toEqual({ active: false, name: null });
        expect((await queryProduct()).body.product.storefrontPricing.onCampaign).toBe(false);
        expect((await checkout(ready.pricingKey)).body.data.order.grandTotal).toBe(ready.grandTotal);
    }, 30000);
});
