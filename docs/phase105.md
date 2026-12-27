# Phase 10.5 | Reviewer package and approval gates

**Decision • supervised demonstration ready. Live grading and final submission pending.** [Application](https://dellivery-ndr-rescue-production-5d215ad8.up.railway.app/) · [Health](https://dellivery-ndr-rescue-production-5d215ad8.up.railway.app/health) · [Repository](https://github.com/vatsalladva-oss/dellivery-ndr-rescue) · [Recording guide](demo-guide.md)

## Submission copy

**Project summary.** Dellivery NDR Rescue helps a delivery desk resolve cash-on-delivery failures in English, Hindi, Hinglish and Tamil. Customers can confirm a new delivery slot, correct an address, request prepaid conversion or decline delivery. Operators can intervene and trace each action. The hosted demonstration uses synthetic data. Separate sandbox runs verified three shipment changes. Actual delivery uplift remains to be measured.

**Technical summary.** A single Node 24 Express process owns SQLite state and serves the React console. The integration polls paginated NDRs and persists deduplicated events. A state machine combines deterministic validation with optional structured classification of redacted text. Only the server constructs and confirms a shipment action. The writer persists its idempotency key and reconciles ambiguous outcomes. Human ownership and suppression take priority. This design simplifies restart recovery but does not provide multi-instance coordination.

## Scope of the audit

Reviewed the supplied pilot pack v1.1 (brief, kickoff and fixture guide), project [discovery](discovery.md), [architecture](../ARCHITECTURE.md), [traceability](requirements-checklist.md), [contract](evaluator-api.md), [security](pilot-security.md), implementation and phase reports. The original archive lists three Markdown documents and two private JSONL files. No official weighted rubric, portal form, standalone grader specification, discovery page cap, recording duration or expected grading dates were available in that pack. The latest supplied API shapes are the contract used here. Exact official compliance remains conditional on the missing instructions.

The full 785-word discovery note rendered to **three pages**. The [reviewer discovery summary](discovery-summary.md) rendered to **one page** using Pandoc HTML and Chrome print, A4, 18 mm margins, Arial 11 pt, line height 1.25, headings 17/14 pt. Markdown has no fixed pagination. Verify the final export against the organizer's limit.

## Compliance matrix

M1–M6 follow the supplied project checklist. The optional and bonus grouping below is provisional. Backend paths start at backend/src. Tests and phase reports refer to previous evidence unless stated otherwise.

| Requirement | Implementation | Evidence and mode | Status and limit |
|---|---|---|---|
| M1 pain, users, goals, constraints, scope | Discovery summary and full note | Brief and kickoff review | Documented. Page cap unknown |
| M1 first contact within 30 min | firstOutreach.ts, server.ts | [Operations tests](phase102.md), simulated outreach | Partial. No receipt or SLA evidence |
| M1 four-week KPIs and cost | opsRead.ts, Dashboard.tsx | [Hosted metrics](phase104.md), synthetic | Partial. No matched delivery outcomes, realized savings or verified cost per rescue |
| M2 polling, pagination, deduplication | tms/ingestion.service.ts | [Sandbox](phase98.md), 2,005 distinct events, repeat open scan zero inserts | Verified in integration. Hosted polling off |
| M2 throttling, failure recovery, backoff | tms/client.ts, rateLimiter.ts | 25 RPM peak, eight failed reads recovered live | Verified single process. No distributed quota |
| M3 language, switching, intent, missing details | agent/agent.ts, plan.ts, llmProvider.ts | [Frozen acceptance](phase977.md), 20/20 strict, 17/17 live model, three rule-based | Verified small synthetic sample. Hosted demo deterministic |
| M3 slot and address rules | agent/guardrails.ts, tms/writeback.service.ts | Sunday, horizon, invalid and unserviceable pins in phase 9.8 | Verified sandbox and offline. IST today through day three, three slots |
| M3 reminder, silence, abuse, uncertain intent | agent/store.ts, agent/agent.ts | Offline scheduler and agent tests | One reminder then handoff. No evaluator timer or external outreach |
| M3 evaluator start and turns | routes/conversation.routes.ts, conversationService.ts | Supertest and local Express with real sandbox | Contract implemented. Public successful grading blocked |
| M4 scheduling, address, confirmed refusal | agent/plan.ts, tms/writeback.service.ts | Live sandbox shipment GET and timeline for three actions | Verified application path. No delivery proof |
| M4 prepaid and STOP | agent/agent.ts, writer | Mocked prepaid pending, STOP silence and restart tests | Partial. Both live paths blocked |
| M4 idempotency, reconciliation, audit | tms/writeback.service.ts, opsRead.ts | Direct replay, offline lost replies, hosted simulated audit | Verified within tested cases. No deliberate live failure injection |
| M5 queue, filters, detail, dashboard, timeline | frontend/src/main.tsx, Dashboard.tsx, Workspace.tsx | Hosted desktop/mobile and 66 resolved filter match | Verified synthetic. Evaluator excluded from desk |
| M5 takeover, reply, release | routes/ops.ts, Workspace.tsx | Hosted restart retained reply and state | Verified simulation only |
| M6 confirmation, cancellation, STOP, no commercial promises | agent/agent.ts, guardrails.ts | Offline adverse cases, sandbox cancellation denial | Tested. External suppression unknown |
| M6 privacy, isolation, expiry, logs | evaluatorVault.ts, privacy.ts, middleware, app.ts | [Security tests](phase102.md), hosted negative checks | Capability risk and upstream logging remain |
| Optional evaluation, usage and cost | scripts/evaluate.ts under backend, agent/freeGemini.ts | Offline harness and historical ledger | Implemented. No billing reconciliation |
| Bonus candidates, brand controls and simulator | routes/ops.ts, Workspace.tsx, main.tsx | Hosted synthetic UI | Implemented. No external alerts |
| Optional webhooks and actual messaging | Polling and simulation selected | No external delivery tests | Deferred |

Strongest evidence concerns recovery, confirmation and auditability. Highest grading risks are closed public success paths and missing video, followed by the two unverified notification-sensitive actions. No official points or grade are inferred.

## Reviewer quick start

1. Check health for HTTP 200 and database ok. Open /dashboard with privately arranged operator access or use the [credential-free local demo](../README.md#safe-local-demo). Never share operator credentials in a submission. The public page is a login screen.
2. Follow the [six-minute walkthrough](demo-guide.md). Compare /shipments with /dashboard, follow a record to /inbox and inspect /audit. Run changes only in the mock simulator.
3. For offline evaluation, install locked backend dependencies using Node 24, then run `npm run evaluate -- --holdout` from backend. The original private set is deliberately absent. See [evaluation method](evaluation.md).
4. The [evaluator base](https://dellivery-ndr-rescue-production-5d215ad8.up.railway.app/api/eval) is a POST API prefix. **Do not submit an actual key to the demo.** A 503 means the window is closed, not a successful evaluation.

### JSON contract

Send Content-Type application/json. Neither POST requires an operations session, custom authentication header, cookie or additional body field. The separate /api/chat route is not the evaluator.

| POST path | Exact input example | Success shape in approved integration |
|---|---|---|
| /api/eval/conversations | `{"awb":"SYNTHETIC","tms_api_key":"DUMMY"}` | `{"conversation_id":"<uuid-v4>","messages":[{"text":"..."}]}` |
| /api/eval/conversations/{conversation_id}/messages | `{"text":"tomorrow morning"}` | `{"messages":[{"text":"..."}]}` |

Use the returned ID as a bearer capability. Silence may return an empty messages array. The service checks the shipment and matching open NDR with the caller's key. HMAC-SHA256 derives tenant identity and AES-256-GCM protects the saved credential. Different keys need not map to the same tenant. Keep the master stable. Absolute expiry defaults to 1,440 minutes and does not imply row deletion. Protect IDs from proxy logs. The shared chat/eval limiter defaults to 120 requests/minute and JSON is capped at 16 KiB. The ledger and conversation locks require one writer.

The service awaits agent processing and the agent checks action results before success. An HTTP 200 conversation response can be clarification or escalation. Confirm the proposed payload, verified TMS state and audit before counting a write. STOP takes effect locally first. An acknowledgment alone cannot prove remote sync. Scrub request logs and never retain real keys, raw capabilities or payment links in evidence.

## Approval checkpoint • no activation in this release

**Current budget is zero live TMS and zero Gemini generations.** The hosted cloud.ts hardcodes evaluatorClosed and a mock transport and rejects live credentials. No environment-only switch can open it. Do not replace the public entrypoint with server.ts, which exposes additional routes and has no automatic window shutdown.

**Proposed controlled test, separate approval required.** Keep the hosted demo closed. Obtain written sandbox-owner confirmation that creation, payment-link events, opt-out, webhooks, SMS, email and WhatsApp cannot contact any real recipient, including downstream processors. The [sandbox specification](tms-api-spec.md) supports disposable creation but gives no such guarantee. The kickoff says the TMS sends links. A synthetic name or reserved-looking AWB is insufficient. Without proof, retain mocks.

- Use the existing sandbox tenant, dedicated encrypted test storage and one loopback Express instance. No existing seed edits. Freeze other workers. Gate transport by approved origin, routes, exact new IDs, deadline and atomic request counter before sending. Disable retries, polling, Gemini and messaging. Test rejection and cutoff offline first.
- Maximum **10 TMS HTTP attempts**, 5 per flow including failures. Two POST /v1/sandbox/ndr creates with distinct synthetic customer_name, supported reason_code and language, four start reads (GET /v1/shipments/{awb} and GET /v1/ndr?awb=… for each), two action POSTs and two final shipment GETs including timelines. No probes or automatic replay. Count reconciliation against the same cap. Stop incomplete if an extra call is needed. Throttle to 25/minute or lower.
- Require 201 and fresh IDs matching each marker. Keep a private allowlist and reject all other records. Verify open COD state, timeline baseline and no pre-existing suppression. For A send “pay online”, inspect proposal and verify no write, then “yes”. Expect one POST /v1/shipments/{awb}/payment-mode with `{"mode":"prepaid"}`, NDR, PREPAID_PENDING and one new PAYMENT_LINK_SENT. Never open the link or claim payment. Repeat yes through the agent with additional outbound writes denied.
- For B send STOP directly. No additional confirmation. Require immediate suppression and one POST /v1/shipments/{awb}/opt-out with `{}`, NDR, opted_out true and one new CUSTOMER_OPTED_OUT. Allow at most one acknowledgment. Repeat STOP and yes after restart with outbound calls denied. Require silence. Compare one stored idempotency key and audit result per action against the timeline delta. A duplicate attempt fails the test even if blocked.
- Stop on identity mismatch, unclear state, timeout, unexpected notification, quota, billing or authentication error. Preserve the journal, suppress on STOP even if sync failed, escalate uncertain outcomes and never replay blindly. Independent GETs are verification, not extra authorization. [Direct API tests](tms-api-spec.md) established disposable creation and reattempt replay. [Application tests](phase98.md) exercised the actual Express routes against the sandbox for scheduling, address and RTO. Payment and opt-out response examples are not live proof.

### Later evaluator window

Before any public activation, agree grading dates, caller restrictions and a separate action/request ceiling. Use a reviewed, expiring route binding for only the two POSTs to ConversationService with a dedicated store. Enforce a server-side tenant and shipment allowlist, action gate, outbound budget and hard deadline, fail closed on missing configuration, prohibit proxy URL/body logging and test rollback. These guards are proposed changes, not currently available flags. If the grader cannot supply safe scope, keep closed.

For the isolated integration use NODE_ENV=production, WEB_CONCURRENCY=1, BIND_HOST=127.0.0.1 behind a private proxy for local tests, a new absolute DATABASE_PATH on protected storage, separate private DATA_ENCRYPTION_KEY and EVAL_ENCRYPTION_KEY (independent 32-byte Base64), TMS_BASE_URL equal to sandboxOrigin in backend/src/tms/origin.ts, TMS_RATE_LIMIT_PER_MINUTE=25, TMS_MAX_RETRIES=0, TMS_POLL_ENABLED=false, OUTBOUND_MESSAGING=disabled, EVAL_REQUESTS_PER_MINUTE=120, EVAL_TTL_MINUTES=60, LLM_PROVIDER=disabled and LLM_MAX_RETRIES=0. Keep operator routes, server TMS credentials and ingestion keys absent. Use caller credentials only. A public release needs fresh regression and security review. At expiry or incident, deny ingress and outbound dispatch first, restore the closed image, verify both 503s with dummy JSON, revoke temporary access, protect the encrypted journal and review retention. Reverting software does not undo a TMS action.

### Optional Gemini procedure

[Google pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite) lists free standard usage. Project eligibility and billing disabled were previously reported, not independently reconfirmed now. Verify both in AI Studio before any call. No provider credential is needed for the proposed deterministic test. No cloud activation is authorized.

The read-only local check found 124 historical reservations, zero in the prior rolling day and no billing lock. Stop every other consumer, wait a complete rolling day, transfer only a consistent encrypted ledger backup privately to the single mounted backend/data/gemini-free.sqlite location, verify row counts and lock state, and prevent simultaneous local use. Preserve history on return. Uncoordinated consumers of the same project invalidate local accounting.

Only in a separately approved provider-capable release, seal LLM_API_KEY privately, set LLM_PROVIDER=openai-compatible, LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai, LLM_MODEL=gemini-3.5-flash-lite, LLM_TIMEOUT_MS=15000, LLM_MAX_RETRIES=0, GEMINI_FREE_ONLY=YES and GEMINI_BILLING_DISABLED=YES only after verification. Do not copy an environment file. Reserve before dispatch against shared and model ceilings of 10 RPM, 200,000 TPM and 450 rolling daily requests. Validate redacted inputs, structured output and semantics. No paid or model fallback. On failure use safe clarification or handoff. Stop on quota or billing errors and preserve permanent lockout. Do not treat the application flags as proof of provider billing status.

## Evidence and submission checklist

- **Verified this phase** Anonymous GitHub main reachable. HTTPS root and dashboard shell 200, visible login, healthy SQLite WAL and foreign keys. Unauthenticated dashboard 401, environment and database probes 404, oversized body 413, both valid dummy evaluator POSTs 503 EVALUATOR_CLOSED. No live TMS or generation calls. Six additional synthetic in-memory rehearsal flows are described in the recording guide.
- **Preserved evidence** [445 tests and 536 offline conversations](phase104.md), overlapping coverage, eight frozen datasets. [Independent evaluation](phase977.md) passed 20/20 with 17 Gemini attempts and three deterministic cases. [Cloud restart](phase104.md) retained the operator reply, state and timeline. Documentation-only work did not rerun builds or the full suite.
- **Hosting** Trial dashboard showed 30 days or $5.00 left and project cost below $0.01, ₹0 paid. Meter snapshot 2.00 GB-min memory, 0.05 vCPU-min, 1.64 GB-min volume and egress rounded to 0.00 GB. See [continuity and backup plan](phase104.md) for the early estimate and key preservation. No natural cold-start measurement. Before grading confirm dates, check health and volume, back up securely and verify the URL after any plan change. Trial may stop on depletion or around 26 January 2027. [Railway terms](https://docs.railway.com/pricing/free-plan) describe switching to Free and redeploying. Check actual entitlement, avoid paid upgrades and protect data before possible deletion 30 days after expiry.
- **Ready** Repository, supervised HTTPS demo, discovery, architecture, [setup](../README.md), [security](pilot-security.md), evaluation evidence, limitations, technical summary and narration.
- **Open** Obtain official rubric and submission instructions, verify length and file requirements, record and privately review the video, upload only with authorization and verify playback permissions. Arrange safe reviewer access. Confirm availability throughout the actual window. Resolve the evaluator gate before representing it as live. Obtain final package approval before external submission. No video URL, official score or submission receipt exists.
