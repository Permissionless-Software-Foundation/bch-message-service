# bch-message-service

A **thin, stateless REST service** for client-held-key agents on the BCH
messaging stack. It provides three things and nothing else:

1. **Nostr transport** — relays pre-signed Nostr events to a configured relay
   and returns raw events by pubkey/event id.
2. **BCH chain data** — raw passthrough of address transaction history from the
   BCH REST API.
3. **BCH broadcast** — broadcasts pre-signed transaction hex and returns the
   txid.

The service **never sees plaintext, keys, mnemonics, or wallets**. Clients
encrypt and sign locally with `bch-message-lib` (or any compatible client), and
use this service purely as transport + data plane. Event content is treated as
opaque bytes-as-a-string: the service validates shape only and never decrypts or
inspects it.

**Non-goals:** no pin/attachment endpoints (agents pin directly against the
public PSFFPP x402 endpoint; that adapter lives in `bch-message-lib`), no auth or
accounts, no database, no sessions, no SPA/CLI, no server-side keys.

---

## Quick start

```bash
npm install

# Relay endpoints require a relay URL. There is no hardcoded default.
export NOSTR_RELAY_WS="wss://<your-relay-host>"
export PORT=5010                       # default 5010
export BCH_REST_URL=https://bch.fullstack.cash  # default

npm start
```

Health check:

```bash
curl -s http://localhost:5010/
# {"status":"live","service":"bch-message-service"}
```

Tests and lint:

```bash
npm test            # mocha unit tests (supertest + injectable mocks)
npm run lint        # standard
npm run test:coverage
```

---

## Environment variables

| Variable | Required | Default | Description |
|---|---|---|---|
| `PORT` | no | `5010` | HTTP port the Koa server listens on. |
| `BCH_REST_URL` | no | `https://bch.fullstack.cash` | Base URL of the BCH REST API (psf-bch-api v6). Trailing slashes are stripped. |
| `NOSTR_RELAY_WS` | **YES for `/nostr/*`** | none | WebSocket URL (`ws://` or `wss://`) of the Nostr relay. **There is no hardcoded relay URL.** If unset/blank, the service logs a clear startup warning and all relay endpoints return `503` with explanatory JSON. Chain endpoints remain available. |
| `NOSTR_TIMEOUT_MS` | no | `15000` | Relay connect/publish/query timeout in milliseconds. |
| `CHAIN_TIMEOUT_MS` | no | `20000` | BCH REST API request timeout in milliseconds. |
| `RATE_LIMIT_WINDOW_MS` | no | `60000` | Rate-limit window in milliseconds. |
| `RATE_LIMIT_MAX` | no | `30` | Allowed POST requests per IP per window (shared by both POST endpoints). |
| `SVC_ENV` | no | `development` | Runtime label; `prod` in production, `test` silences request logging. |

See `.env.example` for a copyable template. **Never commit secrets or a real
`.env`.**

---

## Endpoints

All endpoints return JSON. Errors use a consistent shape:

```json
{ "success": false, "error": "<message>", "code": "<optional-code>", "hint": "<optional-hint>", "upstreamMessage": "<optional-upstream-reason>" }
```

### `GET /` — health

Returns the liveness payload.

- **200** `{ "status": "live", "service": "bch-message-service" }`

```bash
curl -s http://localhost:5010/
```

### `POST /nostr/event` — publish a signed event

Relays an already-signed Nostr event to the configured relay. The service does
not sign, decrypt, or modify the event.

**Body:** `{ "event": <signed Nostr event object> }`

**Event validation (shape only):**

- Required fields: `id`, `pubkey`, `sig`, `created_at`, `kind`, `content`.
- `id` and `pubkey`: 64-character hex strings.
- `sig`: 128-character hex string.
- `content`: string (may be empty; treated as opaque — no inspection).
- `created_at` and `kind`: non-negative integers (JSON numbers, not strings).
- `tags` (optional): array of arrays of strings.
- Extra fields are ignored/passed through untouched.
- Signature validity is the relay's/client's concern; the service only checks
  shape.

