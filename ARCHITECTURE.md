# Architecture

## Integration diagram

```mermaid
flowchart LR
  T[TMS sandbox] -->|Paginated poll| I[Event ingestion]
  I --> A[Conversation agent]
  A <--> C[WhatsApp-style chat]
  A -->|Confirmed action or STOP| W[Idempotent writer]
  W --> T
  A <--> D[(SQLite)]
  W --> D
  D --> O[Ops console]
  O -->|Takeover and release| A
  A -. Redacted fallback .-> G[Optional Gemini]
```

The hosted demo substitutes a simulated transport and disables live polling and Gemini.

## Phase 10.2 pilot boundary

The [current deployment guide](docs/pilot-security.md) supersedes earlier deployment notes. One Node.js 24 process owns SQLite, the per-credential TMS limiter, operator sessions and conversation locks. Configuration pins the live TMS origin. The evaluator retains UUID bearer capabilities with bounded lifetimes, generic denial, request limits and no new required fields. New sensitive fields can use a separate AES-GCM key. An opt-in startup policy expires terminal message text. The credential vault and persistent Gemini ledger remain separate. Dashboard calculations use a shared filtered NDR selection. The audit view intentionally retains tenant-wide evidence. Confirmed changes do not prove delivery.


## Technology Stack

| Layer | Selection | Rationale |
|---|---|---|
| **Backend** | Node.js 24 + TypeScript + Express 4 | Native runtime already installed; fast typed REST API and reliable Node TLS for the TMS sandbox. |
| **Database** | SQLite via `better-sqlite3` (`backend/data/dellivery.db`) | Zero external infrastructure (no Docker/PostgreSQL required), ACID transactions, WAL concurrency, strict FK enforcement. |
| **Validation** | `zod` + `dotenv` | Fail-fast environment and request payload validation without printing secrets. |
| **Testing** | Vitest + Supertest | Fast unit and HTTP integration testing with isolated temporary SQLite databases. |
| **Frontend** *(planned phase)* | React + Vite + TypeScript | Ops console, WhatsApp-style customer chat simulator, write-back audit view, and analytics dashboard. |

## Target System Flow

```text
Mock TMS (Poll 50/page + optional Webhook)
        │
        ▼
Backend Orchestrator (Express + SQLite WAL)
  ├── Deterministic Guardrails (STOP opt-out, abuse, no-promise, IST/Sunday dates)
  ├── PII Redactor (strips phone/address before third-party LLM calls & logs)
  ├── Multilingual Agent (en / hi / hinglish / ta) + Token/INR Cost Metering
  ├── Idempotent TMS Write-Back Queue (30 req/min limiter, Idempotency-Key, retries)
  └── Ops Console & Evaluator APIs
```

## Database Design (SQLite — Migration `001_initial_schema.sql`)

All databases open with `journal_mode = WAL`, `foreign_keys = ON`, `busy_timeout = 5000`, and `synchronous = NORMAL`. All timestamps are stored as UTC ISO-8601 `TEXT`. Schema changes run atomically through `schema_migrations`.

| Table | Responsibility | Key Constraints / Tenant Scoping |
|---|---|---|
| `brand_configurations` | Per-brand policy (allowed flows, reminder cap, SLA, cost alert threshold) | `UNIQUE (tenant_id, brand_name)` |
| `ndr_shipments` | Ingested NDR events across attempts (`tms_status` nullable since list API omits it) | `UNIQUE (tenant_id, ndr_id)`; **AWB is intentionally NOT unique** (multiple NDRs per shipment allowed) |
| `conversations` | Active/resolved/escalated chat threads linked to an NDR | FK → `ndr_shipments(id)`; scoped by `tenant_id` |
| `messages` | Ordered customer, AI agent, human ops, and system messages | FK → `conversations(id)` |
| `shipment_timeline_events` | Courier, agent, ops, and system lifecycle events per shipment | FK → `ndr_shipments(id)`; scoped by `tenant_id` |
| `idempotency_keys` | Persistent idempotency key ledger for safe write retries | `UNIQUE (tenant_id, idempotency_key)` |
| `tms_writeback_audit` | Full audit trail & retry/dead-letter state for every TMS write | FK → `ndr_shipments(id)`, `conversations(id)`, `idempotency_keys(id)` |
| `customer_opt_outs` | Legal opt-out registry preventing further outreach | `UNIQUE (tenant_id, customer_phone)` |
| `reminders` | Single-reminder enforcement before ops escalation | `UNIQUE (conversation_id, reminder_no)` |
| `llm_usage_logs` | Per-call token counts, USD/INR cost, latency, and redaction compliance | `CHECK (pii_redacted = 1)` |

