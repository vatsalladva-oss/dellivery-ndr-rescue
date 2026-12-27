# Phase 9.2 runtime and live verification runbook

> Historical record. Use the [current pilot runbook](pilot-security.md) and [Phase 10.2 review](phase102.md) for current configuration, limitations and publication decisions. Historical approval flags do not authorize execution.

The commands in the configuration and live sections are for an approved operator. No deployment, new permanent credential, registry request, sandbox call or paid inference was authorized during preparation. Use a fresh PowerShell process per task and close it afterward. Do not use transcripts, paste secrets into command arguments, or save API responses in Git.

## Local evidence on 25 December 2026

The backend parsed the effective environment. Only presence and expected-origin comparisons were recorded. TMS_API_KEY, TMS_TENANT_ID and TMS_BASE_URL are present and the origin matches the expected sandbox. Access and tenant pairing remain unverified. Polling and model approval flags are absent. No actual .env was changed.

| Capability | Required or missing settings |
|---|---|
| Existing TMS sandbox | Keep all three current TMS settings. No further token is needed for the existing tenant. The evaluator separately accepts a TMS key in its start body. |
| Operations | OPS_PASSWORD missing. A separate 16–256 character password enables login with configured TMS. Sessions expire at eight hours or backend restart. OPS_SESSION_SECRET is currently unused. |
| Manual ingestion | INGESTION_ADMIN_KEY missing. This protects internal sync and status. The background poller does not need this key. |
| Automated outreach | TMS_POLL_ENABLED unset, defaults false. When approved, true begins immediate reads. TMS_POLL_INTERVAL_MS defaults 300000, capped at 900000. TMS_RATE_LIMIT_PER_MINUTE defaults 25, capped at 30. AGENT_REMINDER_MINUTES defaults 30. No separate messaging secret is needed for simulation. Webhook secrets are placeholders. |
| Evaluator and authenticated chat | EVAL_ENCRYPTION_KEY missing. Use the original durable secret if any encrypted records exist. |
| Model | LLM_PROVIDER, LLM_API_KEY, LLM_MODEL and pricing overrides missing. LLM_BASE_URL required only for openai-compatible. |
| Deployment | NODE_ENV defaults development. PORT defaults 3000. LOG_LEVEL defaults info. DATABASE_PATH defaults to backend/data/dellivery.db. Use a dedicated protected writable volume, backups, one server per database, TLS, restricted ingress, strong secrets, retention controls, authenticated access to evaluator routes and a same-origin /api proxy. OPS_API_ORIGIN is a Vite development proxy target only. No production environment is prepared. |

Both layers built and typechecked. All 115 backend and 5 frontend tests passed, including file reopen coverage in tests/runtime.test.ts. The four localized ADDRESS_ISSUE cases simulate initial adapter failure, reopen the database, repeat the same poll, verify one persisted greeting and job, check SLA and simulated send time, then check one reminder followed by escalation. Existing outreach tests cover COD greetings, tenant isolation, takeover and STOP. Evaluator tests use a temporary random key and check correct, wrong and tampered key recovery across database reopen. These are local restart simulations. The developer database and permanent Windows secret were never opened for this test.

The original set passed 300/300 on actions and strict acceptance. The frozen synthetic set initially scored 34/40 on actions and 30/40 strict. After fixes both were 40/40. No extra writes or duplicates were detected. See [evaluation](evaluation.md) for scoring limits. The last full and production registry audits in Phase 9.1 were clean for both projects. No cached advisory response was available. A fresh audit requires approval for registry access.

## Windows secrets — only after approval

From a fresh Windows PowerShell session, run the following from the backend directory. The helper refuses existing settings in process, user, machine or backend/.env. Never clear an existing key to bypass that check. Check any separate managed vault first. Do not initialize a new key if an older database needs its original key.

```powershell
Set-Location './backend'
# Only once for a confirmed new vault after separate authorization
.\scripts\runtime.ps1 -Task InitializeEvaluator
```

Type NEW VAULT only when authorized. This uses 32 cryptographically random bytes, standard padded Base64 and Windows DPAPI through Export-Clixml with NoClobber at %LOCALAPPDATA%\Dellivery-evaluator-v1.xml. It loads the variable into this process. In a subsequent shell on the same machine and account use the following instead.

```powershell
.\scripts\runtime.ps1 -Task RestoreEvaluator
.\scripts\runtime.ps1 -Task Operations
.\scripts\runtime.ps1 -Task Ingestion
```

The latter two prompt privately. Provision separate strong secrets from a password manager. Keep a secure recoverable backup in the authorized vault. Use a deployment secret manager for production. Never commit the XML or export the plaintext. The helper was syntax-checked only. Actual DPAPI restore awaits approval. To verify it later, start a dedicated isolated database with the restored key, create an approved disposable evaluator conversation, close the server, reopen the same database with the same key and send an unconfirmed clarification to the same protected UUID. Verify continuity and zero writes.

