# Harbor & Hearth verification

The production Vite build completed. Vite reported nonfatal third-party module directive warnings. The production dependency audit reported zero vulnerabilities.

Eight automated tests passed using a disposable MongoDB replica set. The integration test included a Chromium UI run.

| Flow | Verified behavior |
| --- | --- |
| Admin editor and public product | Created a product using the normal editor, uploaded an inline image and a gallery image, switched Visual → HTML → Visual, published, reopened, and checked the public page. The H2, table, and inline image survived. Code rendered as formatted text. |
| Cart and checkout | Merged a guest bag at login through the API. Checked server quotes and discount calculations. In Chromium, exercised location allowed, location denied with manual entry, COD OTP verification, and persistence of the confirmed delivery pin. |
| Orders and stock | Checked stock reservations, release on expiry and cancellation, duplicate checkout protection, signed mock Stripe payment events, rejected invalid signatures, and repeated event handling. |
| Order servicing | Checked customer ownership, PDF invoice download, fulfillment and tracking updates, full-order return and refund processing with mock Stripe, and email enqueueing. |
| CMS and permissions | Checked staff and editor permissions, scheduled visibility after the stored deadline, sitemap and public structured data. |

Live Stripe Checkout and refunds, carrier delivery of Twilio SMS, SMTP delivery, production reverse geocoding, and hosted Atlas deployment still need verification with the store's provider accounts. The automated tests used mock Stripe and reverse geocoding, development OTP delivery, and a local replica set.
