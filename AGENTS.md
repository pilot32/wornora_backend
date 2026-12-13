# Wornora Backend Project Instructions

## Project Context

Wornora is an ecommerce platform focused on women's clothing and handcrafted jewelry.

The backend is built with:

- Node.js
- Express
- MongoDB
- Razorpay
- Cloudinary

The backend and frontend may evolve independently. Backend work must not unintentionally alter frontend behavior or API contracts.

## E-commerce Advisor Skill

Use the `wornora-ecommerce-advisor` skill when discussing or changing:

- pricing
- GST/tax
- discounts
- coupons
- payment-method discounts
- COD charges
- shipping charges
- returns/refunds
- order pricing
- inventory
- product variants
- cart pricing
- promotions
- payment failures
- partial refunds
- order cancellation
- admin controls
- customer-facing pricing
- accounting-related data requirements
- scalability and extensibility

Before implementation, reason through business rules, industry patterns, edge cases, database impact, API impact, frontend impact, and migration/backward-compatibility concerns.

## Backend Change Policy

Preserve existing architecture and API contracts unless the task explicitly requires changing them.

Prefer incremental changes over rewrites. Identify affected routes, controllers, services, models, validations, and tests before changing shared behavior.

Do not change pricing, payment, order, inventory, coupon, shipping, or refund behavior without considering historical order snapshots, idempotency, payment gateway retries, and accounting/reporting needs.
