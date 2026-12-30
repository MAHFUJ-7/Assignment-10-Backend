# Hemora API Server

Modular **Express 5 + MongoDB** REST API for **Hemora**, a community-powered blood donation platform. It powers authentication-aware donor search, donation request lifecycle management, funding records, role-based admin controls, dashboard statistics, and contact messages.

> Client application (Next.js 16 + Better Auth): see [`../client`](../client).

## Tech Stack

| Layer | Technology |
| --- | --- |
| Runtime | Node.js 20.19+ (ES modules) |
| Framework | Express 5 |
| Database | MongoDB (official `mongodb` driver) |
| Auth | JWT (RS/HS shared secret) issued by the Next.js client, verified per request against the live user record |
| Payments | Stripe Checkout + webhook, with built-in sandbox fallback when Stripe keys are absent |
| Security | CORS allow-list, in-memory write rate limiter, strict input validation, immediate blocked-user enforcement |

## Project Structure

```
server/
├── scripts/
│   └── smoke.mjs                  # End-to-end API smoke test (47 checks)
├── src/
│   ├── app.js                     # Express app wiring (CORS, JSON, webhook raw route, modules)
│   ├── server.js                  # Bootstrap, graceful shutdown
│   ├── config/
│   │   ├── env.js                 # Environment loader
│   │   └── db.js                  # Mongo connection + index creation
│   ├── middleware/
│   │   ├── auth.js                # verifyJWT + allowRoles
│   │   ├── rateLimit.js           # Write-request rate limiter
│   │   └── error.js               # notFound + central error handler
│   ├── modules/
│   │   ├── users/                 # Profile, admin user management
│   │   ├── donors/                # Public donor search
│   │   ├── requests/              # Donation request CRUD, donate, status flow
│   │   ├── funds/                 # Funding ledger, Stripe checkout, sandbox
│   │   ├── stats/                 # Admin/volunteer dashboard stats
│   │   └── contact/               # Contact form + admin inbox
│   └── utils/
│       ├── ApiError.js            # ApiError + asyncHandler
│       ├── constants.js           # Roles, statuses, blood groups
│       └── pagination.js          # Shared pagination helpers
├── render.yaml                    # Render deployment blueprint
└── .env.example
```

## Getting Started

```bash
npm install
cp .env.example .env   # fill in MONGODB_URI, DB_NAME, JWT_SECRET, CLIENT_URL, ...
npm run dev            # nodemon on http://localhost:5000
npm start              # production start
npm run smoke          # run the API smoke test (server must be running, DB reachable)
```

The API also expects the MongoDB database to be the same one used by the Better Auth client (`DB_NAME=hemora` by default).

### Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `PORT` | no | Server port (default `5000`) |
| `NODE_ENV` | no | `development` or `production` |
| `MONGODB_URI` | yes | MongoDB connection string |
| `DB_NAME` | yes | Database name, must match the client `BETTER_AUTH_DB_NAME` |
| `JWT_SECRET` | yes | Shared with the Next.js client token bridge (byte-for-byte) |
| `JWT_ISSUER` | no | Default `hemora:auth` |
| `JWT_AUDIENCE` | no | Default `hemora:api` |
| `CLIENT_URL` | yes | Comma-separated allowed origins; first origin receives payment redirects |
| `STRIPE_SECRET_KEY` | no | Enables real Stripe Checkout; absent = sandbox demo flow |
| `STRIPE_WEBHOOK_SECRET` | no | Required to verify `/api/funds/webhook` |
| `STRIPE_CURRENCY` | no | Lower-case ISO currency (default `bdt`) |

## Authentication Model

1. The Next.js client signs the user in with Better Auth.
2. The client's `/api/backend-token` route mints a 1-day HS JWT: `{ uid, email, name, role }` with `iss`/`aud` from env.
3. Every private route runs `verifyJWT`, which verifies the signature and then **re-reads the user from MongoDB**. Blocked accounts are rejected with `403`, and role changes take effect immediately without re-issuing tokens.
4. `allowRoles(...roles)` enforces role gates (`donor`, `volunteer`, `admin`).

## API Reference

Base URL: `/api`. Private routes expect `Authorization: Bearer <jwt>`.

