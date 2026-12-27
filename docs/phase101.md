# Phase 10.1 — offline repository and security review

**Recommendation — hold publication for cleanup. Keep the application isolated.** No staged changes, live requests, remote Git actions, installs or application changes were needed. This report is the only new review artifact. Findings describe the working tree before adding this file.

## Scope and evidence

- 57 tracked files, 28 modified (+1,280 / −830), 84 untracked non-ignored files, zero staged. The 112 candidate changes span configuration, documentation, backend services and migrations, tests, evaluation datasets, scripts and the frontend. A tracked diff alone misses the entire frontend and several backend dependencies. Review included file inventory, automated content checks and targeted source review, not an exhaustive manual audit of every line.
- Five local HEAD commits and 79 distinct blobs across locally reachable refs were inventoried. No tracked or historical fixture paths, application data directories, private environment files or database files were detected in those refs. This excludes remote-only refs, unreachable objects, forks and backups.
- Four configured sensitive values were compared in memory with Git content and 96 local build files. No exact match. Credential-pattern checks found no confirmed active secret. Example assignments and synthetic test inputs are distinct from configured values. No credential was printed. The backend environment and data, generated evaluation reports and original fixtures are ignored. The evaluator key matches the expected Base64 shape. These checks do not verify key entropy, rotation history or provider-side billing.
- A local comparison against 7,408 distinct fixture values (selected shipment identifiers, phone and address fields) found no exact matches in the Git candidate or scanned blobs. Contact-shaped strings occurred in 27 working files, primarily tests, demo and synthetic evaluations. Treat plausible synthetic numbers as sensitive outside simulation. Exact matching does not exclude transformed values, names or free-text disclosures.
- No current live security or dependency intelligence was queried. No rerun of the application or external integrations. Phase 9.8 evidence remains 423 passing tests and 536 offline cases. See [phase98.md](phase98.md).

## Before publishing the repository

1. **Remove workstation identity from documentation.** Replace absolute local paths in docs/discovery.md line 3, docs/runtime-configuration.md lines 28 and 65 and docs/tms-api-spec.md lines 272, 284 and 297 with relative paths or placeholders. Earlier history also contains local paths, including ARCHITECTURE.md. Editing the working copy cannot remove prior disclosures. Decide whether existing history is suitable for the intended audience before sharing it.
2. **Exclude generated output.** backend/.vitest/json/output.json contains a local path and is currently eligible for staging. Ignore .vitest/ and use a reviewed file list. Keep backend/data/, backend/.env, fixtures/, build products and generated reports private. The ignored Phase 9.8 files include a real sandbox manifest, request journal, evaluator database and console input. Never attach these to a public submission.
3. **Protect reproducibility.** Git core.autocrlf is true locally. backend/evaluation/.gitattributes fixes LF only for holdout.jsonl. Pin all frozen JSONL datasets to LF and verify hashes on a clean Windows checkout before release. Do not regenerate expected hashes to conceal conversion. git diff --check also reported trailing whitespace at docs/tms-api-spec.md line 9.
4. **Document prerequisites.** backend/scripts/phase98-console.cjs uses Playwright and installed Chrome. Playwright was resolved outside the project and is absent from its declared dependencies. The replay needs private artifacts. The original 300-case evaluation uses the ignored pilot pack. Document secure local provisioning and isolate optional integration checks from ordinary offline tests. Review historical scripts and stale provider/approval guidance in docs/security-review.md and docs/commit-plan.md before publishing.
5. Recheck the exact staged file list and staged content after cleanup. Nothing was staged in this review. Do not infer remote cleanliness from local scans.

## Security and deployment blockers

