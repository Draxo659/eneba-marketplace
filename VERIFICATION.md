# Assignment check

[![Marketplace checks](https://github.com/Draxo659/eneba-marketplace/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/Draxo659/eneba-marketplace/actions/workflows/test.yml)

The table records local verification and the checks that run on GitHub. The linked run for each commit reports its result. The downloadable bundle keeps the visible user and assistant conversation in a separate Markdown file.

| PDF item | Implementation | Verification at handoff |
| --- | --- | --- |
| Eneba-inspired responsive marketplace | Purple navigation and search, promotional banner, discount cards, original locally bundled pixel art | Inspected Chrome screenshots at 1366×850 and 390×844. Mobile had no horizontal overflow. |
| Catalog, filters and sorting | API-backed platform, region and maximum price filters, plus relevance, both price directions, title and savings sorts | Executed production SQL projections with combined filters and all four explicit sort orders. Production TypeScript build passed. |
| Homepage blocks with separate sources | Spotlight campaign, editorial selection and live discount calculation | Exercised all three production SQL projections and rendered all three blocks in the built UI. |
| Global search, partial names and typos | Shared catalog query from the header on every route | Tested “overdr” and “overdirve”. Chrome opened Neon Overdrive from the typo search. |
| Product and seller comparison | Three offers per seeded product, independent stock and prices | Verified all eight seed products have three sellers and viewed seller selection in Chrome. |
| Cart, simulated payment and digital delivery | Persistent cart, declined/approved simulator, owner receipt, one allocation per key | Eight SQL tests passed. Browser scenario exercised decline, approval, key delivery and receipt reload. |
| Authentication and own orders | Password hashing, expiring cookie sessions, Go authentication checks and owner-scoped SQL | The native Go HTTP suite passed against PostgreSQL 16. A guest receives 401, a second buyer receives 404 for the first buyer’s receipt and sees an empty history, and logout invalidates the session. |
| Reliable checkout | Server prices, stable request UUID, deterministic offer locking and a unique key constraint | Verified stale prices, replay, changed payload, failed multi-line carts, unchanged stock after a decline and duplicate-key rejection. In native CI, two authenticated clients competed for one remaining key. One received HTTP 200 and the other HTTP 409. |
| GitHub repository and live free-tier URL | GitHub Actions, Vercel Go configuration and Neon PostgreSQL setup | The public [GitHub repository](https://github.com/Draxo659/eneba-marketplace) contains the source. [Arcade Relay](https://eneba-marketplace-seven.vercel.app) passed the [public Chromium checkout test](https://github.com/Draxo659/eneba-marketplace/actions/runs/46459283218). |
| Full agent history | Separate Markdown copy of visible messages in this implementation thread | Native thread export returned an error. The copy is maintained from the conversation and kept separate from this review. |

## Test boundaries

Local SQL tests used PGlite. The first local Chrome test used an in-process HTTP test transport. GitHub CI runs the Go HTTP suite with the race detector against a real PostgreSQL 16 service, including concurrent purchases, and runs all eight SQL tests.

The browser job builds the deployment Dockerfile, starts the container, waits for its health check, and drives Chromium through registration, a declined payment, successful checkout, key retrieval, history and logout. A green **Marketplace checks** run means this journey passed against the real service inside CI. That run and public-URL verification are distinct: the latter also exercises the hosting provider, HTTPS and production cookie settings.


## Public deployment verification

The HTTPS production test starts with an anonymous browser at the published domain. It opens a product through a typo search, selects an offer, registers a fresh buyer and checks that the session cookie is Secure and HttpOnly. It declines the first payment, approves the second, reads the delivered demo key, reloads, and reopens the paid receipt from order history to confirm the same key. Signing out protects the history again. The test consumes one demo key and does not print its value.

[Production storefront](https://eneba-marketplace-seven.vercel.app) · [Chromium test on the public URL](https://github.com/Draxo659/eneba-marketplace/actions/runs/46459283218)

## Interview walkthrough

1. Show that the cheapest seller can change when its last key sells. A card reads the same stock-aware view as product detail.
2. Add an offer and inspect the request shape in `frontend/src/cart.ts`. The price is the buyer’s expected unit price, the UUID identifies this attempt, and account identity travels in the HttpOnly cookie.
3. Open `backend/orders.go` and `backend/migrations/003_checkout.sql`. Explain how a lost response, a stale price and two buyers for one key are three different cases. Replay handles the first, quote comparison handles the second, and a row lock plus the unique key allocation handles the third.
4. Open `order_items` in the schema. A sale stores the original price, title and seller. A future offer edit cannot rewrite that receipt.
5. Open the order detail query. It constrains both the receipt ID and authenticated buyer ID before returning any key.
6. Show the difference between a database constraint test and the native concurrency test. Only a multi-connection run can exercise the lock wait between two buyers.
