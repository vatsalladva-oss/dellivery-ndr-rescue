# Phase 10.2 — publication and security review

**Disposition:** working tree prepared for review. Hold public release until the repository owner decides how to handle historical workstation paths and the manual-review list. No staging, commit, history rewrite, push or deployment. [Pilot runbook](pilot-security.md) covers setup and limitations.

## Changes since Phase 10.1

- Replaced personal absolute links and commands with portable paths. Added ignore rules for private configuration, local evidence, databases and sidecars, journals, test output, browser artifacts and logs. Original fixtures and private artifacts remain on disk. LF attributes cover all frozen evaluation JSONL files. Git whitespace check passed.
- Configuration and the TMS client validate the exact approved HTTPS sandbox origin before dispatch. No embedded credentials, other ports, alternate paths or redirect following. Mock-only reserved origins require injected transport. TLS bypass is rejected on the live path. Normal server operations and evaluator use one per-key rate limiter. No Gemini ledger reset or model change.
- Preserved the two evaluator JSON contracts and required no new header or cookie. UUIDv4 capabilities have absolute expiry, strict format, generic denial, 16 KiB body limit, 2,000-character messages and a shared request cap. Existing external-ID deduplication, turn locks, STOP suppression and persistent write idempotency remain. The text-only contract cannot reliably deduplicate every repeated nonterminal utterance. Possessing an ID can authorize turns. Protect the ingress and URLs.
- Separate DATA_ENCRYPTION_KEY enables authenticated encryption of new sensitive fields. AES-256-GCM context binds state and messages to conversations, contact fields to tenant and shipment, and write evidence to tenant and key. The server checks the key on restart, requires it in production and never generates a replacement. The existing credential vault is independent. Tested on isolated databases including serialized copies. No migration of developer data. Legacy rows, phone numbers, city, pincode, other metadata and backups need additional protection. Optional terminal message expiry preserves active state, unresolved work, opt-out and replay records. Off by default.
- Replaced dynamic retry paths, restricted logger string metadata and exception content, and removed protected input excerpts from historical runner output. Raw event data and URLs must also be excluded at proxies and downstream sinks. Application-managed messaging is simulation only. No verified external notification suppression at the TMS.
- Login uses fixed-size timing-safe comparisons, a failure cap and revocable, expiring memory sessions stored as digests. No authentication cookies or cross-origin grants. Responses include anti-framing, content-type, referrer, resource and cache protections. Shared password and process-local identity are pilot limitations. Default bind is loopback. WEB_CONCURRENCY rejects multiple workers, but cannot prevent a separate process or replica. Use one instance with durable local storage only.
- Dashboard aggregates use one tenant-scoped filtered set across brand, attempted date in IST, TMS status and conversation state. Evaluator actions stay outside normal dashboard totals. The separate audit intentionally retains tenant evidence. Distinct contacted and responding customers, confirmed changes, RTO, escalations, opt-outs and median resolution are separate. No inferred delivery or cost per successful rescue.

## Regression and evidence

Backend 437/437 and frontend 5/5 passed, 442 total including 19 additions. Both builds and both typechecks passed. All 536 offline cases passed (300 original, 40 holdout, 196 development in the test suite). The three earlier Tamil replays also remain in the suite. The two standalone reports had zero errors, unauthorized writes, duplicate writes or provider PII incidents. Security checks covered origin and redirect boundaries, encrypted retry and expiry, key mismatch, nested and retry logs, enumeration responses, request limits, operations access and metrics. This is bounded test evidence, not a guarantee against all leaks.

**Phase 9.8 evidence exists.** The private request journal records 123 earlier attempts and verified reattempt, address update and RTO events. The local manifest, snapshot and console input are present. A read-only snapshot replay showed zero eligible NDRs, zero scheduled actions and three separate audits before projection. An in-memory operations projection showed four records with one schedule, one correction and one return. Desktop and mobile loopback checks passed on all six routes at 1440 and 390 pixels. The projection is not native evaluator-to-inbox sync. Live payment conversion, actual payment-link return and upstream STOP synchronization were not verified in Phase 9.8. Provider notification suppression, actual delivery, real outreach, a second live tenant and forced outage/replay behavior remain unverified. See [Phase 9.8](phase98.md).