**Responses:**

| Status | Body | Meaning |
|---|---|---|
| 200 | `{ "published": true }` | Event published to the relay. |
| 400 | `{ "success": false, "error": "Invalid Nostr event: ..." }` | Missing/malformed event. |
| 429 | `{ "success": false, "error": "Rate limit exceeded. Try again later.", "retryAfterSeconds": <n> }` | Per-IP POST limit exceeded. |
| 502 | error JSON | Relay connection/publish failure or timeout. |
| 503 | error JSON with `code: "NOSTR_RELAY_WS_UNSET"` + `hint` | `NOSTR_RELAY_WS` is not configured. |

```bash
curl -s -X POST http://localhost:5010/nostr/event \
  -H 'Content-Type: application/json' \
  -d '{
    "event": {
      "id": "<64-char-hex-event-id>",
      "pubkey": "<64-char-hex-sender-pubkey>",
      "created_at": 1767225600,
      "kind": 1,
      "tags": [["p", "<64-char-hex-recipient-pubkey>"]],
      "content": "<client-encrypted-opaque-content>",
      "sig": "<128-char-hex-signature>"
    }
  }'
# {"published":true}
```

### `GET /nostr/events/:pubkey` — list raw events for a recipient

Returns raw Nostr events tagged with the recipient pubkey (`#p` filter) as a
JSON array. Events are returned untouched; the client decrypts locally.

**Path parameter:** `pubkey` — 64-character hex string (case-insensitive; sent
to the relay lowercased).

**Query parameters:**

| Param | Default | Description |
|---|---|---|
| `since` | none | Unix timestamp (non-negative integer). Forwarded as the Nostr `since` filter. |
| `limit` | `50` | Positive integer; values above `500` are capped at `500`. |

**Responses:**

| Status | Body | Meaning |
|---|---|---|
| 200 | `[ <raw event>, ... ]` | Raw events array. |
| 400 | error JSON | Invalid pubkey or invalid `since`/`limit`. |
| 502 | error JSON | Relay connection/query failure or timeout. |
| 503 | error JSON with `code: "NOSTR_RELAY_WS_UNSET"` | Relay not configured. |

```bash
curl -s "http://localhost:5010/nostr/events/<64-char-hex-pubkey>?since=1767225600&limit=25"
```

### `GET /nostr/event/:id` — fetch a single raw event

Fetches one raw Nostr event by event id using an `ids` filter.

**Path parameter:** `id` — 64-character hex event id (case-insensitive; sent to
the relay lowercased).

**Responses:**

| Status | Body | Meaning |
|---|---|---|
| 200 | `<raw event object>` | The raw event. |
| 400 | error JSON | Invalid event id. |
| 404 | error JSON | No event found for that id. |
| 502 | error JSON | Relay connection/query failure or timeout. |
| 503 | error JSON with `code: "NOSTR_RELAY_WS_UNSET"` | Relay not configured. |

```bash
curl -s http://localhost:5010/nostr/event/<64-char-hex-event-id>
```

### `GET /chain/address/:address/txs` — raw address transaction history

Passthrough of the BCH REST API address transaction history. The upstream JSON
is returned raw (not re-wrapped).

**Path parameter:** `address` — BCH address (cashaddr or legacy; validated as a
non-empty, URL-safe string of up to 128 characters, then URL-encoded for the
upstream request). Detailed format validation is left to the chain API.

**Responses:**

| Status | Body | Meaning |
|---|---|---|
| 200 | raw upstream JSON (e.g. `{ "success": true, "transactions": [...] }`) | Passed through as-is. |
| 400 | error JSON | Invalid address or upstream 4xx. |
| 502 | error JSON | Upstream 5xx or transport failure. |

```bash
curl -s "http://localhost:5010/chain/address/bitcoincash:qrl2nlsaayk6ekxn80pq0ks32dya8xfclyktem2mqj/txs"
```

### `POST /chain/broadcast` — broadcast a pre-signed transaction

Broadcasts raw transaction hex that the client has already signed locally.

**Body:** `{ "hex": "<raw transaction hex>" }`

