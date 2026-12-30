const { createHash } = require('node:crypto');
const { activeSales, priceCart, paise } = require('./sale-pricing');
const { validateCouponForCartService } = require('../coupons/coupon.service');
const ApiError = require('../../utils/apiError');

const PRICE_CHANGED = 'Prices or discounts changed. Review your updated total before placing the order.';

function validateSaleCoupon(code, pricing, now, userId) {
    if (pricing.subtotal > 0 && pricing.couponSubtotal === 0) {
        throw new ApiError(400, 'This coupon cannot be used on the sale items in your cart.');
    }
    return validateCouponForCartService(code, pricing.couponSubtotal, now, userId);
}

async function getCheckoutPricing(cart, userId, expectedPricingKey) {
    const now = new Date();
    const pricing = priceCart(cart, await activeSales(now));
    const coupon = cart?.appliedCoupon;
    let couponResult = null;
    if (coupon) {
        try {
            couponResult = await validateSaleCoupon(coupon, pricing, now, userId);
        } catch (error) {
            if (expectedPricingKey && [400, 404].includes(error.statusCode)) throw new ApiError(409, PRICE_CHANGED);
            throw error;
        }
    }
    return { ...pricing, couponResult, discount: couponResult?.discount || 0 };
}

function checkoutTotals(cart, pricing, deliveryCharge) {
    const items = (cart?.items || []).map((item, index) => [
        String(item.productId?._id ?? item.productId ?? ''),
        item.selectedSize || '', item.selectedColor || '', item.quantity,
        paise(pricing.lines[index].price),
    ]);
    const pricingKey = createHash('sha256').update(JSON.stringify([
        items, cart?.appliedCoupon ?? null, paise(pricing.discount), paise(deliveryCharge),
    ])).digest('hex');
    return {
        pricingKey,
        itemPrices: items.map(([_id, selectedSize, selectedColor, quantity], index) => {
            const { price, originalPrice, sale } = pricing.lines[index];
            return { _id, selectedSize, selectedColor, quantity, price, originalPrice, sale };
        }),
        subtotal: pricing.subtotal,
        discount: pricing.discount,
        grandTotal: Math.max(paise(pricing.subtotal) - paise(pricing.discount) + paise(deliveryCharge), 0) / 100,
    };
}

module.exports = { getCheckoutPricing, checkoutTotals, validateSaleCoupon, PRICE_CHANGED };