No live TMS or Gemini calls in Phase 10.2. No payments or real messaging. The only external service used was the npm registry for approved read-only advisory lookups.

## Dependency advisory results

The npm bulk advisory endpoint returned HTTP 200 and no affected package entries for 197 distinct backend and 200 frontend public registry package names on 2026-12-27 UTC (runner clock). Only public dependency names and locked versions were submitted. The frontend query included six bundled WASM entries. The first local validation stopped before submitting the frontend set, then those bundled dependencies were identified and included.

| Lockfile | Production entries / reported findings | Dev-only entries / reported findings |
|---|---:|---:|
| Backend | 72 / 0 | 132 / 0 |
| Frontend | 47 / 0 | 154 / 0 |

Counts exclude roots. No security patch was indicated, no dependency changes or forced fixes. This snapshot does not establish future safety, package provenance or the security of separately installed browser tooling.

## Frozen input verification

All eight raw file digests matched pre-existing references in reports, tests or runners. No baseline was replaced. Git reported LF content and LF checkout rules on all eight.

```text
comparison971.jsonl a45bc9638e29ef793d2e78f95ec2ad31aed64c0004f46b7b122646f28c42aabc
holdout.jsonl d1c32c05450d5d165c6aec887be48b4dc6358624a9b9c97dfd389269c5b30cad
holdout94.jsonl 76ffa904911f1bf93f26268367c89c1cfc5c7c8d8cf4aca553a4e2aa919f06a2
holdout96.jsonl bd24f25e72e4aea5ee32ee8b2d4bd167a7fc2b49298ab1f8c9ba9338d027227c
holdout973.jsonl 8a2a9be88377dcd8efb376bbf42729da4fedbdc235b4b9f1e694f363ec8f8f2e
holdout974.jsonl a77a18ddc1ee1bd5eb4c6dfb085a256cc37b2ce2afab1d564bebb4bd4dd5c65c
holdout975.jsonl 2c8a4b758ee918c7b3ed8a258d7db9e4a423c4d5dd94d9be4fabe78b13c316c9
holdout976.jsonl 39593d67ffd1a9d9fe19ffcb0b01ea3eb67b2bfafad18cd0bfd9183c370051f9
```

## Repository scan

Current configured values and 7,408 selected fixture indicators were compared against tracked and non-ignored files, local reachable history and builds without emitting their values. No exact matches, confirmed credential literals, tracked private fixtures, local ledgers or databases detected. Contact-like examples in synthetic test data are not approved recipients. Exact scans cannot rule out transformed data or free-text disclosures. Five local commits and 79 distinct reachable blobs were reviewed. Workstation identity remains in historical versions of ARCHITECTURE.md, docs/discovery.md and docs/tms-api-spec.md. No remote-only content was checked. Do not publish that history without a deliberate decision. No staging performed.

## Explicit proposed staging manifest

33 modified and 89 untracked files including this report. Each candidate appears once below. This list supersedes earlier plans. Recheck the precise diff before any future staging.

### Include in public repository (108)