**Validation:**

- `hex` must be a non-empty string.
- Even number of characters.
- Hexadecimal characters only (`0-9a-fA-F`), no whitespace.
- Maximum length `100 KiB` of hex characters (102,400 chars).

**Responses:**

| Status | Body | Meaning |
|---|---|---|
| 200 | `{ "txid": "<transaction id>" }` | Broadcast accepted. |
| 400 | error JSON with `code: "UPSTREAM_ERROR"` and upstream reject reason in `upstreamMessage` | Malformed hex, or upstream rejected the transaction (4xx). |
| 429 | error JSON | Per-IP POST limit exceeded. |
| 502 | error JSON | Upstream 5xx/transport failure or missing txid. |

```bash
curl -s -X POST http://localhost:5010/chain/broadcast \
  -H 'Content-Type: application/json' \
  -d '{"hex":"<raw-signed-transaction-hex>"}'
# {"txid":"<64-char-hex-txid>"}
```

### Unknown routes

- **404** `{ "success": false, "error": "Not found" }`

---

## Rate limiting

The two POST endpoints (`POST /nostr/event` and `POST /chain/broadcast`) are
wrapped by a small in-memory fixed-window limiter:

- **30 requests per minute per IP** by default (`RATE_LIMIT_MAX`,
  `RATE_LIMIT_WINDOW_MS`).
- Shared across the two POST endpoints for each IP.
- Client IP comes from `ctx.ip`; `app.proxy = true` is set so the service
  honours `X-Forwarded-For` from the local nginx reverse proxy.
- Over-limit requests get **429** JSON (`{ success:false, error,
  retryAfterSeconds }`) plus `Retry-After` and `X-RateLimit-*` headers.
- GET endpoints are not rate-limited.
- Counters live in process memory only; there is no DB or session store, and
  counters reset on restart / are not shared across multiple instances.

**Production complement:** keep nginx per-IP `limit_req` zones in front of this
service (the bot-defense pattern already used on the money host). The in-process
limiter is a fast guard for direct/accidental bursts, not a distributed limiter.

---

## Relay library choice

The Nostr adapter (`src/adapters/nostr.adapter.js`) uses **`nostr-tools`
directly** (the `nostr-tools/relay` `Relay` class) rather than `bch-nostr` or the
older `nostr` package:

- `nostr-tools` is maintained, ESM-native (matching this repo's ESM style), and
  lets the service publish a **pre-signed** event and run filter subscriptions
  (`#p` listing, `ids` single-event fetch) without ever loading key material.
- `bch-nostr` is not suitable here: its publish/read helpers derive keys from a
  WIF and expect to sign/decrypt for the caller. This service must never hold
  keys or see plaintext.
- The legacy `nostr` package (0.2.8) has a single-callback-per-event-type API
  that makes concurrent relay operations awkward.

The adapter is injectable (a `Relay` class can be injected for tests), so the
transport can be swapped without touching controllers.

---

## BCH REST API route note (verified against the live API)

The handoff plan named `GET /v6/address/transactions/:address` and
`POST /v6/tx/broadcast` with `{hex}`. Verified against the default
`https://bch.fullstack.cash` on 2026-12-27, those exact paths return **404**.
The actual working psf-bch-api v6 routes are:

- `GET /v6/fulcrum/transactions/:address` — raw address transaction history.
- `POST /v6/fulcrum/tx/broadcast` with `{ "txHex": "<hex>" }` — returns
  `{ "success": true, "txid": "..." }` on success, or an error on rejection.

The service's public surface is unchanged (`POST /chain/broadcast` still takes
`{hex}` and returns `{txid}`); the adapter translates to the real upstream
request shape and extracts the txid defensively. If you point `BCH_REST_URL` at
a different compatible API, verify those routes exist there.

---

## Security posture

- **No keys, wallets, mnemonics, or payment credentials** anywhere in the repo,
  code, or required environment.
- **No plaintext inspection**: event `content` is opaque; the service checks
  field shape/types and passes the event through untouched.