## Verified TMS Integration Constraints

See [docs/tms-api-spec.md](docs/tms-api-spec.md) for the sandbox contracts. End-to-end live verification covers scheduling, address correction and RTO only. Prepaid and STOP synchronization remain unverified.

- Auth uses `Authorization: Bearer <key>` (the development key comes from server configuration, evaluator keys use encrypted persistence).
- `GET /v1/ndr` returns `{ data, page, per_page, total, next_page }`; paginated items may omit `status` (while `?awb=` includes it).
- `GET /v1/pincodes/{pincode}` returns **HTTP `200`** even for invalid/unserviceable pincodes — code must validate `valid === true && serviceable === true`.
- Rate limit is `30 req/min/key` (`429` + `Retry-After`) with no `X-RateLimit-*` headers on `200` responses.
- Every write must send `Idempotency-Key` and retry `5xx` safely without duplicating courier runs.

## Evaluator and customer chat APIs

See [the evaluator API guide](docs/evaluator-api.md) for testing and errors. Both routers use ConversationService, the existing NDR ingestion mapping, RescueAgent, ConversationStore and WriteBackService. The evaluator supplies its key in the start body. The simulator uses bearer authentication on both routes. Each NDR is bound to its original API channel.

### `POST /api/eval/conversations`

- **Request:**
  ```json
  { "awb": "string", "tms_api_key": "string" }
  ```
- **Response:**
  ```json
  { "conversation_id": "string", "messages": [{ "text": "string" }] }
  ```

### `POST /api/eval/conversations/{id}/messages`

- **Request:**
  ```json
  { "text": "string" }
  ```
- **Response:**
  ```json
  { "messages": [{ "text": "string" }] }
  ```
- **Behavioral requirement:** Must return **only after** the agent has completed all required actions for the turn, including any TMS write-back (with `Idempotency-Key` and audit logging).

## Key Architectural Decisions & Trade-offs

- **SQLite vs. PostgreSQL:** Chosen for zero-dependency local setup and fast transactional tests; single-writer contention is mitigated with WAL mode and `busy_timeout = 5000`.
- **Polling as primary ingestion:** Webhooks can drop events, so paginated polling (`50/page`) guarantees completeness while optional webhooks reduce latency.
- **Synchronous `eval` turn completion:** Evaluator messages execute guardrails, state transition, and TMS write-back inline before responding so assertions observe persisted TMS state immediately.
- **Strict secret & PII hygiene:** Request logger records only method/path/status/duration; structured logger redacts keys matching secrets/PII; `.env*`, `backend/data/`, and SQLite WAL/SHM files are gitignored.
- **State and credentials:** Migration 002 adds workflow state. Migration 003 adds authenticated ciphertext in evaluator_credentials and a chat_sessions binding. The evaluator never uses development credentials. Tenant identity is scoped to one supplied key. Evaluator and simulator turns run on demand without reminder polling.
- **Concurrency:** A single backend process rejects overlapping turns with 409, except that STOP can interrupt a pending turn. SQLite transactions protect session creation and transitions. Outbound calls run outside database transactions. The service awaits verified outcomes and escalates uncertain actions. At startup interrupted writes go to human review.
- **Deferred:** React frontend and live evaluation.


## Phase 8 operations and simulator

