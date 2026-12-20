# SpendGuard Cloud — functional prototype

A deliberately plain, functional MVP scaffold for the existing `agent-spend-guard` Core.
It provides a multi-tenant Cloud control plane, persistent PostgreSQL storage, a basic
web console, event ingestion, demo transaction evaluation, budgets, policies, audit,
kill switches, and a platform-admin view.

## Safety boundary

- This prototype is **demo/test mode only**. It does not sign transactions, custody keys,
  broadcast blockchain transactions, or authorize mainnet payments.
- The demo transaction endpoint simulates policy checks and records a demo ledger entry.
  It is not a replacement for the local Gateway or isolated Signer.
- The Cloud must not be treated as the financial source of truth. Reconcile with the
  local signer ledger and chain settlement independently before any production use.
- Do not expose the database port publicly. Do not put private keys or agent prompts here.

## Requirements

- Docker Engine + Docker Compose plugin
- Existing Docker network `forge_net` (created by the current Caddy deployment)
- A strong `BOOTSTRAP_ADMIN_PASSWORD` and random `SESSION_SECRET`
- The server must be able to pull `node:22-alpine` and `postgres:16-alpine`

## Build and run

1. Copy `.env.example` to `.env`, set strong secrets, and change the bootstrap email.
2. Confirm `forge_net` exists: `docker network inspect forge_net`.
3. Start only this Compose project:

   ```sh
   docker compose -p spendguard-cloud up -d --build
   docker compose -p spendguard-cloud ps
   docker compose -p spendguard-cloud logs --tail=100 app
   ```

4. Open `http://127.0.0.1:4088` locally for a first smoke test, or configure Caddy
   using the supplied `CADDY.example.caddy` after the app is healthy.

The app binds host loopback only (`127.0.0.1:4088`). Caddy can proxy to
`spendguard-cloud-app:4088` when the app is attached to `forge_net`.

## First login

The bootstrap administrator is created at startup from:
- `BOOTSTRAP_ADMIN_EMAIL`
- `BOOTSTRAP_ADMIN_PASSWORD`

The password is only used to create the initial account. Change it after first login.
The bootstrap account gets `platform_admin`; it can create a demo organization.

## Demo workflow

1. Log in.
2. Create an organization.
3. Create an agent and set its daily/monthly limits and allowed payees.
4. Create/update a policy.
5. Submit a demo transaction from the Transactions section.
6. Inspect the recorded decision, audit log, and overview.
7. Use Kill Switch to disable an agent or organization.

## API

All endpoints are under `/api`. Authentication uses an HttpOnly session cookie.

- `POST /api/auth/login` `{ "email": "...", "password": "..." }`
- `POST /api/auth/logout`
- `GET /api/me`
- `GET /api/overview`
- `GET|POST /api/orgs`
- `GET|POST /api/agents`
- `PATCH /api/agents/:id`
- `GET|POST /api/policies`
- `GET /api/transactions`
- `POST /api/demo/transactions`
- `POST /api/agents/:id/kill`
- `POST /api/orgs/:id/kill`
- `GET /api/audit`
- `GET /api/platform/analytics` (platform admin only)
- `POST /api/gateway/events` (HMAC-authenticated using `GATEWAY_INGEST_SECRET`)

## Integration boundary with the current Core

The Cloud is an orchestration and analytics plane. The current Core/Signer remain in the
customer-controlled environment. This prototype does not silently proxy signing through
the Cloud. The gateway event endpoint accepts signed telemetry events, but a production
adapter still needs a versioned event contract, mTLS/device identity, replay protection,
durable local outbox, signed policy distribution, and independent signer enforcement.

## Operational notes

- PostgreSQL is on a private Compose network and has no host port.
- The app joins `forge_net` for reverse proxy access.
- The app also joins the private database network.
- No existing containers are modified or restarted by this Compose project.
- The default app memory limit is 384 MB and CPU limit is 1.0.
- The schema uses tenant-scoped organization ownership in every business query. Before
  production, add PostgreSQL RLS, independent tenant-isolation penetration tests, backups,
  restore drills, external policy-signing key custody, rate limiting, MFA, email verification,
  and a formal security review.
