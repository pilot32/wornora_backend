const swaggerJsdoc = require('swagger-jsdoc');

const operation = (summary, secured = false, tags = []) => ({
    tags,
    summary,
    ...(secured ? { security: [{ bearerAuth: [] }] } : {}),
    responses: {
        200: { description: 'Request completed successfully' },
        400: { description: 'Validation error' },
        401: { description: 'Authentication required' },
        500: { description: 'Internal server error' }
    }
});

const addPaths = (paths, prefix, routes, secured, tag) => {
    routes.forEach(({ path, methods, summary, secured: routeSecured }) => {
        const fullPath = `${prefix}${path}`.replace(/:([A-Za-z]+)/g, '{$1}');
        paths[fullPath] ||= {};
        methods.forEach((method) => {
            paths[fullPath][method] = operation(
                summary,
                routeSecured ?? secured,
                [tag]
            );
        });
    });
};

const paths = {};

addPaths(paths, '/api/auth', [
    { path: '/request-otp', methods: ['post'], summary: 'Send an email verification code for sign-in or registration' },
    { path: '/verify-otp', methods: ['post'], summary: 'Verify the email OTP and issue a JWT token' },
    { path: '/profile', methods: ['get', 'patch'], summary: 'Get or update the current user profile', secured: true },
    { path: '/test-admin', methods: ['post'], summary: 'Check admin access', secured: true }
], false, 'Authentication');

addPaths(paths, '/api/categories', [
    { path: '/', methods: ['get', 'post'], summary: 'List or create categories' },
    { path: '/:id', methods: ['get', 'patch', 'delete'], summary: 'Get, update, or delete a category' },
    { path: '/:id/status', methods: ['patch'], summary: 'Update category status' }
], true, 'Categories');

addPaths(paths, '/api/subcategories', [
    { path: '/', methods: ['get'], summary: 'List subcategories (Admin)', secured: true },
    { path: '/', methods: ['post'], summary: 'Create a subcategory', secured: true },
    { path: '/:id', methods: ['get'], summary: 'Get a subcategory (Admin)', secured: true },
    { path: '/:id', methods: ['patch', 'delete'], summary: 'Update or delete a subcategory', secured: true },
    { path: '/:id/status', methods: ['patch'], summary: 'Update subcategory status', secured: true }
], true, 'Subcategories');

addPaths(paths, '/api/products', [
    { path: '/', methods: ['get'], summary: 'List products (Admin)', secured: true },
    { path: '/', methods: ['post'], summary: 'Create a product' },
    { path: '/:id', methods: ['get'], summary: 'Get a product (Admin)', secured: true },
    { path: '/:id', methods: ['patch', 'delete'], summary: 'Update or delete a product' },
    { path: '/:id/status', methods: ['patch'], summary: 'Update product status' },
    { path: '/:id/featured', methods: ['patch'], summary: 'Update product featured status' },
    { path: '/upload', methods: ['post'], summary: 'Upload a product image' }
], true, 'Products');

addPaths(paths, '/api/customer', [
    { path: '/categories', methods: ['get'], summary: 'List active storefront categories' },
    { path: '/subcategories', methods: ['get'], summary: 'List active storefront subcategories' },
    { path: '/coupons', methods: ['get'], summary: 'List active storefront coupons' },
    { path: '/coupons/validate', methods: ['post'], summary: 'Preview and validate a coupon against a cart subtotal' },
    { path: '/products', methods: ['get'], summary: 'List customer products' },
    { path: '/products/featured', methods: ['get'], summary: 'List featured products' },
    { path: '/products/new-arrivals', methods: ['get'], summary: 'List new arrivals' },
    { path: '/products/:id', methods: ['get'], summary: 'Get a customer product' }
], false, 'Customer products');