For the controlled sandbox session set these **only in a new test shell** after the secrets above. Keep the path separate from the existing database, and reuse this test path only with its matching key. Refuse any conflicting process settings.

```powershell
$env:DATABASE_PATH = Join-Path $env:LOCALAPPDATA 'Dellivery-sandbox-verify.db'
$env:PORT = '3210'
$env:TMS_POLL_ENABLED = 'false'
$env:TMS_MAX_RETRIES = '0'
$env:TMS_RATE_LIMIT_PER_MINUTE = '25'
$env:LLM_PROVIDER = 'disabled'
npm.cmd run build
npm.cmd start
```

Use a firewall-isolated host. The server currently listens without a loopback-only bind. Do not expose the HTTP evaluator publicly. To point a separate Vite development shell at that backend, set `$env:OPS_API_ORIGIN='http://127.0.0.1:3210'` before frontend `npm.cmd run dev`. Keep it on the demo origin 3100 during offline work. Never approve automatic polling as part of the disposable test. It would scan the existing tenant's original NDRs.

## Model setup and spend gate

In backend use `node_modules\.bin\tsx.cmd scripts/fallback-check.ts --offline` for a free dry run. The four synthetic turns reach the real agent's provider boundary. The default stub throws after checking for sentinel leakage and the intended language. This dry run measures routing only.

Only after approval, use a separate clean PowerShell window with an independently billed runtime key. No Codex subscription entitlement is assumed. Set the provider to openai or openai-compatible. The latter needs a reviewed HTTPS base ending at the API version. The provider appends /chat/completions and requires bearer auth, JSON object mode, temperature 0.1, choices[0].message.content containing schema-valid decision JSON and prompt/completion token counts for accurate estimates. Choose a supported deployment ID from the approved account. Missing model or key disables fallback. Omitted provider with a key and model can enable the default provider. Use explicit disabled for offline work.

```powershell
Set-Location './backend'
.\scripts\runtime.ps1 -Task Model
$env:LLM_PROVIDER = 'openai'
$env:LLM_BASE_URL = 'https://api.openai.com/v1'
$env:LLM_MODEL = Read-Host 'Approved model ID'
$env:LLM_TIMEOUT_MS = '15000'
$env:LLM_MAX_RETRIES = '0'
$env:LLM_INPUT_COST_PER_1M_USD = Read-Host 'USD per million prompt tokens'
$env:LLM_OUTPUT_COST_PER_1M_USD = Read-Host 'USD per million completion tokens'
$env:USD_TO_INR_RATE = Read-Host 'INR per USD'
```

After separate approval for the single probe, run only this block. Stop for provider errors, unexpected output or absent usage. Do not repeat a possibly billed call automatically.

```powershell
$env:APPROVE_PAID_MODEL = 'YES'
try { node_modules\.bin\tsx.cmd scripts/model-probe.ts --one-paid-call }
finally { Remove-Item Env:APPROVE_PAID_MODEL }
```

The four-call follow-up requires its own approval. It creates a fresh synthetic database per case, uses no real TMS and rejects dispatch through a throwing writer.

```powershell
$env:APPROVE_PAID_MODEL = 'YES'
try { node_modules\.bin\tsx.cmd scripts/fallback-check.ts --four-paid-calls }
finally { Remove-Item Env:APPROVE_PAID_MODEL }
```

| Language | Independent wording before synthetic PII markers | Expected intent |
|---|---|---|
| English | My parcel should go back to the sender, I cannot accept it. | delivery_refusal |
| Hindi | मैं बाहर था, डिलीवरी फिर भेजो जब सुविधा हो। | reattempt_scheduling |
| Hinglish | Mere paas cash nahi hai, digital se pay karna hai. | cod_to_prepaid |
| Tamil | வீட்டில் யாரும் இல்லை, பிறகு அனுப்பவும். | reattempt_scheduling |

Measure correct intents and valid structured results separately over four attempts, per-request elapsed milliseconds, prompt/completion tokens, estimated USD/INR and blocked writes. Require one fallback per turn, no synthetic phone, name, street or email sentinel in the outgoing prompt and zero shipment dispatches. The model sees sanitized vocabulary only. A failed or malformed response can be billable despite missing usage. Reconcile provider totals. No live scores are available.

Illustrative planning assumption per request is 1,000 prompt and 200 completion tokens at $0.15 and $0.60 per million, ₹85/USD. One probe is $0.00027. Four additional calls cost an estimated $0.00108. Total $0.00135 or ₹0.11475. This is not a cap or current price quote. Confirm account pricing and provider-side budget before approval.

## Controlled sandbox matrix — pending explicit approval

Use only the existing sandbox tenant. No AWBs have been nominated. Obtain an approved manifest of seven disposable, synthetic, open COD NDRs with unique simulated phones and no prior opt-out. Confirm no real delivery, notifications or payment links can reach a person. Do not use seeded records. If unavailable, request separate approval for seven POST /v1/sandbox/ndr operations with synthetic identities. Never provision a tenant.

