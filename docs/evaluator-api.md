# Evaluator and customer chat API

Run the backend from the repository root. The examples below use synthetic identifiers. Replace the AWB with an authorized open NDR. Use HTTPS outside localhost. Keep request bodies, bearer headers, payment links and conversation IDs out of proxy and application logs.

## Configuration

- Set `EVAL_ENCRYPTION_KEY` to the standard padded Base64 encoding of 32 cryptographically random bytes. Keep this separate from all TMS and LLM credentials. Use the same secret and SQLite file across restarts. Back up the secret separately in a secret manager. Changing it without migrating records loses access to prior credentials and changes tenant identities.
- `TMS_BASE_URL` selects the trusted TMS origin. Use the verified sandbox default or configure a trusted HTTPS origin. The evaluator never substitutes `TMS_API_KEY` or `TMS_TENANT_ID`. The client uses the shared per-key limiter, request timeout and retry settings.
- `DATABASE_PATH` selects the SQLite file. The server runs migrations on startup. Use a separate test database for manual evaluation. `PORT` defaults to 3000.
- The optional LLM fallback uses `LLM_PROVIDER`, `LLM_MODEL`, `LLM_API_KEY` and, for openai-compatible, `LLM_BASE_URL`. Set the provider to disabled for deterministic-only tests. Ambiguous input can escalate.

## POST /api/eval/conversations

Send application/json. Body fields are required and additional fields are rejected. AWBs have 1–80 ASCII letters, digits, hyphens or underscores and begin with a letter or digit. The key is 1–512 printable non-space ASCII characters. TMS decides whether it is valid.

```json
{"awb":"TEST-1","tms_api_key":"<supplied-key>"}
```

The server authenticates GET /v1/shipments/{awb} and GET /v1/ndr?awb={awb}. It selects the latest matching open attempt. It never loads fixtures. Example HTTP 200 for a Demo COD order with an unreachable recipient follows.

```json
{"conversation_id":"cf0dc154-9700-40a8-8423-97483837462b","messages":[{"text":"Hi! We tried delivering your Demo COD order (₹100) but couldn't reach you. Would you like to schedule a re-attempt (today to 3 days ahead, no Sundays; morning/afternoon/evening)? Reply STOP to opt out."}]}
```

A repeated start for the same open event returns the existing ID and an empty messages array. Prior opt-out suppresses the greeting.

## POST /api/eval/conversations/{id}/messages

The UUID from creation is a bearer capability. Anyone with this ID can send evaluator turns. Protect it as a secret. The body accepts only text with 1–2000 characters, excluding blank messages.

```json
{"text":"tomorrow morning"}
```

HTTP 200 example assuming 24 December 2026 IST

```json
{"messages":[{"text":"Please confirm: Redelivery 2026-12-25 morning. Reply YES to proceed or NO to change."}]}
```

Only the new customer-facing messages appear. No history, model metadata or TMS response is included. A confirmed action runs synchronously before the response. HTTP 200 records a processed turn. Read the response to distinguish a proposal, verified success or human escalation.

### Example flows

These are illustrations. Confirmation and STOP can modify TMS. Use mocks unless live writes are authorized.

| Input sequence | Result |
|---|---|
| tomorrow → morning → yes | After verification, “Confirmed! Your delivery re-attempt has been scheduled (Redelivery 2026-12-25 morning).” for the example date |
| कल सुबह → हाँ | Hindi scheduling with IST date and Sunday checks |
| Flat 1, near Example, 12345 → corrected six-digit PIN → yes | Address fields remain local. TMS validates serviceability before the update. An unsupported PIN requires correction and fresh consent. |
| ஆன்லைன் கட்டணம் → ஆம் | Tamil consent followed by a verified payment link |
| nahi chahiye → haan | Hinglish return confirmation followed by RTO |
| STOP | Immediate persistent suppression and awaited opt-out sync. Returns `{"messages":[]}` even if sync needs retry. |
| Cricket score / refund request / abuse | Redirect, refuse unauthorized promises or politely end the chat |

