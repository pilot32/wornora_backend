const { priceSelection, priceCart, storefrontPricing } = require('../modules/sales/sale-pricing');

const ring = {
    _id: 'ring', categoryId: { _id: 'jewellery' }, isActive: true, price: 1200, discountedPrice: 900,
    variants: [{ size: 'M', color: 'Gold', price: 1100, stock: 1 }, { size: 'L', color: 'Gold', stock: 0 }],
};
const shop = { _id: 'shop', scope: 'SHOP', discountType: 'PERCENT', discountValue: 20, allowCoupons: false };
const jewellery = { _id: 'jewellery-sale', scope: 'CATEGORIES', categoryIds: ['jewellery'], discountType: 'FIXED', discountValue: 220, allowCoupons: true };

test('uses the lowest individual discount and breaks campaign price ties in favor of coupon eligibility', () => {
    expect(priceSelection(ring, 'M', 'Gold', [shop, jewellery])).toMatchObject({
        price: 880, originalPrice: 1100, sale: { id: 'jewellery-sale', allowCoupons: true },
    });
    expect(priceSelection(ring, 'L', 'Gold', [shop, jewellery])).toMatchObject({ price: 900, sale: null });
    expect(storefrontPricing(ring, [shop]).price).toBe(880);
});

test('respects exclusions, skips invalid fixed discounts, and uses paise in mixed carts', () => {
    const excluded = { ...shop, excludedProductIds: ['ring'] };
    const tooLarge = { ...jewellery, discountValue: 1100 };
    expect(priceSelection(ring, 'M', 'Gold', [excluded, tooLarge])).toMatchObject({ price: 1100, sale: null });
    const top = { _id: 'top', isActive: true, price: 1000.35 };
    const pricing = priceCart({ items: [
        { productId: ring, selectedSize: 'M', selectedColor: 'Gold', quantity: 2 },
        { productId: top, quantity: 1 },
    ] }, [{ ...shop, scope: 'PRODUCTS', productIds: ['ring'] }]);
    expect(pricing).toMatchObject({ subtotal: 2760.35, couponSubtotal: 1000.35 });
});
