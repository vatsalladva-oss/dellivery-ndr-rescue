# Phase 9 security and configuration review

> Historical record. Use the [current pilot runbook](pilot-security.md) and [Phase 10.2 review](phase102.md) for current configuration, limitations and publication decisions. Historical approval flags do not authorize execution.

See [the current PowerShell helper and approval procedure](runtime-configuration.md). Store keys only after approval.

## Runtime inventory

On 2026-12-24 the combined backend environment and dotenv presence check found a TMS key, with no runtime LLM key, model, provider setting, pricing overrides or evaluator encryption key. Presence does not verify a credential. No values were printed. No tenant was provisioned. A Codex subscription does not supply these runtime settings.

### Evaluator encryption

The server needs EVAL_ENCRYPTION_KEY containing standard padded Base64 for 32 random bytes. Keep one durable secret per deployment. Inject it into the backend process before startup. Never put it in the Vite environment, a command argument, source control, logs or reports.

For Windows use the guarded runtime.ps1 helper in the runbook. Use a managed vault with protected backups for deployment. Windows account protection alone does not provide disaster recovery. The example was documented only. No key was generated for the existing installation.

EvaluatorVault uses authenticated AES-256-GCM storage and tenant binding. evaluator.test.ts closes and reopens an isolated database with the same key, verifies suppression and checks rejection of missing, wrong and tampered credentials. agent.test.ts recovers interrupted actions into escalation. The actual developer database was never opened. Deployment restart verification requires the original durable key.

### Runtime model

Use process variables from a secret manager. Set LLM_PROVIDER=disabled for deterministic operation. For an authorized OpenAI account set LLM_PROVIDER=openai, LLM_MODEL to an enabled Chat Completions model supporting JSON object responses and temperature 0.1, and LLM_API_KEY to a separately provisioned runtime secret. For example, check availability of gpt-4o-mini in the target account before selection. The default base is https://api.openai.com/v1. For openai-compatible set a reviewed HTTPS LLM_BASE_URL ending in the API version, a matching deployment model ID and that service's credential. The client appends /chat/completions. Do not send a key to an untrusted endpoint. MockLlmProvider is test-only.

Missing key or model disables generation. An unset provider with both key and model can enable the default provider. Use explicit disabled when offline. LLM_TIMEOUT_MS and LLM_MAX_RETRIES default to 15000 and 2. For approved one-call tests use zero retries.

Set LLM_INPUT_COST_PER_1M_USD, LLM_OUTPUT_COST_PER_1M_USD and USD_TO_INR_RATE to current account rates. USD is (prompt tokens × input rate + completion tokens × output rate) / 1,000,000. INR is USD × exchange rate. The test uses 1,000 input and 200 output at $2/$5 and ₹80/USD, yielding $0.003 and ₹0.24. Successful agent decisions populate llm_usage_logs. Missing usage fields become zero. Failed, retried, cached or differently priced requests may differ from the provider bill. The standalone probe reports usage directly. Reconcile with provider records before financial reporting.

## Phase 9.1 dependency verification

On 25 December 2026, [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5) listed Zod before 4.6.6 as affected by memory exhaustion in constrained collection validation. No patched 3.x release was available. The isolated upgrade from 3.25.76 to 4.6.7 passed all 101 prior backend tests. The checks covered environment coercion, defaults, UUIDs, TMS schemas, evaluator and operations validation, ZodError handling and structured provider output.

A separate isolated Vitest 3.2.7 to 5.1.2 trial passed the same tests on Node 24. This resolves the previous [mock handling](https://github.com/advisories/GHSA-82fw-gwwq-j7x9) and [manual registration](https://github.com/advisories/GHSA-qxg6-89mg-rqv8) findings. @vitest/mocker is 5.1.2 and [Tinypool](https://github.com/advisories/GHSA-5gmw-xhrv-c9v3) is absent from the installed backend tree. Vitest 5 requires Node ^22.12, ^24 or >=26. Use Node 24 and reinstall from the new lockfile with npm ci.

After both stages npm audit and npm audit --omit=dev reported zero known findings on both projects. This is a point-in-time dependency check. Retain body limits, network isolation of test tooling, patch monitoring and separate production credentials.

## Historical pre-upgrade dependency audit

Both projects were checked with npm audit and npm audit --omit=dev on 2026-12-24. Results are package counts, including transitive findings.

| Scope | Installed package | Severity | Audit guidance |
|---|---|---|---|
| Backend runtime | zod 3.25.76 | High | [Oversized constrained collections](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5), affected below 4.6.6, npm proposes 4.6.7 |
| Backend development | vitest 3.2.7 | Critical | npm proposes 5.1.2 |
| Backend development | @vitest/mocker 3.2.7 | Moderate | [Mock handling](https://github.com/advisories/GHSA-82fw-gwwq-j7x9), upgrade through Vitest |
| Backend development | tinypool 1.1.1 | Critical | [Worker options](https://github.com/advisories/GHSA-5gmw-xhrv-c9v3), upgrade through Vitest |
| Frontend runtime and development | No findings | — | Repeat audit on lockfile changes |

The initial audit offered only major upgrades. The subsequent migration and results appear above. Test schema behavior, worker configuration and all endpoint contracts before accepting new locks. Retain size limits, restrict test tooling to trusted local/CI environments and deploy built backend code with production dependencies only.

## Safety checks and limitations

Evaluator and agent tests cover invalid credentials, cross-tenant isolation, masked prompts, injection attempts, commercial promises, abuse, STOP during pending actions, ambiguous and repeated confirmation, takeover and interrupted state. TMS tests cover invalid and unserviceable pins, timeout, 500, 429, duplicate dispatch and reconciliation. Provider boundary monitoring is heuristic. Neither the report nor regex screening certifies general PII protection. SQLite can contain sensitive messages and shipment data. Restrict access and retention. Keep untracked fixtures, .env, database and generated local state out of Git.

The evaluator message endpoint relies on possession of a conversation UUID. Restrict evaluator access to trusted callers. Operations sessions are in memory. STOP acknowledgment is issued once from the successful opt-out transaction. Later messages are suppressed.