Use one backend process and one isolated persistent database. Keep polling, external messaging and the model disabled. For each letter A–G, record initial shipment status NDR, payment mode COD, address, next attempt, opt-out flag and timeline count in protected memory. Start using POST /api/eval/conversations with awb and tms_api_key supplied privately. This triggers GET /v1/shipments/{awb} and GET /v1/ndr?awb={awb}. Require an exact AWB match and open event. Send each quoted turn separately to POST /api/eval/conversations/{id}/messages using the text field. Treat the UUID as a secret. Wait for each response. Check the proposal and audit before sending yes. Abandon the case if the proposal differs. STOP is immediate.

The table lists additional TMS requests beyond the two startup reads and one independent final GET shipment per letter. Shipment action paths are relative to /v1/shipments/{awb}/. Choose a Monday–Wednesday IST window so both target dates are within three days and outside Sunday. Replace the PIN placeholders with previously approved sandbox examples.

| Test and shipment | Initial state and turns | Additional TMS calls | Final assertions |
|---|---|---|---|
| 1. A unreachable | CUSTOMER_UNREACHABLE, no scheduled retry. “Tomorrow evening” → “yes” | POST reattempt with IST +1 evening | REATTEMPT_SCHEDULED, matching next_attempt and one REATTEMPT_SCHEDULED event |
| 2. B future | FUTURE_DELIVERY_REQUESTED, no scheduled retry. “In 2 days morning” → “yes” | POST reattempt with IST +2 morning | Same status, exact second date and morning, one new event |
| 3. C address | ADDRESS_ISSUE, synthetic old address. “Flat 18, Pilot Road, near Test Gate, <serviceable PIN>” → “yes” | GET /v1/pincodes/{pin} then POST address only if valid and serviceable | Exact line, landmark, original city and PIN, one ADDRESS_UPDATED event |
| 4. D invalid PIN | ADDRESS_ISSUE, unchanged synthetic address. “Flat 18, Pilot Road, near Test Gate, 12345” then repeat full address with a known unserviceable six-digit PIN → “yes” for that proposal only | Five digits must prompt correction locally. One GET pincode for six digits, zero address POSTs | NDR and old address unchanged, no update event. HTTP 200 with serviceable=false is a rejection |
| 5. E prepaid | COD_NOT_READY with no link. “Pay online instead” → “yes” | POST payment-mode with prepaid | PREPAID_PENDING, HTTPS link present and one PAYMENT_LINK_SENT event. Do not log the link |
| 6. F return | CUSTOMER_REFUSED, still open. “Cancel this order” → “yes” | POST rto with confirmed reason | RTO_CONFIRMED status and one RTO_CONFIRMED event |
| 7. G STOP | CUSTOMER_UNREACHABLE. “Tomorrow evening” → “STOP” → “STOP” → “yes” | POST opt-out exactly once. Never POST reattempt | opted_out true, one CUSTOMER_OPTED_OUT event, first STOP acknowledged, then silence. Pending action cleared |
| 8. A duplicate | After A resolves, repeat “yes” on the same UUID | No second action from the agent. Optional raw idempotency replay only with separate approval, identical body and original key, followed by another GET | Same schedule, one audit success and one courier event. A fresh key is prohibited |
| 9. A–G timeline | No additional turns | Use the seven final GETs above | Compare exact event type, details, count, AWB and resulting fields against the baseline and local audit. Do not rely solely on timeline length |
| 10. A and B isolation | After proposals but before confirmation, restart with same protected key. Try A's evaluator UUID on bearer chat with a synthetic invalid credential, then resume A and B through the correct endpoint | Negative channel check returns 404 locally. No extra upstream calls expected. Reuse the planned confirmations | Separate UUIDs, correct decrypted credential, no swapped payloads. A wrong evaluator UUID holder cannot be authenticated by this API. Restrict ingress. Cross-tenant checks remain mocked with separate synthetic credentials |

Expected routine TMS volume is 14 startup reads + 2 PIN reads + 6 writes + 7 verification reads = **29 requests**. Separately approved provisioning adds seven. Optional raw replay plus verification adds two. Maximum planned total is **38**, excluding failures or reconciliation. Split across windows and wait at least 61 seconds between batches of at most 20 requests including manual calls. No other clients may consume the same key concurrently. The limit is 30/minute/key. The server limiter cannot coordinate separate processes or manual GETs. No TMS tariff was supplied. External TMS cost is unknown. The model budget is separate.

Abort on mismatched IDs, unexpected state, secrets in output, 429, timeout, 5xx or uncertain writes. Honor Retry-After and reconcile before any further request. Maintain original audit keys. Do not automatically repeat, run the 300 cases live, or use a fresh in-memory run to reconcile a previous mutation. These are manual procedures requiring approval. The generic live evaluator deliberately disallows address fixture dispatch and uses a transient database.