```text
.env.example
.gitignore
ARCHITECTURE.md
README.md
backend/evaluation/.gitattributes
backend/evaluation/comparison971.jsonl
backend/evaluation/holdout.jsonl
backend/evaluation/holdout94.jsonl
backend/evaluation/holdout96.jsonl
backend/evaluation/holdout973.jsonl
backend/evaluation/holdout974.jsonl
backend/evaluation/holdout975.jsonl
backend/evaluation/holdout976.jsonl
backend/evaluation/phase93.ts
backend/evaluation/regression94.ts
backend/evaluation/regression96.ts
backend/package-lock.json
backend/package.json
backend/scripts/evaluate.ts
backend/scripts/phase98-console.cjs
backend/src/agent/agent.ts
backend/src/agent/availability.ts
backend/src/agent/fastPath.ts
backend/src/agent/freeGemini.ts
backend/src/agent/geminiTransport.ts
backend/src/agent/guardrails.ts
backend/src/agent/language.ts
backend/src/agent/llmProvider.ts
backend/src/agent/piiRedactor.ts
backend/src/agent/plan.ts
backend/src/agent/policy.ts
backend/src/agent/prompts.ts
backend/src/agent/store.ts
backend/src/agent/structuredDecision.ts
backend/src/agent/tamilContext.ts
backend/src/agent/templates.ts
backend/src/app.ts
backend/src/config/env.ts
backend/src/conversationService.ts
backend/src/db/migrations/004_operations.sql
backend/src/db/migrations/005_polling_outreach.sql
backend/src/demo.ts
backend/src/firstOutreach.ts
backend/src/middleware/requestLogger.ts
backend/src/opsRead.ts
backend/src/privacy.ts
backend/src/routes/conversation.routes.ts
backend/src/routes/ops.ts
backend/src/server.ts
backend/src/tms/client.ts
backend/src/tms/ingestion.service.ts
backend/src/tms/origin.ts
backend/src/tms/writeback.service.ts
backend/src/utils/logger.ts
backend/tests/agent.test.ts
backend/tests/evaluator.test.ts
backend/tests/freeGemini.test.ts
backend/tests/operations.test.ts
backend/tests/outreach.test.ts
backend/tests/phase94.test.ts
backend/tests/phase96.test.ts
backend/tests/phase971.test.ts
backend/tests/phase973.test.ts
backend/tests/phase974.test.ts
backend/tests/phase975.test.ts
backend/tests/phase976.test.ts
backend/tests/provider.test.ts
backend/tests/runtime.test.ts
backend/tests/security102.test.ts
backend/tsconfig.json
docs/discovery.md
docs/evaluation.md
docs/evaluator-api.md
docs/phase101.md
docs/phase102.md
docs/phase93.md
docs/phase94.md
docs/phase95.md
docs/phase96.md
docs/phase97.md
docs/phase971.md
docs/phase972.md
docs/phase973.md
docs/phase974.md
docs/phase975.md
docs/phase976.md
docs/phase977.md
docs/phase98.md
docs/pilot-security.md
docs/requirements-checklist.md
docs/runtime-configuration.md
docs/security-review.md
docs/tms-api-spec.md
frontend/index.html
frontend/package-lock.json
frontend/package.json
frontend/src/Dashboard.tsx
frontend/src/Workspace.tsx
frontend/src/api.ts
frontend/src/format.ts
frontend/src/inboxSelection.ts
frontend/src/main.tsx
frontend/src/style.css
frontend/src/ui.tsx
frontend/tests/format.test.mjs
frontend/tests/inboxSelection.test.mjs
frontend/tsconfig.json
frontend/vite.config.ts
```

### Requires manual review (14)

Hold these paths out of automatic inclusion. Historical runners can invoke live services or consume private configuration. Review execution gates, intended audience and reproducibility. The historical commit plan contains superseded instructions.

```text
backend/scripts/compare971.ts
backend/scripts/diagnose-gemini.ts
backend/scripts/fallback-check.ts
backend/scripts/model-probe.ts
backend/scripts/phase93.ts
backend/scripts/phase95.ts
backend/scripts/phase97.ts
backend/scripts/phase973.ts
backend/scripts/phase974.ts
backend/scripts/phase975.ts
backend/scripts/phase977.ts
backend/scripts/phase98.cjs
backend/scripts/runtime.ps1
docs/commit-plan.md
```

### Exclude as private or generated

- backend/.vitest/json/output.json was untracked before cleanup. It is generated and contains a local path. It is now ignored.
- backend/.env and local environment variants contain keys or host configuration. Only the blank public template is intended for publication.
- fixtures/ contains the private pilot pack and original records. docs/evaluation-*.json contains generated execution evidence.
- backend/data/ includes the developer database and sidecars, evaluator vault, quota ledger, historical runs, phase98-attempts.jsonl, phase98-manifest.jsonl, phase98-eval.sqlite and phase98-ops.json. They contain private identifiers, credentials in encrypted form, runtime state or local evidence.
- Dependency directories, dist/build outputs, coverage, logs, browser traces, screenshots and test reports are reproducible or may disclose private state. Ignore checks covered representative paths. No original record or evidence was deleted.

## Readiness

Local synthetic demonstration is ready. Controlled deployment remains conditional on private keys, protected ingress, encrypted storage, single-instance ownership, a reviewed retention policy and authorized sandbox boundaries. The manual runner review and historical identity decision precede public release. Production is not ready. Require individual operator identity, stronger ingress controls, provider notification guarantees, data lifecycle validation and operational testing before wider use.