### Simulator API

Use `POST /api/chat/conversations` with `{"awb":"TEST-1"}`, then `POST /api/chat/conversations/{id}/messages` with `{"text":"tomorrow morning"}`. Supply `Authorization: Bearer <supplied-key>` on both. Response shapes match the evaluator. Use a trusted server-side adapter for future browser clients. Never bundle TMS credentials in frontend code. Chat IDs cannot be used on the evaluator route. An event already started on another channel returns 409.

## Errors

```json
{"error":{"code":"CONVERSATION_NOT_FOUND","message":"Conversation not found"}}
```

| Status | Meaning |
|---|---|
| 400 / 413 | Invalid JSON, missing fields, bad AWB, blank or oversized text, or body above 1 MiB |
| 401 | TMS refused credentials at start, or simulator bearer missing |
| 404 | Unknown shipment, missing open NDR, unknown conversation or mismatched simulator tenant |
| 409 | Inactive shipment, channel conflict or concurrent turn. Wait for the current response and review before retrying. |
| 429 | Upstream rate limit after retries |
| 500 / 502 | Internal processing failure or unexpected TMS response |
| 503 / 504 | Missing or unreadable credential configuration, unavailable TMS or timeout |

Write failures use the agent's customer-facing recovery flow. Uncertain outcomes are reconciled through a shipment read and otherwise escalated. Never infer that a timeout means a booking failed.

## Isolation and operations

The documented TMS reads expose no stable tenant identifier. A domain-separated HMAC-SHA-256 fingerprint of the supplied key provides a stable local namespace for this deployment. Distinct keys, even for the same upstream account, have separate local data. AES-256-GCM uses a separate derived key, a fresh 12-byte nonce and tenant-bound authenticated data. Only ciphertext, nonce and tag are stored with the tenant ID. Missing configuration or failed authentication of ciphertext blocks recovery.

Use one Express process per SQLite database. Overlapping turns return 409. STOP takes priority, but cannot recall an already dispatched write. Audit records and customer messages may contain private data. Restrict database access. Only newly generated replies return through these APIs. Outbound reminders are disabled for evaluator and simulator sessions.

## Windows PowerShell

For offline verification from the repository root, use the mocked tests. No TMS key is needed.

```powershell
Set-Location .\backend
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd test -- tests/evaluator.test.ts
```

For a manual sandbox read, use a dedicated local database. In the first PowerShell window, from the repository root, generate a process-only secret once. Keep this shell open and use only the final start command when restarting. For persistent deployments inject the original secret from a secret manager instead.

```powershell
Set-Location .\backend
$env:EVAL_ENCRYPTION_KEY = node -e "process.stdout.write(require('node:crypto').randomBytes(32).toString('base64'))"
$env:DATABASE_PATH = './data/manual-eval.db'
$env:LLM_PROVIDER = 'disabled'
$env:PORT = '3000'
npm.cmd run build
npm.cmd start
```

In a second PowerShell window, run the following. It reads a real shipment and persists a local proposal. It does not confirm or opt out. Use a fresh open event. Do not share the returned ID.

```powershell
$base = 'http://localhost:3000/api/eval/conversations'
$awb = Read-Host 'Authorized open AWB'
$secure = Read-Host 'Evaluator TMS key' -AsSecureString
try {
  $body = @{awb=$awb; tms_api_key=[Net.NetworkCredential]::new('', $secure).Password} | ConvertTo-Json -Compress
  $session = Invoke-RestMethod -Method Post -Uri $base -ContentType 'application/json' -Body $body
} finally {
  $body = $null
  $secure.Dispose()
}
$session.messages
$uri = "$base/$($session.conversation_id)/messages"
$proposal = @{text='tomorrow morning'} | ConvertTo-Json -Compress
Invoke-RestMethod -Method Post -Uri $uri -ContentType 'application/json' -Body $proposal
```