React Router serves dashboard, shipments, inbox, simulator, write-back audit and brand settings. The typed fetch client keeps only an opaque operations session in memory. Vite proxies /api to a selected server. The standalone loopback demo creates synthetic records with the same agent and an in-memory SQLite database. No production dependency is used as a fallback.

The configured backend binds one tenant to the server-side TMS client, agent and SQLite queries. Operator requests cannot select a tenant. POST /api/ops/login checks OPS_PASSWORD and creates a short-lived random X-Ops-Session. GET /api/ops/mode describes the backend. POST /api/ops/logout invalidates the session.

| Authenticated operation | Path relative to /api/ops |
|---|---|
| GET | /dashboard, /shipments, /shipments/:id |
| GET | /conversations, /conversations/:id/messages |
| POST | /conversations/:id/takeover, /conversations/:id/reply, /conversations/:id/release |
| GET, POST | /audit, /audit/:id/retry respectively |
| GET and PUT | /brands |

Shipment details embed the masked customer reference, pending action type, timeline and audit summaries. Lists use 20-row pages. The client polls active message and detail views. Migration 004 adds the supported language list and an activity index. Action and language restrictions are checked before automated action execution. The single-reminder ceiling and STOP rules cannot be disabled.

An operations session on /api/chat/conversations selects the tenant's existing WhatsApp-channel store using shipmentId. Its /:id/messages path processes authorized customer text through RescueAgent. The /:id/reset path clears unconfirmed choices and keeps history. The separate Phase 7 bearer-token and evaluator routes retain their existing contracts. Evaluator data stays outside the operations workspace.

The retry path reloads the latest matching failed or uncertain action, checks policy, opt-out and state, and requires the original audit ID and persisted key. It fails closed when the request hash or ledger entry no longer matches. Takeover suppresses new automation and discards pending proposals. An already dispatched TMS request cannot be recalled. Manual replies are local human_ops records.

See [setup and measurement definitions](README.md).

## Phase 9.1 polling and first contact

Migration 005 adds polling_progress and first_outreach. The configured server starts one immediate open-feed scan when explicitly enabled and shares the ingestion service with manual sync. Startup restores the latest tenant checkpoint for health and rescans page one because the feed can move. Unique tenant/NDR records and transactionally inserted jobs prevent resend. Shutdown stops scheduling and drains the current page before closing SQLite. Run one process per database and coordinate the shared 30/minute key budget.

Automatic first outreach applies to new eligible open COD records on sync. The first greeting uses the existing reason and language templates. Brand restrictions, a persistent opt-out, invalid phone, existing conversation, or active matching AWB can block it. The creation transaction stores a message and unique queue entry with a deadline measured from attempted_at, capped at 30 minutes. Dispatch rechecks eligibility and processes up to 100 jobs per pass. The server drains after each open page and on 30-second timer ticks. Failed sends retry at 30, 60, 120 and 240 seconds, then escalate. The reminder clock starts after the simulated send. Takeover and STOP cancel queued work. A delayed feed or outage can miss the SLA. The deadline measures local simulation only.

The adapter accepts message ID and text with no destination. Created, queued, simulated sent, canceled and failed states are distinguishable. Real sent_at and confirmed_receipt_at remain null. GET /api/ops/polling reports aggregate health. No setting enables real WhatsApp. The opt-out insert is unique per tenant and normalized phone. Only the inserting transaction records the localized acknowledgment. Later requests cannot recreate it. A network loss can still prevent the customer from seeing an already committed acknowledgment.

## Phase 9 verification boundary

The separate backend/scripts/evaluate.ts process creates Express through createApp and calls evaluator HTTP routes via Supertest. Each row gets a new in-memory database. The offline transport and fixed IST date isolate external state. Evaluator timers stay disabled. Empty scripts exercise a separate WhatsApp-channel scheduler using the same synthetic event. Gold expectations remain outside the agent. Only category counts, timing, a file digest and sanitized failure indices are reported.

Live operation is single-case, restricted to a nominated disposable sandbox shipment and separate from the synthetic one-call provider probe. See [method and controls](docs/evaluation.md) and [outstanding integration gaps](docs/requirements-checklist.md).