### Users — `/api/users`

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/me` | Private | Current user's profile |
| PATCH | `/me` | Private | Update `name`, `image`, `bloodGroup`, `district`, `upazila` (email is never editable) |
| GET | `/` | Admin | Paginated users; filters: `search`, `status`, `page`, `limit` |
| PATCH | `/:id/status` | Admin | Block / unblock a user; blocking revokes their sessions |
| PATCH | `/:id/role` | Admin | Promote donor → volunteer, donor/volunteer → admin (admin role immutable) |

### Donors — `/api/donors`

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/search` | Public | Search active donors. Query: `bloodGroup` (required), `district` (required), `upazila` (optional) |

### Donation Requests — `/api/donation-requests`

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/public` | Public | Pending requests only, limited fields, paginated |
| GET | `/my` | Private | Own requests; filters: `status`, `page`, `limit` |
| GET | `/recent` | Private | Most recent own requests (`limit`, max 10, default 3) |
| GET | `/my-summary` | Private | Own request counts grouped by status |
| GET | `/` | Admin, Volunteer | All requests; filters: `status`, `search`, `page`, `limit` |
| POST | `/` | Private | Create a request; identity comes from the token, status always starts `pending` |
| GET | `/:id` | Private | Full request details |
| PUT / PATCH | `/:id` | Owner, Admin | Edit request details |
| DELETE | `/:id` | Owner, Admin | Delete a request |
| PATCH | `/:id/donate` | Private | Donate to a `pending` request (not your own); sets `inprogress` + donor info |
| PATCH | `/:id/status` | Role-aware | Admin: any status · Volunteer: any status · Owner: only `inprogress → done/canceled` |

Reopening a request to `pending` clears `donorName` / `donorEmail`.

### Funding — `/api/funds`

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/` | Private | Paginated paid contributions + `totalAmount` |
| POST | `/checkout` | Private | Body `{ amount }` (10–100000). Stripe Checkout if configured, else sandbox |
| POST | `/confirm` | Private | Verify Stripe session (`sessionId`) and settle the funding record |
| POST | `/sandbox-confirm` | Private | Confirm own sandbox payment (`fundId`) |
| GET | `/:id` | Owner, Admin | Look up a single funding record (used by the sandbox checkout page) |
| POST | `/webhook` | Stripe | Raw-body webhook for `checkout.session.completed` / `async_payment_succeeded` |

Settlement is idempotent (`paymentStatus: paid` is sticky).

### Stats — `/api/stats`

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| GET | `/` | Admin, Volunteer | `totals` (users, donors, funding, requests), `statusBreakdown`, `charts.daily` (7d), `charts.weekly` (8w), `charts.monthly` (12mo), `recentRequests` |

### Contact — `/api/contact`

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| POST | `/` | Public | Submit contact message (`name`, `email`, `subject`, `phone`, `message`) |
| GET | `/` | Admin | Paginated inbox |
| DELETE | `/:id` | Admin | Delete a message |

### Health

`GET /health` → `{ ok: true, service: "hemora-api", time }`

## Deployment

### Render (`render.yaml`)

1. Push this server repository to GitHub (the repo root contains `package.json`, `src/` and `render.yaml`).
2. In Render: **New → Blueprint**, select the repository and apply `render.yaml` (`rootDir: .`). If you keep `client/` and `server/` in a single monorepo instead, set `rootDir: server`.
3. Fill in the secret env vars (`MONGODB_URI`, `DB_NAME`, `JWT_SECRET`, `CLIENT_URL`, Stripe vars if used).
4. After the client is deployed, set `CLIENT_URL` to the client origin (comma-separated if you use multiple).
5. Stripe webhook (optional): point `https://<api-host>/api/funds/webhook` to `checkout.session.completed` and set `STRIPE_WEBHOOK_SECRET`.

### Any Node host

```bash
npm ci --omit=dev
NODE_ENV=production npm start
```

Ensure `NODE_ENV=production`, `CLIENT_URL` matches the deployed Next.js origin exactly (no trailing slash needed), and MongoDB Atlas allows connections from the host (Network Access `0.0.0.0/0` or specific IPs).

## Testing

```bash
# terminal 1
npm run dev

# terminal 2
npm run smoke
```

The smoke test creates temporary users, requests, payments, and contact messages, runs 47 assertions across all modules, and deletes its test data afterwards.
