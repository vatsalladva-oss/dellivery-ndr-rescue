# Dellivery NDR Rescue

[Reviewer package and evaluator status](docs/phase105.md) · [One-page discovery summary](docs/discovery-summary.md) · [Demo walkthrough](docs/demo-guide.md)

[Open the hosted demo](https://dellivery-ndr-rescue-production-5d215ad8.up.railway.app) · [Health](https://dellivery-ndr-rescue-production-5d215ad8.up.railway.app/health) · [Deployment notes](docs/phase104.md)

**Test login** Select **Try reviewer demo** on the login screen. No password is needed. Each visitor gets an isolated 15-minute synthetic workspace. Sign out to discard it. The persistent operator workspace still requires a private password. The temporary Railway Trial can sleep or expire.

When a courier cannot complete a delivery, a non-delivery report (NDR) records the failed attempt. This pilot helps customers choose a next step and gives operators an auditable record of what changed. Its goal is to reduce avoidable returns without making unconfirmed shipment changes.

The TypeScript backend polls the TMS, stores NDRs in SQLite and runs a conversation agent in English, Hindi, Hinglish and Tamil. Deterministic rules handle safety and familiar requests. Optional Gemini classification receives protected context. The agent collects missing details, asks for confirmation and reconciles uncertain writes. STOP suppresses outreach. Operators can take over conversations in the React dashboard.

Use Node.js 24 and npm. See the [pilot runbook](docs/pilot-security.md), [architecture](ARCHITECTURE.md), [assignment coverage](docs/requirements-checklist.md) and [publication review](docs/phase103.md).

## What was verified

The [hosted verification](docs/phase104.md) brought the baseline to 445 tests with three additional deployment checks. The evaluator success contract below applies only to an authorized integration. The assignment release adds two cloud flags, both off by default. REVIEWER_DEMO=true enables disposable reviewer sessions. EVAL_ENABLED=true enables the two evaluator POSTs until the end of 31 January 2027 IST. Restart with the flag removed to close them. Only the official mock sandbox can receive evaluator traffic. Real shipment rescheduling, address and RTO sandbox calls require explicit confirmation. Payment-link dispatch and external opt-out are blocked pending notification assurances. STOP suppresses locally. Gemini stays disabled.

- [Offline checks](docs/phase102.md) covered 442 automated tests and 536 conversation cases, with some overlap. In the [independent synthetic evaluation](docs/phase977.md) all 20 conversations passed, including 17 live Gemini classifications and three deterministic decisions.
- [Sandbox integration](docs/phase98.md) verified scheduling, address correction and return to origin through the evaluator on separate disposable records. **Live prepaid conversion and STOP synchronization remain unverified.** External TMS notification suppression is unconfirmed. Application outreach is simulated, with no real WhatsApp delivery.
- A scheduled reattempt does not establish delivery. These tests do not measure the client's four-week business targets or establish production readiness.

## Evaluator quick reference

With the configured backend running, POST JSON to `/api/eval/conversations` with `{"awb":"SYNTHETIC","tms_api_key":"<provided privately>"}`. Use the returned conversation ID in `POST /api/eval/conversations/{id}/messages` with `{"text":"Please change my address"}`. Treat the ID as a secret. See the [contract](docs/evaluator-api.md) before using an authorized sandbox. This route can initiate writes. The demo uses its own local simulator.

## Safe local demo

From the repository root, run these commands in separate terminals (on macOS/Linux use cd in place of Set-Location and npm in place of npm.cmd). Run npm ci only when installing or refreshing dependencies. Stop existing local servers first if their ports are occupied.

```powershell
Set-Location backend
npm.cmd ci
npm.cmd run demo
```

```powershell
Set-Location frontend
npm.cmd ci
npm.cmd run dev
```

Open http://127.0.0.1:5173. The default Vite proxy connects to the loopback demo API on port 3100. The purple **Mock demo** badge indicates an isolated, in-memory SQLite database populated through synthetic NDR events and scripted agent conversations. The demo automatically opens an operator session. It uses a mock TMS transport, makes no external writes, loads no customer fixtures and discards changes on restart. Never expose the demo server to a network.

1. In Chat simulator, filter to Open, select a shipment and start a chat. Send a valid delivery day and slot, then confirm. The mock checks all six-digit pincodes except 000000 as serviceable. Try English, Hindi, Hinglish or Tamil.
2. Open the same AWB in Conversation inbox. Take over an active chat, send an operator reply, and return to the simulator to see it. Release to AI when done. Messages are persisted locally. This is a web simulator, with no outbound WhatsApp delivery.
3. Reset restarts the greeting and clears unconfirmed choices. It preserves history, opt-outs and shipments. Reset is blocked during takeover, on terminal states and after a write attempt.
4. Review the shipment timeline and audit. A retry requires operator confirmation and a matching prior audit key. Some failed rows require investigation and cannot be retried.

## Configured operations

Keep TMS and LLM credentials on the backend. Inject secrets through the server environment or a protected backend/.env. Never copy them into frontend configuration. Use a dedicated test database first. Normal startup initializes SQLite through migration 005. For manual initialization run npm run migrate from backend against a new private database. Back up persistent databases before deployment.

| Variable | Purpose |
|---|---|
| TMS_TENANT_ID, TMS_API_KEY | Authorized operations tenant and its matching TMS key |
| OPS_PASSWORD | Separate strong operations password, 16–256 characters. The operations router stays disabled without this and TMS configuration. |
| DATABASE_PATH | SQLite path relative to backend, default ./data/dellivery.db |
| PORT, TMS_BASE_URL | Server port (3000 by default) and trusted TMS origin |
| INGESTION_ADMIN_KEY | Separate backend-only admin secret for POST /api/ingestion/sync with x-admin-key. Use this authorized workflow to populate the local NDR list. |
| EVAL_ENCRYPTION_KEY | Required only for evaluator and bearer chat credential persistence. See the evaluator guide. |
| LLM_PROVIDER, LLM_MODEL, LLM_API_KEY, LLM_BASE_URL | Optional provider settings. Set LLM_PROVIDER=disabled for deterministic mode. |
| GEMINI_FREE_ONLY, GEMINI_BILLING_DISABLED | Keep free-only mode enabled. Confirm paid billing is disabled in AI Studio before setting the second flag to YES and selecting openai-compatible. |
| Gemini selection | The primary model is gemini-3.5-flash-lite. Set LLM_MODEL to gemini-3.1-flash-lite explicitly for the alternative. Both share the persistent quota ledger. Automatic model fallback is disabled. |
| AGENT_REMINDER_MINUTES | Idle interval, 30 minutes by default |
| OPS_API_ORIGIN | Vite dev proxy target only. Defaults to http://127.0.0.1:3100. No secrets. |

For a new database, set a separate DATA_ENCRYPTION_KEY and follow the [setup instructions](docs/pilot-security.md). Never replace an existing key. Start the configured backend after supplying the variables above.

```powershell
Set-Location backend
npm.cmd run build
npm.cmd start
```

Point Vite explicitly at the configured server in another terminal.

```powershell
Set-Location frontend
$env:OPS_API_ORIGIN='http://127.0.0.1:3000'
npm.cmd run dev
```

Sign in with OPS_PASSWORD. The session lives in memory for up to eight hours and ends on sign-out or backend restart. A browser reload requires sign-in again. Only use the configured mode with authorized shipments. Every live simulator turn requires operator authorization. Customer confirmation is still required for shipment changes. STOP acknowledges once, suppresses further outreach and attempts TMS synchronization. Never use the demo as a substitute for failed live access.

For deployment serve frontend/dist behind HTTPS with same-origin /api proxying and React Router history fallback. Restrict to trusted staff. This is a single-process pilot with a shared desk identity. Use managed staff identities and per-user audit trails before wider deployment.

## Metrics

Dashboard aggregates share the tenant, brand, attempted-date, TMS status and conversation-state scope. Evaluator records remain outside the dashboard. The separate tenant audit includes evaluator writes. Dates and filters use IST. NDR rows represent attempts. Contacted and response counts use distinct customer phone identities with recorded outgoing messages and customer replies. These indicate local chat activity, not verified message delivery. Resolved is a workflow state and includes returns. Resolution time is the median start-to-resolution interval. Brand bars show resolved conversations over NDRs.

Successful write-back records count distinct NDRs by action. RTO rate uses confirmed RTO over total NDRs. Reattempt bookings, address corrections and payment links are provisional interventions. Delivery success is unavailable. Cost is logged LLM INR divided by distinct provisionally assisted NDRs, excluding staffing and logistics. A dash means unavailable. SLA and cost thresholds are saved for reporting. No external alert delivery is configured.

## Verification

Run these commands separately in backend and frontend.

```powershell
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
```

The backend suite uses temporary databases and mocks. Frontend tests exercise formatting, time zone and pagination utilities. No live evaluation is required.

## AI usage log

Google Antigravity assisted with the initial project. OpenAI Codex assisted with implementation, regression checks, deployment and documentation. Gemini classified protected synthetic inputs in controlled evaluations. The hosted demonstration uses deterministic rules.

Initial scaffolding and agent helpers were extended with conversation persistence, evaluator integration, the operations service, UI and automated tests.

## Phase 9 offline verification

From backend with Node 24 and dev dependencies installed, run `npm.cmd run evaluate -- --mode mock --bench`. Authorized evaluators can place the supplied sample_conversations.jsonl and ndr_events.jsonl in the ignored fixtures/ directory at repository root, outside backend. Redistribution permission has not been established. The synthetic holdout can run without these files. This uses isolated SQLite, synthetic TMS responses and no paid inference. The default application server is unnecessary. Do not stage the raw fixtures.

See [evaluation and results](docs/evaluation.md), [security and runtime configuration](docs/security-review.md) and [requirements traceability](docs/requirements-checklist.md). Live tests need independent approval. Use Node 24 for the patched test tools. Run `npm.cmd run evaluate -- --holdout` in backend for the separate frozen scripts.

## Phase 9.1 polling and simulated first outreach

TMS_POLL_ENABLED defaults to false in every environment. Set it to true only for authorized TMS reads with TMS_TENANT_ID and TMS_API_KEY configured. The default interval is 300000 ms. The server caps the configured interval at 15 minutes. The demo uses synthetic events only. The authenticated dashboard shows the last poll, page and local queue health.

Open-feed sync creates eligible first conversations and queues the initial greeting using the simulated WhatsApp adapter. No real recipient transport is installed. Simulated sends do not establish delivery or receipt. STOP generates one localized acknowledgment, cancels outstanding automation and preserves suppression even when TMS is unavailable.