addPaths(paths, '/api/cart', [
    { path: '/', methods: ['get', 'delete'], summary: 'Get or clear the cart' },
    { path: '/add', methods: ['post'], summary: 'Add a product to the cart' },
    { path: '/apply-coupon', methods: ['post'], summary: 'Apply a coupon to the cart' },
    { path: '/coupon', methods: ['delete'], summary: 'Remove the cart coupon' },
    { path: '/:productId', methods: ['patch', 'delete'], summary: 'Update or remove a cart item' }
], true, 'Cart');

addPaths(paths, '/api/coupon', [
    { path: '/', methods: ['get', 'post'], summary: 'List or create coupons' },
    { path: '/:id', methods: ['get', 'patch', 'delete'], summary: 'Get, update, or delete a coupon' },
    { path: '/:id/status', methods: ['patch'], summary: 'Update coupon status' }
], true, 'Coupons');

addPaths(paths, '/api/addresses', [
    { path: '/', methods: ['get', 'post'], summary: 'List or create addresses' },
    { path: '/default', methods: ['get'], summary: 'Get the default address' },
    { path: '/:id', methods: ['get', 'patch', 'delete'], summary: 'Get, update, or delete an address' },
    { path: '/:id/default', methods: ['patch'], summary: 'Set the default address' }
], true, 'Addresses');

addPaths(paths, '/api/home', [
    { path: '/hero-slides', methods: ['get'], summary: 'List hero slides' },
    { path: '/hero-slides', methods: ['post'], summary: 'Create a hero slide', secured: true },
    { path: '/hero-slides/:id', methods: ['patch', 'delete'], summary: 'Update or delete a hero slide', secured: true },
    { path: '/hero-slides/:id/status', methods: ['patch'], summary: 'Update hero slide status', secured: true },
    { path: '/auth-slides', methods: ['get'], summary: 'List active Login and Sign Up slides' },
    { path: '/auth-slides/manage', methods: ['get'], summary: 'List all Login and Sign Up slides', secured: true },
    { path: '/auth-slides', methods: ['post'], summary: 'Create a Login and Sign Up slide', secured: true },
    { path: '/auth-slides/:id', methods: ['patch', 'delete'], summary: 'Update or delete a Login and Sign Up slide', secured: true },
    { path: '/auth-slides/:id/status', methods: ['patch'], summary: 'Update Login and Sign Up slide status', secured: true },
    { path: '/promo-banners', methods: ['get'], summary: 'List promo banners' },
    { path: '/promo-banners', methods: ['post'], summary: 'Create a promo banner', secured: true },
    { path: '/promo-banners/:id', methods: ['patch', 'delete'], summary: 'Update or delete a promo banner', secured: true },
    { path: '/promo-banners/:id/status', methods: ['patch'], summary: 'Update promo banner status', secured: true },
    { path: '/category-tiles', methods: ['get'], summary: 'List category tiles' },
    { path: '/category-tiles', methods: ['post'], summary: 'Create a category tile', secured: true },
    { path: '/category-tiles/:id', methods: ['patch', 'delete'], summary: 'Update or delete a category tile', secured: true },
    { path: '/category-tiles/:id/status', methods: ['patch'], summary: 'Update category tile status', secured: true }
], false, 'Home content');

addPaths(paths, '/api/orders', [
    { path: '/', methods: ['get', 'post'], summary: 'List or create orders' },
    { path: '/track', methods: ['post'], summary: 'Publicly track an order with order number and contact', secured: false },
    { path: '/returns/me', methods: ['get'], summary: 'List the current user return requests' },
    { path: '/me', methods: ['get'], summary: 'List the current user orders' },
    { path: '/:id', methods: ['get'], summary: 'Get an order' },
    { path: '/:id/status', methods: ['patch'], summary: 'Update order status' },
    { path: '/:id/payment-status', methods: ['patch'], summary: 'Update order payment status (Admin)' },
    { path: '/:id/returns', methods: ['post'], summary: 'Submit a return or exchange request for a delivered order' },
    { path: '/:id/cancel', methods: ['patch'], summary: 'Cancel an order' }
], true, 'Orders');

