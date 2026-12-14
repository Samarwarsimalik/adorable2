# Harbor & Hearth

A standalone React/Vite storefront, account area and administration workspace, served by a Node/Express API with MongoDB/Mongoose. The shop and journal share a Tiptap editor. Media is stored in MongoDB and served from immutable image URLs. The app needs a MongoDB replica set and has no Docker, Redis or separate worker dependency.

## Windows setup

Install Node.js 22.12+ and open the project folder in PowerShell.

```powershell
npm ci
Copy-Item .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Paste the generated value into `OTP_SECRET` in `.env`. In Atlas, create a database user, allow your PC's public IP in Network Access, and put the Atlas connection string in `MONGO_URI`. Use a dedicated database such as `harbor_dev` in the URI. This is a new application schema. Avoid pointing it at the existing Studio Store database. Atlas provides the replica-set transactions required for checkout; a standalone `mongod` does not.

Set `ADMIN_EMAIL` and a unique `ADMIN_PASSWORD` with at least 12 characters. For local evaluation only, use `DEMO_NOTIFICATIONS=true` to display verification codes in the UI when testing. Then run:

```powershell
npm run seed
npm run build
npm start
```

Open [http://localhost:4000](http://localhost:4000) and sign in with the administrator. The seed adds sample products, a journal article, one delivered sample order, delivery rules and `WELCOME10`. It will not overwrite an existing admin password. For a fresh database without samples run `npm run seed -- --admin-only`, then add catalog, shipping zone and tax settings through the workspace. Clear the bootstrap credentials from environment configuration after the account exists.

For hot reload, use `npm run dev` in one terminal and `npm run client` in another. Open [http://localhost:5173](http://localhost:5173). In the default local configuration Stripe return URLs land on the built Express site at port 4000, so use the single-origin built URL for provider acceptance tests.

## Provider configuration

| Provider | Configuration |
| --- | --- |
| MongoDB Atlas | `MONGO_URI` with a replica-set connection, dedicated database, a database user and appropriately scoped network access. |
| Stripe | `STRIPE_SECRET_KEY` with a sandbox key and `STRIPE_WEBHOOK_SECRET` for the exact snapshot endpoint. |
| SMTP | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM`. Port 465 uses implicit TLS. With port 587 an upgrade to TLS is required. |
| SMS | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`. Use a messaging-enabled sender approved for the target destination. COD phone numbers use E.164. Enable COD both in Store settings and in the matching delivery zone. |
| Maps | The default display uses OpenStreetMap tiles. Set `MAP_TILE_URL` and `MAP_TILE_ATTRIBUTION` to your chosen provider. For address lookup set `REVERSE_GEOCODE_URL` to an HTTPS Nominatim-compatible endpoint and `REVERSE_GEOCODE_KEY` if it accepts a key query parameter. Use a provider suitable for live traffic. The lookup runs only after a signed-in customer confirms the pin. Manual entry works without lookup. |
| Image storage | No extra key is needed. MongoDB stores persistent JPG, PNG and WebP image blobs and metadata with a 5 MB upload limit. Size the database for the gallery and include media in backups. |

### Stripe sandbox

Forward signed snapshot events to `/api/webhooks/stripe`. For local forwarding:

```powershell
stripe listen --events checkout.session.completed,checkout.session.expired,refund.created,refund.updated,refund.failed --forward-to http://localhost:4000/api/webhooks/stripe
```

Save the listener's signing secret in `STRIPE_WEBHOOK_SECRET` and restart. For hosted staging use the signing secret of the hosted HTTPS endpoint. The Checkout page charges the final reviewed order total as one Stripe line; the app shows line items, discount, tax and delivery separately. A browser redirect never sets paid status. Signed events and server reconciliation validate the Stripe amount and currency. The admin refund action supports full order refunds after cancellation approval or received return. COD refunds are recorded with an already-completed external transfer reference.

## Use the app

- **Catalog** — A product is only public when Active. Manage collections, categories, per-variant SKU/price/compare-at price/stock, alt text, features, specifications, FAQs and related products. Inventory edits fail safely if the stock or product version changed during checkout.
- **Shared editor** — Use Visual for headings, paragraphs, formatting, links, lists, quotes, tables and code. Use HTML to edit or paste markup, then validate and return to Visual. Upload images in the media picker; click an inline image to replace it or change width, alignment, caption and alt text. Gallery order, featured images and social images are separate. Draft backup autosaves to MongoDB for 30 days; an autosave cannot publish a product or article. Supported markup is sanitized server-side. Layout-specific arbitrary styles and embeds are discarded.
- **Checkout** — Guests can save a bag; sign-in merges the guest bag into the account. Confirm the delivery pin, complete or edit your address, then review a server quote before payment. Zone matching uses the longest matching postcode prefix. The site stores the confirmed coordinates only with the order and, when selected, in the address book.
- **Account** — Edit profile and addresses, change or reset your password, use the wishlist, track orders and download PDF order invoices. Confirmed invoice PDFs include a price breakdown and payment state. They are commercial order records; local statutory tax invoice requirements depend on the seller and jurisdiction.
- **Workspace** — Admins manage all resources. Staff manage order fulfillment and see order metrics without authoring content, changing roles or issuing refunds. Editors manage articles and media. Admin controls enforce product publication and order transitions on the server. The activity panel shows product/stock/status changes. Customer requests are available subject to fulfillment state and return eligibility; this version handles full-order returns and refunds.
- **Journal** — Set scheduled time in the editor's local time zone. The public API and sitemap use the stored UTC instant, so visibility changes with the clock even with no dashboard or background worker open.

## Deploy

Build with `npm ci && npm run build`, start with `node server/index.js`, and inject secrets through the hosting provider. Set `NODE_ENV=production`, a real HTTPS `APP_ORIGIN`, and an Atlas network allow list for the host. Production disables development notification codes and requires a Stripe webhook secret if a Stripe key is present. The web process runs periodic email and payment reconciliation; use an always-running service for reliable delivery. The PDF, SMS, maps and Stripe services need separate provider acceptance checks before serving real customers. Configure real shipping/tax policy values in the workspace.

## Verification

```powershell
npm run build
npm test
```

To run replica-set integration tests, supply a **disposable MongoDB test server URI**. The suite creates a uniquely named database and drops that database when finished. Stripe and reverse geocoding use a local mock, and verification codes use explicit development mode. Port 4100 must be free.

```powershell
$env:MONGO_TEST_URI = "mongodb://127.0.0.1:27018/?replicaSet=rs0"
npm test
```

For Chromium UI coverage:

```powershell
npx playwright-core install chromium
$env:RUN_BROWSER_TEST = "1"
npm test
```

For a locally installed browser use `CHROMIUM_EXECUTABLE` to supply the executable path. Optional UI checks exercise the normal admin editor, media upload, Visual/HTML round trip, storefront rendering, browser geolocation and manual delivery fallback. See `VERIFICATION.md` for results from the delivery environment.

Photographs are development sample imagery from Unsplash. Replace sample item imagery before selling your own inventory.