- **Stateless**: no database, no sessions, no persistent storage. Only
  in-memory rate-limit counters.
- **CORS**: allows all origins for both GETs and POSTs. Agents call from
  anywhere; the service is unauthenticated and public by design.
- **No pin/attachment endpoints**: attachments are pinned directly by clients
  against the public PSFFPP x402 endpoint (the adapter lives in
  `bch-message-lib`).

---

## Project structure

```text
bch-message-service/
├── bin/
│   └── server.js                  # Koa server bootstrap + NOSTR_RELAY_WS warning
├── config/
│   ├── index.js                   # Env selection wrapper
│   └── env/
│       └── common.js              # Env parsing with safe defaults
├── src/
│   ├── app.js                     # createApp() Koa factory (injectable deps)
│   ├── adapters/
│   │   ├── index.js               # Adapter container
│   │   ├── nostr.adapter.js       # nostr-tools Relay publish/list/get adapter
│   │   └── chain.adapter.js       # axios BCH REST API passthrough adapter
│   ├── controllers/
│   │   ├── index.js               # Attaches all REST routers
│   │   └── rest-api/
│   │       ├── health/            # GET /
│   │       ├── nostr/             # /nostr/event, /nostr/events/:pubkey, /nostr/event/:id
│   │       ├── chain/             # /chain/address/:address/txs, /chain/broadcast
│   │       └── middleware/        # error, not-found, in-memory rate-limit
│   └── lib/
│       ├── errors.js              # HTTP error helper
│       └── validators.js          # Pure input validators
├── test/
│   └── unit/
│       ├── bin/                   # Server bootstrap tests
│       ├── config/                # Env parsing tests
│       ├── lib/                   # Validator tests
│       ├── adapters/              # Mock Relay + mock axios adapter tests
│       └── controllers/rest-api/  # Supertest endpoint tests (mock adapters)
├── .env.example
├── .eslintrc.json
├── Dockerfile
├── docker-compose.yml
├── start-production.sh
├── package.json
└── README.md
```

---

## Tests

`npm test` runs the full unit suite with mocha + chai + sinon + supertest,
using **injectable adapters** (mock Nostr client, mock axios/Relay) so no
network, relay, or chain API is touched:

- Endpoint shapes for all six endpoints (`GET /`, `POST /nostr/event`,
  `GET /nostr/events/:pubkey`, `GET /nostr/event/:id`,
  `GET /chain/address/:address/txs`, `POST /chain/broadcast`).
- Malformed Nostr event → **400** (missing fields, wrong types, malformed hex,
  bad tags, missing body).
- Broadcast error path → **400** on malformed hex and upstream rejection,
  **502** on upstream/transport failure; chain adapter mock-axios tests.
- Relay-unset → **503** explanatory JSON (`code: NOSTR_RELAY_WS_UNSET`) on all
  three relay endpoints, while chain endpoints keep working.
- Rate limit → **429** JSON + headers, default 30/min, per-IP isolation, shared
  across the two POSTs, GET unaffected, window reset.
- Chain passthrough shape (raw nested `{success, transactions}` returned
  unchanged).
- Nostr adapter behavior with a fake `Relay` (publish/filter/dedupe/timeouts/
  close/errors) and chain adapter behavior with mock axios (routes, request
  body `{txHex}`, raw passthrough, defensive txid extraction, error mapping).

---

## Production notes (for devops)

- Build/run with the PSF Docker pattern: `docker compose build` then
  `docker compose up -d`. The compose file mounts `start-production.sh` and
  exposes `5010:5010`.
- **Set `NOSTR_RELAY_WS`** in the deployment environment (or a deployment-local
  `.env` used for compose substitution) to the money-host relay's WebSocket URL.
  It is intentionally absent from code/compose defaults; without it the service
  still starts and serves chain endpoints, while relay endpoints return 503.
- Put nginx in front for TLS, request logging, and per-IP `limit_req` zones;
  `X-Forwarded-For` is trusted via `app.proxy = true` for the in-process limiter.
- No deployment is performed by this repo scaffold itself.

## License

MIT — see `LICENSE.md`.
