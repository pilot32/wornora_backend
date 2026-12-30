const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const swaggerUi = require('swagger-ui-express');
const swaggerSpec = require('./config/swagger');
const authRoutes = require('./modules/auth/auth.route');
const categoryRoutes = require('./modules/categories/category.route');
const subCategoryRoutes = require('./modules/subcategories/subcategory.route');
const productRoutes = require('./modules/products/products.route');
const customerProductRoutes = require('./modules/customer/customer.route');
const cartRoutes = require('./modules/cart/cart.route');
const couponRoutes = require('./modules/coupons/coupon.route');
const addressRoutes = require('./modules/address/address.route');
const homeRoutes = require('./modules/home/home.route');
const orderRoutes = require('./modules/order/order.routes');
const reviewRoutes = require('./modules/reviews/review.route');
const wishlistRoutes = require('./modules/wishlist/wishlist.route');
const adminDashboardRoutes = require('./modules/admin/admin-dashboard.route');
const saleRoutes = require('./modules/sales/sale.route');
const shippingRoutes = require('./modules/shipping/shipping.route');
const paymentRoutes = require('./modules/payments/payment.route');
const supportRoutes = require('./modules/support/support.route');
const errorMiddleware = require('./middlewares/error.middleware');
const app = express();

const normalizeOrigin = (origin) => (origin || '').trim().replace(/\/+$/, '');

const defaultOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'https://test.wornora.com',
    'https://wornora.com',
    'https://www.wornora.com',
    'https://wornora.vercel.app',
    'https://wornora-git-dev-akshat-ojhas-projects.vercel.app',
];

const envOrigins = [process.env.CORS_ORIGIN, process.env.FRONTEND_URL]
    .filter(Boolean)
    .flatMap((value) => value.split(','))
    .map(normalizeOrigin)
    .filter(Boolean);

const allowedOrigins = Array.from(new Set([...defaultOrigins, ...envOrigins]));
const allowAllOrigins = allowedOrigins.includes('*');
const vercelPreviewPattern = /^https:\/\/wornora(?:-[a-z0-9-]+)?\.vercel\.app$/i;

const isAllowedOrigin = (origin) => {
    const normalized = normalizeOrigin(origin);
    return allowedOrigins.includes(normalized) || vercelPreviewPattern.test(normalized);
};

app.use(cors({
    origin: allowAllOrigins
        ? true
        : (origin, callback) => {
            if (!origin || isAllowedOrigin(origin)) {
                return callback(null, true);
            }

            const error = new Error('Not allowed by CORS');
            error.statusCode = 403;
            return callback(error);
        },
    credentials: !allowAllOrigins,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
}));
app.use(express.json());
app.get('/health', (req, res) => {
    const dbConnected = mongoose.connection.readyState === 1;
    res.status(200).json({
        success: true,
        status: 'ok',
        database: dbConnected ? 'connected' : 'disconnected',
    });
});
app.get('/api/health', (req, res) => {
    const dbConnected = mongoose.connection.readyState === 1;
    res.status(200).json({
        success: true,
        status: 'ok',
        database: dbConnected ? 'connected' : 'disconnected',
    });
});
app.get('/api/ready', (req, res) => {
    const connected = mongoose.connection.readyState === 1;
    res.status(connected ? 200 : 503).json({
        success: connected,
        status: connected ? 'ready' : 'not_ready',
        database: connected ? 'connected' : 'disconnected',
    });
});
app.get('/api-docs.json', (req, res) => res.json(swaggerSpec));
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
app.use('/api/auth', authRoutes);

app.use('/api/categories', categoryRoutes);
app.use('/api/subcategories', subCategoryRoutes);
app.use('/api/products', productRoutes);
app.use('/api/customer', customerProductRoutes);
app.use('/api/admin/sales', saleRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/coupon', couponRoutes);
app.use('/api/addresses', addressRoutes);
app.use('/api/home', homeRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/reviews', reviewRoutes);
app.use('/api/wishlist', wishlistRoutes);
app.use('/api/admin', adminDashboardRoutes);
app.use('/api/shipping', shippingRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api', supportRoutes);
app.use('/api', (req, res) => {
    res.status(404).json({
        success: false,
        message: `Route not found: ${req.method} ${req.originalUrl}`,
    });
});
app.use(errorMiddleware);

module.exports = app;