addPaths(paths, '/api/reviews', [
    { path: '/product/:productId', methods: ['get'], summary: 'List product reviews' },
    { path: '/me', methods: ['get'], summary: 'List the current user reviews', secured: true },
    { path: '/eligibility/:productId', methods: ['get'], summary: 'Check review eligibility for a product', secured: true },
    { path: '/', methods: ['post'], summary: 'Create a review', secured: true },
    { path: '/:id', methods: ['patch', 'delete'], summary: 'Update or delete a review', secured: true }
], false, 'Reviews');

addPaths(paths, '/api/wishlist', [
    { path: '/', methods: ['get', 'post', 'delete'], summary: 'Get, add to, or clear the wishlist' },
    { path: '/check/:productId', methods: ['get'], summary: 'Check a product in the wishlist' },
    { path: '/:productId', methods: ['delete'], summary: 'Remove a product from the wishlist' }
], true, 'Wishlist');

addPaths(paths, '/api/shipping', [
    { path: '/quote', methods: ['post'], summary: 'Get a shipping quote for the current cart' }
], true, 'Shipping');

addPaths(paths, '/api/payments', [
    { path: '/razorpay/order', methods: ['post'], summary: 'Create a Razorpay payment order' },
    { path: '/razorpay/verify', methods: ['post'], summary: 'Verify a Razorpay payment and place the order' },
    { path: '/razorpay/cancel', methods: ['post'], summary: 'Cancel an abandoned or failed pending Razorpay payment order' }
], true, 'Payments');

addPaths(paths, '/api/admin', [
    { path: '/dashboard', methods: ['get'], summary: 'Get admin dashboard analytics' },
    { path: '/customers', methods: ['get'], summary: 'List customers for admin' },
    { path: '/customers/:id', methods: ['get'], summary: 'Get customer details and orders' },
    { path: '/customers/:id/status', methods: ['patch'], summary: 'Block or unblock a customer' },
    { path: '/reviews', methods: ['get'], summary: 'List all product reviews for moderation' },
    { path: '/reviews/:id/status', methods: ['patch'], summary: 'Show or hide a review' },
    { path: '/reviews/:id', methods: ['delete'], summary: 'Delete a review' },
    { path: '/inventory/low-stock', methods: ['get'], summary: 'List low-stock and out-of-stock products' },
    { path: '/inventory/:productId/stock', methods: ['patch'], summary: 'Update product stock quantity' },
    { path: '/inventory/:productId/history', methods: ['get'], summary: 'Get stock adjustment history for a product' },
    { path: '/returns', methods: ['get'], summary: 'List customer return requests' },
    { path: '/returns/:id/status', methods: ['patch'], summary: 'Approve, reject, receive, or refund a return request' },
    { path: '/inquiries', methods: ['get'], summary: 'List customer contact inquiries' },
    { path: '/inquiries/:id', methods: ['patch'], summary: 'Update inquiry status and internal note' },
    { path: '/newsletter', methods: ['get'], summary: 'List newsletter subscribers' },
    { path: '/audit-logs', methods: ['get'], summary: 'List admin audit logs' }
], true, 'Admin');

addPaths(paths, '/api', [
    { path: '/contact', methods: ['post'], summary: 'Submit a customer contact inquiry' },
    { path: '/newsletter/subscribe', methods: ['post'], summary: 'Subscribe to the Wornora newsletter' },
    { path: '/newsletter/unsubscribe', methods: ['post'], summary: 'Unsubscribe from the Wornora newsletter' }
], false, 'Support & Newsletter');

const swaggerSpec = swaggerJsdoc({
    definition: {
        openapi: '3.0.3',
        info: {
            title: 'E-commerce API',
            version: '1.0.0',
            description: 'API documentation for the e-commerce backend.'
        },
        servers: [{
            url: `http://localhost:${process.env.PORT || 5001}`,
            description: 'Local development server'
        }],
        components: {
            securitySchemes: {
                bearerAuth: {
                    type: 'http',
                    scheme: 'bearer',
                    bearerFormat: 'JWT'
                }
            }
        },
        paths
    },
    apis: []
});

module.exports = swaggerSpec;
