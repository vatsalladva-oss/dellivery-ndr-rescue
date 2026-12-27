# Phase 9 requirements traceability

## Phase 10.2 update

[Current review](phase102.md) and [pilot controls](pilot-security.md) supersede historical security and metric limitations where expressly verified. M2 pins the live sandbox origin, M3 preserves the evaluator contract with bounded capabilities, M4 retains encrypted retry evidence when configured, M5 excludes evaluator actions from dashboard calculations and M6 adds logging, data-key and retention controls. M1 scope remains unchanged. Notification-sensitive actions still require offline simulation. No production or delivery performance claim.

## Evidence through Phase 9.8

This table supersedes the earlier verification statuses below. See [sandbox report](phase98.md) and [model acceptance](phase977.md).

| Area | Implemented and verified | Simulated, missing or pending |
|---|---|---|
| M1 Discovery and scope | Client brief, kickoff, discovery and sandbox specification reviewed | No measured delivery uplift, savings or outreach SLA |
| M2 Reliable TMS | Existing tenant, full pagination, repeat ingestion, 25 RPM ceiling, recovery from eight failed reads and three persistent write keys | Lost responses and replay after restart exercised offline. No shared cross-process limiter |
| M3 Multilingual agent | Phase 9.7.7 passed 20/20 including 17 Gemini calls. Phase 9.8 exercised deterministic English, Hinglish and Hindi with live TMS | Tamil STOP simulated. No external customer delivery |
| M4 Write-back | Live evaluator reattempt, address and RTO verified by GET and timeline | Prepaid and opt-out implemented and tested offline only this phase. No payment completion |
| M5 Operations | Native action audit, isolated console checks at two widths, filters, history, settings, takeover and release | The original dashboard action mismatch was corrected in Phase 10.2. Evaluator records remain outside the inbox and aggregate metrics. No delivered outcome metric |
| M6 Safety | Manifest boundary, TLS, masked diagnostics, explicit confirmation, negative cases, restart suppression, opt-out simulation | External notification suppression and production controls unverified |
| Bonus | Brand policy, simulator, model usage accounting and evaluation harness | Webhooks and production messaging unconnected. Billing reconciliation and external alerts absent |

## Historical baseline before live verification

Scope follows the supplied M1–M6 list, client brief, kickoff transcript, local evaluator guide and pilot pack. No separate official scoring rubric was present. Paths below are relative to backend/src for backend modules and backend/tests for test filenames.

| Requirement | Implementation | Verification | Status | Remaining limitation |
|---|---|---|---|---|
| M1 Discovery and constraints | docs/discovery.md, ARCHITECTURE.md, docs/tms-api-spec.md | Manual comparison with brief and kickoff | Documented | Pilot outcomes unmeasured |
| M2 TMS reads, pagination, deduplication | tms/client.ts, tms/ingestion.service.ts, routes/ingestion.routes.ts | ingestion.test.ts, tmsClient.test.ts | Verified offline | Authenticated manual sync exists. server.ts supports opt-in polling, tested in outreach.test.ts. No live run |
| M2 Rate limit, retry, idempotency | tms/rateLimiter.ts, tms/writeback.service.ts | tmsClient.test.ts, writeback.test.ts, --bench | Verified offline | Limit shared within process only |
| M3 Outreach within 30 minutes | server.ts, firstOutreach.ts, agent/store.ts, routes/ops.ts | outreach.test.ts and demo dashboard | Simulated | SLA deadline and retry tested locally. No external delivery or receipt |
| M3 Four languages, details and confirmation | agent/fastPath.ts, language.ts, plan.ts, templates.ts, agent.ts | intent.test.ts, agent.test.ts, evaluator.test.ts, 300-case report and 40-case holdout | Verified on known fixture set | Independent language quality and live model still pending |
| M3 Runtime model | agent/llmProvider.ts, config/env.ts | provider.test.ts, agent.test.ts | Partial | No runtime model credential, real provider untested |
| M3 One reminder and handoff | agent/store.ts, server.ts | agent.test.ts, 21 shadow scheduler cases | Verified offline | No evaluator timers or physical message delivery |
| M4 Reattempt, address, prepaid, RTO, opt-out | agent/plan.ts, tms/writeback.service.ts | evaluator.test.ts, writeback.test.ts, 224 simulated writes | Verified offline | Disposable live verification pending |
| M4 Timeline, audit and uncertain outcome | opsRead.ts, routes/ops.ts, tms/writeback.service.ts, frontend/src/Workspace.tsx | operations.test.ts, writeback.test.ts | Partial | Verify remote timeline semantics after approved live write |
| M5 Console, metrics, filters and simulation | frontend/src/Dashboard.tsx, Workspace.tsx, api.ts, opsRead.ts | operations.test.ts, frontend/tests/format.test.mjs, Phase 8 browser checks | Verified locally | Final delivery success unavailable |
| M5 Inbox continuity and human takeover | frontend/src/inboxSelection.ts, Workspace.tsx, routes/ops.ts | frontend/tests/inboxSelection.test.mjs, operations.test.ts, Chromium 1440 and 390 px | Verified | Browser check is a separate local exercise |
| M6 Privacy, isolation, validation, abuse and commercial policy | agent/guardrails.ts, piiRedactor.ts, evaluatorVault.ts, utils/logger.ts | logger.test.ts, evaluator.test.ts, agent.test.ts, operations.test.ts | Verified on test inputs | Deployment secrets and retention controls pending. Full and production audits clean |
| M6 STOP | agent/store.ts, agent/agent.ts | agent.test.ts, evaluator.test.ts, report | Verified offline | 15/15 original and 4/4 holdout STOP cases acknowledged once, then silent |
| Optional evaluation and performance | scripts/evaluate.ts, conversationService.ts | docs/evaluation-offline.json, filter smoke test | Implemented | Live approval required |
| Optional usage and cost | agent/llmProvider.ts, agent/agent.ts, opsRead.ts | provider.test.ts, agent.test.ts | Arithmetic verified | No provider billing reconciliation |
| Optional brand configuration | agent/policy.ts, routes/ops.ts, db/migrations/004_operations.sql | operations.test.ts | Implemented | Thresholds stored without external alerts |
| Optional webhooks and production messaging | No registered delivery integration | Manual review | Deferred | Pilot uses simulator and polling-capable service |

The browser regression retained the same shipment through takeover, refresh, polling, an unsent draft, manual reply and release. Explicit filter changes selected a new shipment. The 120 automated tests include four file-backed multilingual restart cases in runtime.test.ts. Browser checks and offline evaluations are counted separately. See [runtime verification](runtime-configuration.md).

See [evaluation](evaluation.md) and [security review](security-review.md) for methods and approval boundaries.
