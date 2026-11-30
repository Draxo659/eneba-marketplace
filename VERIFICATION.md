# Assignment check

This is a handoff record for the local build. The separate conversation file contains the visible user and assistant messages.

| PDF item | Implementation | Verification at handoff |
| --- | --- | --- |
| Eneba-inspired responsive marketplace | Purple navigation and search, promotional banner, discount cards, original locally bundled pixel art | Inspected Chrome screenshots at 1366×850 and 390×844. Mobile had no horizontal overflow. |
| Catalog, filters and sorting | API-backed platform, region and maximum price filters, plus relevance, both price directions, title and savings sorts | Executed production SQL projections with combined filters and all four explicit sort orders. Production TypeScript build passed. |
| Homepage blocks with separate sources | Spotlight campaign, editorial selection and live discount calculation | Exercised all three production SQL projections and rendered all three blocks in the built UI. |
| Global search, partial names and typos | Shared catalog query from the header on every route | Tested “overdr” and “overdirve”. Chrome opened Neon Overdrive from the typo search. |
| Product and seller comparison | Three offers per seeded product, independent stock and prices | Verified all eight seed products have three sellers and viewed seller selection in Chrome. |
| Cart, simulated payment and digital delivery | Persistent cart, declined/approved simulator, owner receipt, one allocation per key | Eight SQL tests passed. Browser scenario exercised decline, approval, key delivery and receipt reload. |
| Authentication and own orders | Password hashing, expiring cookie sessions, Go authentication checks and owner-scoped SQL | Production SQL returned zero records for a different account. Browser flow used a test session transport. Real Go cookie/login/logout checks are written and still await native execution. |
| Reliable checkout | Server prices, stable request UUID, deterministic offer locking and a unique key constraint | Verified stale prices, replay, changed payload, failed multi-line carts, unchanged stock after a decline and duplicate-key rejection. A two-client last-key race test is included for native PostgreSQL. |
| GitHub repository and live free-tier URL | Git-ready sources, GitHub Actions and Render Free blueprint | Public repository and deployment have not been verified. |
| Full agent history | Separate Markdown copy of visible messages in this implementation thread | Native thread export returned an error. The copy is maintained from the conversation and kept separate from this review. |

## Test boundaries

The local SQL checks used PGlite. The Chrome checks used the compiled React application, original artwork and production SQL with an in-process test transport. The transport supplied simulated account/session HTTP responses. It was temporary test infrastructure and is absent from the application. A native Go compiler and Docker CLI were unavailable in this environment, and the shell could not reach the package registries. The native integration suite, Docker build and deployed buying flow must still be run. The GitHub workflow includes the Go server and a native PostgreSQL service for the same browser scenario.

## Interview walkthrough

1. Show that the cheapest seller can change when its last key sells. A card reads the same stock-aware view as product detail.
2. Add an offer and inspect the request shape in `frontend/src/cart.ts`. The price is the buyer’s expected unit price, the UUID identifies this attempt, and account identity travels in the HttpOnly cookie.
3. Open `backend/orders.go` and `backend/migrations/003_checkout.sql`. Explain how a lost response, a stale price and two buyers for one key are three different cases. Replay handles the first, quote comparison handles the second, and a row lock plus the unique key allocation handles the third.
4. Open `order_items` in the schema. A sale stores the original price, title and seller. A future offer edit cannot rewrite that receipt.
5. Open the order detail query. It constrains both the receipt ID and authenticated buyer ID before returning any key.
6. Show the difference between a database constraint test and the native concurrency test. Only a multi-connection run can exercise the lock wait between two buyers.
