# Running and testing Wornora

## Google sign-in and size stock

Create a Google OAuth **Web application** client and add the exact frontend
origins used for development and deployment to Authorized JavaScript origins.
Set its public client ID as `GOOGLE_CLIENT_ID` in the backend environment and
`VITE_GOOGLE_CLIENT_ID` in the frontend environment, then restart or rebuild both.
The popup button does not need a client secret. Admin accounts continue to use
email OTP. The Google route accepts verified Gmail or Workspace email claims
and ties returning sign-ins to Google's account identifier.

In Admin → Products, select **Allocate existing stock by size** on a sized
product and enter the actual on-hand count for each size. The total is derived
from these counts. Products without allocations keep their existing shared
stock. Keep discontinued size rows at zero so previously placed orders can
return inventory to those rows.

Updated 26 December 2026.

## Current status

Ready for local functional testing with Razorpay test-mode keys and simulated shipping. This is not approval for real-money production orders.

Verified on this machine:

- Atlas connection, ping and replica-set transaction support.
- `/api/health` and `/api/ready`: HTTP 200, database connected.
- Real catalogue: 11 products returned by the API and visible in the browser.
- 171 unit/API tests across 22 suites passed.
- Three isolated MongoDB integration tests passed: checkout-index migration, customer/admin OTP and COD order flow, concurrent/repeated payment verification.
- Frontend build passed; lint has zero errors and 22 existing warnings.
- Browser: outage message, successful Try Again recovery after backend restart, and a 390px mobile catalogue check without horizontal overflow.

## Why the backend did not start

The initial sandbox attempt could not resolve Atlas DNS. Outside the sandbox, the driver's underlying connection error was `UNABLE_TO_VERIFY_LEAF_SIGNATURE` on each Atlas server. Its top-level message misleadingly suggested checking the Atlas IP access list.

Using Node's system CA store resolved the certificate trust failure. TLS verification remains enabled. `npm start`, `npm run dev` and database scripts now use `node --use-system-ca`. The verified runtime is Node 22.20.0; use a Node version supporting that flag. If another environment uses a private CA that is not in the OS store, configure `NODE_EXTRA_CA_CERTS` with the trusted CA file. Do not disable certificate validation.

The server now listens as soon as MongoDB is connected; optional email-provider diagnostics no longer delay HTTP startup. Database failures produce actionable messages without printing connection credentials.

## Commands

From `X:\internship\backend`:

```powershell
npm run diagnose:db
npm start
```

From `X:\internship\frontend\eCommerce-Admin` in a second terminal:

```powershell
npm run dev -- --host 127.0.0.1 --strictPort
```

Open `http://127.0.0.1:5173`. The frontend proxies `/api` to `http://127.0.0.1:5001` by default. If the backend uses a different port, set `BACKEND_URL` in the frontend's local environment before starting Vite. If you change the frontend origin, include it in the backend's `CORS_ORIGIN` setting.

The existing `.env` configuration is preserved. Razorpay is configured with test keys. Brevo's account connectivity check passed; actual email delivery has not been exercised in this task. Cloudinary credentials are configured; uploads were not tested. Admin access uses existing database roles because `ADMIN_EMAILS` is empty. Admin order alert recipients also need configuration if those notifications are to be tested.

## Automated tests

```powershell
npm test                  # unit/API tests, then isolated integration tests
npm run test:unit          # no real application database writes
npm run test:integration   # starts and stops its own local MongoDB replica set
```

The integration runner uses the installed MongoDB Server binary, automatically discovered under Program Files on Windows, or `mongod` on PATH elsewhere. Set `MONGOD_BINARY` if necessary. No new dependency was installed. MongoDB 8.2 was available on this machine.

Each run gets a fresh data directory and loopback port. The runner initializes a single-node replica set, supplies a separate `MONGO_TEST_URI`, generates test-only secrets, uses console email and mock shipping, and stops its MongoDB child when finished. It never selects the application Atlas database. Test data/logs remain under ignored `.local-data/integration-*` directories for troubleshooting.

The standalone database-writing Jest suite refuses a missing test URI and requires a named database distinct from the application URI. Prefer the managed integration command rather than manually choosing a database.

## Checkout fixes and migration

Repeated matching verification now returns the already-paid order only after the existing ownership, gateway order ID and signature checks. A different payment, invalid signature or refunded payment is rejected. A concurrent transaction that finds payment already completed returns success without decrementing stock, clearing the cart or sending another order notification. The real-database test issues concurrent requests and a subsequent retry, and checks stock is decremented once.

A second bug was found with the old compound sparse unique index: because `userId` was always present, orders without `checkoutRequestId` could collide. The replacement unique index applies only to string checkout keys.

```powershell
npm run migrate:checkout-index
```

This migration was tested locally and applied successfully to the configured Atlas database. Run it once on other existing environments when deploying these changes. It creates `unique_checkout_request` before dropping the recognized obsolete index, keeps keyed requests unique, and changes no order documents. It is safe to rerun. It refuses to drop an unexpected index definition. Do not use a blanket `syncIndexes()` operation for this migration.

## Remaining functionality and verification

| Area | Current limit / next work |
| --- | --- |
| Payment recovery | No gateway webhook/status-reconciliation flow. Review delayed success, browser closure, failed verification responses and cancellation races before real-money use. |
| Shipping | Only the mock provider is implemented. Real serviceability, shipment booking, labels, courier tracking and delivery events need an integration. |
| Refund execution | Returns can record a processed refund, but the current path does not execute a Razorpay refund. Gateway refund execution/reconciliation and COD refund handling remain work. |
| Product variants | Sizes/colours exist as attributes; stock is at product level. Variant SKU, per-size/per-colour inventory and colour-specific images remain incomplete. |
| Notifications | Account connectivity is verified, not actual OTP/order delivery. Configure admin recipients and test customer/admin delivery. |
| Release QA | Complete browser checkout with Razorpay test mode, upload tests, role-specific admin flows, and the chosen staging host's HTTPS/CORS/API/deep links. |

The new error states distinguish an API outage from a successful empty catalogue and allow retrying. They do not fabricate sample products during a backend outage.

No real payments or outgoing test emails were initiated. Automated payment tests use locally generated test signatures and a real isolated database; they do not prove hosted Razorpay checkout works end to end. The current source changes are local and have not been deployed.
