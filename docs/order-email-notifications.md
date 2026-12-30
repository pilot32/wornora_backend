# Order Email Notifications

Order emails are best-effort notifications. Creating an order, changing an order status, updating tracking details, and cancelling an order still succeed if email delivery is unavailable.

All OTP, customer, and admin notification emails use the shared responsive Wornora HTML layout. Individual notifications provide their own message content, while the shared sender adds the branded header, preheader, and footer.

## Events

- A customer receives an order confirmation after a COD order or verified Razorpay order is placed.
- The configured admin address(es) (`ADMIN_ORDER_EMAIL`, falling back to `ADMIN_EMAILS`) receive a new-order alert with customer details, shipping address, itemized list, and admin deep link.
- A customer receives a shipping/status update email when an admin changes the order status or adds/updates tracking number or tracking URL.
- Both the customer and configured admin address(es) receive an update when a customer cancels an eligible order.

## Environment configuration

Configure these values in the Render backend service. Never put API keys in Vercel or the frontend project.

```env
EMAIL_PROVIDER=brevo
BREVO_API_KEY=xkeysib_your_brevo_api_key
EMAIL_FROM="Wornora <orders@your-verified-domain.com>"
ADMIN_ORDER_EMAIL=admin@yourdomain.com
FRONTEND_URL=https://test.wornora.com
```

`EMAIL_FROM` must use a sender/domain verified with Brevo (or Resend if `EMAIL_PROVIDER=resend` with `EMAIL_API_KEY`). `ADMIN_ORDER_EMAIL` accepts one or more comma-separated email addresses and falls back to `ADMIN_EMAILS` when omitted. `FRONTEND_URL` is optional; when present, admin emails include a direct link to `/admin/orders/:id` and customer emails link to `/profile?tab=orders`.

For local development only, use `EMAIL_PROVIDER=console`. It logs notification subjects to the backend terminal instead of sending an email.
