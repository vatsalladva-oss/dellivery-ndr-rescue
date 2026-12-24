# Architecture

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

See [docs/tms-api-spec.md](docs/tms-api-spec.md) for exact schemas verified against the live sandbox:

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