| Priority | Evidence and impact | Recommended control |
|---|---|---|
| High | backend/src/server.ts:92 leaves the normal listener host unspecified. backend/src/routes/conversation.routes.ts:59 and conversationService.ts:110–117 accept evaluator follow-ups using the conversation ID alone. The server retrieves the stored credential. A disclosed ID is a capability to submit customer turns. | Keep the assignment contract behind a restricted gateway, default to loopback for development, authenticate callers at the boundary, protect IDs and set request budgets. Do not expose the evaluator publicly. |
| High | config/env.ts:12–15 validates URL syntax only. The normal TMS client attaches credentials to the configured origin. The stricter sandbox origin and manifest controls belong to the Phase 9.8 harness. | Require HTTPS and an approved origin before creating credentialed clients. Keep sandbox and production credentials and write permissions separate. |
| High | agent/agent.ts:74 and agent/store.ts:128–129 persist customer messages. Ingestion stores contact/address fields. tms/writeback.service.ts:203,436 persists request and response JSON, potentially including payment links. The evaluator credential vault does not encrypt these records. | Enforce least-privilege database and backup access, encryption at rest, minimized audit fields, expiry and deletion. Preserve necessary idempotency evidence. Review retention of local test artifacts separately. |
| High | tms/client.ts:278,297,336 uses concrete request paths in retry metadata and errors. utils/logger.ts does not generally mask AWBs or standalone pincodes in strings. middleware/requestLogger.ts can log unmatched URL paths. Evaluator logging is more restricted. | Log approved route templates and error codes only. Add sentinel tests for retry, reconciliation and unknown-route logs. No live disclosure was tested or established here. |
| High | Notification isolation is unverified. Payment and STOP synchronization were offline in Phase 9.8. firstOutreach.ts uses simulated delivery. | Keep notification-sensitive operations offline until the provider documents suppression and the test tenant is verified. No production messaging or payment claim. |
| Medium | routes/ops.ts uses a shared password and process-local sessions. The saved environment has no operations password, so normal operations routes are not enabled there. Demo mode uses a separate loopback listener. | Provision individual operator identity, scoped privileges, revocation and attribution before multi-user access. Keep demo isolated. |
| Medium | opsRead.ts filters evaluator shipments and chats but counts tenant-wide action audits. Phase 9.8 observed a scheduled action with zero visible shipments in the evaluator snapshot. | Apply a common reporting scope or clearly separate evaluator metrics. Scheduled attempts are not delivered shipments. |
| Medium | The TMS limiter is process-local. Gemini uses a local persistent ledger, per-model and shared caps, billing lockout and no default free-path retries. The configured flags select billing-disabled free Gemini 3.5. The generic provider can be enabled by configuration. | Keep single-owner operation, protect configuration, forbid paid mode in free-only deployments, and coordinate limits across replicas before scaling. |

## Dependencies

Both npm ls --all --offline checks succeeded. Both projects returned zero reported findings for offline npm audit with development packages included and with them omitted. **Offline audit can return zero without usable advisory data. Current vulnerability counts remain unverified.** No live advisory lookup, dependency upgrade or lockfile rewrite occurred.

| Project | Production lock entries | Dev-only entries | Selected locked versions |
|---|---:|---:|---|
| Backend | 72 | 132 | Express 4.22.3, better-sqlite3 13.2.0, dotenv 16.6.1, Zod 4.6.7, Vitest 5.1.2 (dev) |
| Frontend | 47 | 154 | React and React DOM 19.3.1, React Router 7.18.8, Recharts 3.11.3, Vite 7.3.8 (dev) |

Counts are package entries excluding workspace roots, not unique names or guaranteed installed binaries. Resolved lockfile URLs used the npm registry and had integrity fields. Both locks flag esbuild and fsevents install scripts. This is a metadata check, not package provenance verification. Obtain a current advisory snapshot when separately authorized, assess production reachability first, then build and test tooling. Prefer compatible patched versions followed by a clean install and regression checks. Avoid forced upgrades.

## Disposition

Repository cleanup and staged review are pending. Local mock demonstration can continue with synthetic records. Production deployment, public evaluator exposure and notification-sensitive integration remain blocked. No source fixes, Git history edits, staging, commit, push or deployment were performed.
