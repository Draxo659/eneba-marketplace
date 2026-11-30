# Arcade Relay

An Eneba-inspired marketplace for fictional digital games, built with React, TypeScript, Go and PostgreSQL. Browse games, compare three sellers, pay with a simulator, and retrieve the purchased demo keys from your account.

## Run locally with Docker

Install Docker with Compose v2 and run these commands from the project root. The first command generates a local database password in the ignored `.env` file and refuses to overwrite an existing one. Node is only needed for that convenience command. You can also copy `.env.example` and set a fresh, random hexadecimal value yourself.

```sh
node -e "require('node:fs').writeFileSync('.env','POSTGRES_PASSWORD='+require('node:crypto').randomBytes(32).toString('hex')+'\n',{flag:'wx'})"
docker compose up --build
```

Open [the local storefront](http://localhost:8080). PostgreSQL data lives in the Compose volume `arcade-pg`. Use `docker compose stop` to stop the services and `docker compose up -d` to start them again. The database port is internal. The storefront is bound to the local machine.

## Development without Docker

Use PostgreSQL 16 with the `pg_trgm` extension available, Go 1.25 or newer, and Node 22.12+ or 24. Create an empty database owned by the application role. The role must be able to create tables and enable `pg_trgm`, or an administrator can enable the extension first.

1. In the API terminal, set `DATABASE_URL` to your PostgreSQL connection URL and `COOKIE_SECURE=false` for local HTTP. In PowerShell use `$env:NAME = 'value'`. Put real connection details only in your private environment.
2. Run `cd backend`, `go mod download`, then `go run .`. The server applies pending migrations before listening.
3. In another terminal, run `cd frontend`, `npm ci`, then `npm run dev`. Open the address Vite prints. Vite proxies `/api` to port 8080.
4. To test the production UI locally, run `npm run build` in `frontend`. A Go server started from `backend` serves that build at port 8080.

| Variable | Used by | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Go | Required PostgreSQL URL. Use the provider’s connection settings in deployment. |
| `PORT` | Go | HTTP port. Defaults to 8080. |
| `STATIC_DIR` | Go | Built frontend directory. Defaults to `../frontend/dist`; the image sets `/app/public`. |
| `COOKIE_SECURE` | Go | Secure cookies by default. Set to `false` on local HTTP only. |
| `POSTGRES_PASSWORD` | Compose | Required local database password. Generate a hex value to keep the connection URL well formed. |
| `TEST_DATABASE_URL` | Go integration suite | Dedicated test database. Tests create and drop their own uniquely named schema. |

The frontend has no API key or build-time secret. Requests go to the same origin.

## Try the buying flow

1. From Discover, use the header search for **overdirve**. Open **Neon Overdrive**, compare the sellers, and add a specific offer.
2. Open the cart and change the quantity. Sign in or create a demo account when prompted. Registration takes you back to checkout with the same cart.
3. Choose **Decline payment**. The cart remains available and the failed attempt appears in your history without keys.
4. Choose **Approve payment**. Open the receipt, copy a demo key, refresh the page, and find the same receipt under **My orders**.
5. Sign out. Order history requires authentication again. Demo keys cannot activate a real game.

## Code walkthrough

**Start with a single purchase.** `frontend/src/cart.ts` stores the chosen offer, quantity, displayed unit price and request UUID in the browser. `account.tsx` submits that intent. The client price records what the buyer agreed to pay. PostgreSQL supplies the amount used for the receipt.

**Follow the request.** `backend/orders.go` resolves the account from the session cookie, validates the UUID and quantities, rejects duplicate offers, sorts lines by offer ID, and calls `buy`. The authenticated account ID comes from the session. Neither a supplied buyer ID nor a supplied total is accepted.

**Read the transaction.** `backend/migrations/003_checkout.sql` implements the purchase in one database statement.

1. Claim a unique `(user_id, request_id)` pair. A matching retry returns the stored outcome. Reusing the reference with different items or a different payment choice returns a conflict.
2. Lock each offer row in ascending ID order. Compare its current price to the quote and count unallocated inventory. Finish checking every line before allocating any keys.
3. On approval, snapshot each seller, title and unit price. Allocate one inventory row per purchased unit. The inventory key ID is the primary key of `order_items`, so even another writer cannot sell the same key twice.
4. Store the receipt total and outcome together. Declines, stale quotes and stock failures record zero charged and allocate zero keys. An unexpected database failure rolls the statement back. If the response is lost, the browser preserves the pending UUID and offers **Resume checkout**.

**Retrieve delivery.** `GET /api/orders/{id}` selects by both order ID and authenticated owner. A missing order and another person’s order both return 404. History and receipt responses use `Cache-Control: no-store`. The browser keeps cart data locally and fetches keys from the authenticated API.

**Explore the storefront.** `frontend/src/main.tsx` provides hash navigation, account state and the global search form. `storefront.tsx` renders homepage feeds, catalog results and seller offers. `api.ts` handles API errors, cancellation and loading. Hash routes support direct links and browser back without infrastructure routing rules.

## Content and search

| Homepage block | API | Source |
| --- | --- | --- |
| Spotlight | `GET /api/home/spotlight` | Editorial copy and featured product from `campaigns` |
| Staff picks | `GET /api/home/picks` | Curated positions in `staff_picks` |
| Best deals | `GET /api/home/deals` | Live stock and current lowest available price against each product’s list price |

Each block loads independently and can retry independently. The backend owns the block titles, banner copy, artwork references, rankings and prices. Shared product views keep prices consistent across the screens.

`GET /api/catalog` accepts `q`, `platform`, `region`, `max` (integer euro cents) and `sort` (relevance by default, `price`, `high`, `name`, or `deal`). `GET /api/facets` supplies the available platforms and regions. Exact names and literal fragments outrank approximate matches. Three-character or longer queries also use PostgreSQL trigram word similarity. Short queries still match literal fragments. Search is shared by the header and catalog. Sorting uses an allowlist of SQL fragments. User input is parameterized.

Despite the view name, a card is a normal SQL projection. `product_cards` chooses the cheapest **in-stock** seller when possible. Sold-out products remain browseable. Product detail returns every seller’s own price and stock.

## Migrations, seed and authentication

The server embeds the SQL files and applies unapplied filenames in sorted order. A transaction-scoped advisory lock serializes simultaneous startups. The `schema_migrations` table prevents reseeding sold inventory on redeployment. Add a new numbered migration for schema changes.

| File | Contents |
| --- | --- |
| `001_schema.sql` | Accounts, expiring sessions, products, sellers, offers, individual inventory keys, orders, key allocations and storefront views |
| `002_catalog.sql` | Eight fictional games, three sellers per game, twelve unique demo keys per offer, the spotlight and editorial picks |
| `003_checkout.sql` | Atomic purchase and replay behavior |

Passwords use a random per-account salt and PBKDF2-HMAC-SHA256 with 600,000 iterations. Login creates a random session token and stores its SHA-256 digest. The browser cookie is HttpOnly, SameSite=Lax and Secure in deployment. Logout revokes the session. Go’s cross-origin protection wraps the HTTP router. Two concurrent password derivations are allowed per server instance.

## Tests

```sh
cd frontend
npm ci
npm run build
cd ../tests
npm ci
npm test
cd ../backend
go vet ./...
go test -race -v ./...
```

Set `TEST_DATABASE_URL` **before** the Go test command to enable the native integration test. Without it, Go runs the input-validation tests and reports the HTTP/database suite as skipped. Use a disposable test database. CI starts its own PostgreSQL 16 service.

- The eight fast SQL tests run all production migrations in PGlite, a WebAssembly build of PostgreSQL. They cover seed integrity, retries, altered payloads, payment decline, failed multi-line carts, stale prices, buyer-scoped request IDs, typo matching and the unique allocation constraint. Single-connection PGlite cannot exercise native lock contention.
- `backend/server_test.go` uses the real HTTP server and native PostgreSQL. It tests a guest, two accounts, session invalidation, protected order detail and history, checkout, replays and two concurrent buyers racing for one remaining key. It applies migrations twice to test restart behavior.
- `tests/browser.mjs` drives Chromium through a purchase, a decline, receipt reload, history, sign-out, global search and responsive layout. Run against a disposable server because this test creates an account and consumes a demo key. The CI workflow installs Playwright and Chromium separately. For a local run, install Playwright in `tests` using `npm install --no-save --package-lock=false playwright@1.56.1`, run `npx playwright install chromium`, then `node browser.mjs`. Set `TEST_BASE_URL` to override the default `http://127.0.0.1:8080`.
- `.github/workflows/test.yml` builds the UI, runs the SQL tests and the Go race-enabled suite, then runs Chromium against the built Go server. A workflow file alone does not establish that CI passed.

## Deploy on Render Free

The root `Dockerfile` builds the UI and Go executable into one non-root runtime image. `render.yaml` requests a free Docker web service and free PostgreSQL instance. Render injects the internal database connection string and supplies HTTPS. No database credentials belong in GitHub.

1. Check the [Marketplace checks workflow](https://github.com/Draxo659/eneba-marketplace/actions/workflows/test.yml) on the commit you plan to deploy.
2. [Open the Render blueprint for this repository](https://render.com/deploy?repo=https://github.com/Draxo659/eneba-marketplace). Sign in, choose a workspace and confirm that the Docker web service and PostgreSQL database both show **Free**. Apply the blueprint. If Render reports a name collision, choose an available service name.
3. Open the exact public service URL shown by Render. Check `/api/health` for `{"ready":true}`. In a private browser window, complete the decline-then-approve walkthrough above and reopen the receipt.
4. Submit the actual GitHub URL, verified public URL and full conversation to the original registration email within the assignment’s seven-day window.

Render’s free web service can sleep after 15 minutes idle. The free PostgreSQL instance currently expires after 30 days. Allow for a cold start during review and check the database expiry against the interview date. [Render free-tier documentation](https://render.com/docs/free)

## Scope and limitations

- One Go service and one relational database keep the demo deployable and the checkout atomic. Homepage blocks are distinct backend handlers with independent sources within that database.
- One currency, simulated payments and fictional sellers keep testing reproducible. The store never requests card details. A real external payment provider would require a separate authorization/reservation flow and verified webhooks.
- Keys and receipts are readable by the database administrator. This is demo inventory. A commercial key store would need additional controls, audit and retention policies.
- Cart quantities are limited to ten per offer and thirty distinct offers. The cart is local to one browser. Clearing browser storage removes the pending checkout reference. A completed purchase remains in account history.
- The catalog is intentionally small and unpaginated. There is no seller portal, password reset, email verification or fulfillment outside the account receipt. Stock only changes on purchase or via a new migration.
- The conversation is a separate submission artifact. Credentials and authentication material do not belong in it. The application itself does not collect chat history.
