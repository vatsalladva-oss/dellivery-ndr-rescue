# Phase 10.3 — publication review

The repository owner approved retaining the existing history. Earlier commits contain workstation directory references and personal author metadata. The current documentation omits those details. The local Git email and both effective commit identities matched the owner-provided GitHub noreply address. No global settings or earlier commits were changed. Before staging, local main, its upstream origin/main and the GitHub main tip agreed. The fetch and push URLs matched the approved repository.

## Review of the 14 deferred files

All 14 are excluded from this release, retained locally and unnecessary for the assignment's offline workflow. The review found source or planning material rather than embedded private credentials, original customer records, generated run results or workstation paths. Some tools read private configuration or create local journals at runtime. Their historical references in reports are evidence of past work, not instructions to run them.

| Local file | Decision | Purpose and rationale |
|---|---|---|
| backend/scripts/compare971.ts | Exclude | Paired live model comparison. Preserve its results and frozen synthetic inputs instead. |
| backend/scripts/diagnose-gemini.ts | Exclude | Provider network diagnostics. Not needed for installation or offline testing. |
| backend/scripts/fallback-check.ts | Exclude | Historical paid fallback check. Outside the free-only pilot scope. |
| backend/scripts/model-probe.ts | Exclude | Connection probe with model access. No probe is needed for grading. |
| backend/scripts/phase93.ts | Exclude | First live multilingual run. Preserve the report and synthetic cases. |
| backend/scripts/phase95.ts | Exclude | Independent holdout runner. Preserve the frozen data and results. |
| backend/scripts/phase97.ts | Exclude | Live evaluation runner. Preserve the frozen data and results. |
| backend/scripts/phase973.ts | Exclude | Model verification runner. Preserve synthetic evidence. |
| backend/scripts/phase974.ts | Exclude | Hindi validation runner. Retain the published cases and report. |
| backend/scripts/phase975.ts | Exclude | One-time validation runner with incident continuation. Not a regression prerequisite. |
| backend/scripts/phase977.ts | Exclude | Budgeted acceptance runner. Retain the results and frozen input. |
| backend/scripts/phase98.cjs | Exclude | Live write-capable integration harness. Depends on private local artifacts. |
| backend/scripts/runtime.ps1 | Exclude | Windows-specific secret provisioning helper. Use the portable pilot guide. |
| docs/commit-plan.md | Exclude | Superseded planning artifact. The manifest below replaces it. |

## Security and reproducibility

- The pre-staging scan checked configured credentials, credential-like literals, workstation identity, sensitive filenames and 7,408 selected indicators from the supplied private fixtures. No confirmed secret or original indicator matched. Contact-shaped examples are synthetic. Sample configuration contains no populated secrets. This is a bounded scan, not a guarantee against transformed data.
- Thirteen Git exclusion checks covered environment files, fixtures, databases, SQLite sidecars, ledgers, manifests, journals, logs and generated browser, test, dependency and build artifacts. These private and generated categories are outside the changed-file count. No redistribution permission for the original fixture pack was established. Authorized evaluators can supply it privately as explained in the [README](../README.md).
- Both typechecks and builds passed. Backend 437/437 and frontend 5/5 passed. All 536 offline cases passed, including 300 original, 40 holdout and 196 development cases within automated tests. Standalone reports showed zero errors, unauthorized writes, duplicates or observed provider PII incidents. Evaluator contract tests ran in the backend suite. All eight frozen JSONL digests matched [recorded checksums](phase102.md).
- No Gemini or live TMS calls were made during this review. Index verification must match every listed path and rescan the full proposed tree before commit. Publication uses a normal fast-forward push only.

## Assignment evidence and limitations

| Requirement | Evidence |
|---|---|
| M1 Discovery | [Discovery](discovery.md) and [architecture](../ARCHITECTURE.md) identify the problem, constraints and pilot scope. |
| M2 Reliable integration | TMS client, rate limiter, ingestion, idempotency and [sandbox results](phase98.md). |
| M3 Conversation agent | Four languages, local rules, optional protected classification and [synthetic evaluation](phase977.md). |
| M4 Write-back | Live evaluator verification covers reattempt, address correction and RTO. Live prepaid conversion and STOP synchronization remain unverified. |
| M5 Operations | Dashboard, scoped metrics, inbox, takeover, simulator and audit. Scheduled attempts do not establish delivery. |
| M6 Safety | [Capability contract](evaluator-api.md), [security controls](pilot-security.md), privacy tests and offline suppression. |

The pilot is suitable for public source review and isolated demonstration. Simulated outreach does not prove external delivery. External TMS notification suppression is unknown. No client business targets or production readiness are claimed. Review ingress restrictions, key management, legacy plaintext retention, single-instance storage, shared operator identity and provider notification controls before deployment.

## Publication manifest

The 109 paths below are the explicit change set. The 24 unchanged tracked files, including earlier migrations, remain in the repository. The complete resulting source tree has 133 files. No other untracked file is included.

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
docs/phase103.md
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

Commit subject — `feat: complete multilingual NDR rescue pilot with evaluation and security hardening`.
