# Phase 10.4 | Isolated demonstration deployment

**Status** Local rehearsal passed. Hosting authorization and private configuration are pending. No verified public URL yet. Keep the README free of placeholder links. Phase 10.5 awaits cloud verification.

## Platform decision

[Railway Free](https://docs.railway.com/pricing/free-plan) includes a recurring $5 usage allowance, one 0.5 GB persistent volume, 1 vCPU and 0.5 GB RAM per service. Confirm the account shows Free, no payment method, no automatic upgrade and a stop on exhaustion. A temporary trial alone is insufficient. Free services can sleep after 5–10 minutes without outbound traffic. Allow a warm-up health request before evaluation. Cold start and resource consumption are unmeasured. Exhaustion interrupts access until renewal. Expenditure so far ₹0. Never upgrade to restore availability.

[Render Free](https://render.com/docs/free) and [Koyeb Free](https://www.koyeb.com/docs/reference/instances) lack persistent disks for this service. [Oracle](https://www.oracle.com/cloud/free/faq/) requires card verification. [alwaysdata](https://www.alwaysdata.com/en/offers/) has a smaller personal memory allowance. Railway combines [GitHub deployment](https://docs.railway.com/deployments/github-autodeploys), [managed HTTPS](https://docs.railway.com/networking/public-networking), [encrypted storage](https://docs.railway.com/enterprise/security) and [sealed variables](https://docs.railway.com/variables). Restrict project membership and log access. No outbound API access required at runtime. Builds need public package and image registries.

## Provisioning

1. Create an empty Free project and one empty service. Attach one [volume](https://docs.railway.com/volumes/reference) at `/app/backend/data`. Use a fresh volume. Never import local databases, fixtures or credentials.
2. Generate three independent random 32-byte values in standard padded Base64 privately. Securely retain them and seal each as a service variable named `OPS_PASSWORD`, `DATA_ENCRYPTION_KEY` and `EVAL_ENCRYPTION_KEY`. Keep them stable across redeploys. No other secrets. Railway supplies PORT. The Dockerfile sets production, one worker, public bind address, dedicated database path, disabled messaging, polling and provider, zero retries and the retained free-only model.
3. Connect only the published repository on main at root. Use the Dockerfile and railway.toml defaults without build/start overrides. Disable unattended future deployments. Use one replica and no overlapping workers. Generate an HTTPS domain targeting PORT. Check /health before login.
4. Both builds use Node 24 Debian and npm ci with locked dependencies, then npm run build. Backend includes native compilation tools and SQL migrations. The final stage checks better-sqlite3 in memory. Only compiled output and runtime dependencies ship. No secret build arguments. The entrypoint checks the mount and path, sets directory mode 0700, then drops privileges to node for `node dist/cloud.js` with umask 077. Missing protection fails startup. Do not substitute npm start.

## Security and contracts

Express serves only the six SPA routes, root and built assets. Same-origin fetch needs no CORS permissions. CSP restricts scripts and connections to self, permits inline styling and blocks framing. HSTS, nosniff, no-referrer and no-store headers apply. API logs use error level. Check platform access logs separately before allowing capability IDs. The login limit is ten failures per minute per process. Random, hashed in-memory sessions last eight hours at most and end on logout or restart. No separate session-secret variable. Evaluator and chat share 120 requests per minute by default and a 16 KiB JSON limit. Other JSON is bounded at 64 KiB. Static traffic and health checks have no application-level flood protection.

SQLite stores encrypted fields, conversation state, audit, idempotency and WAL/SHM together on the volume. Synthetic records persist. Default message retention is indefinite, so enter only fictitious text. The existing Gemini ledger path is on the same volume, unused here. No independent quota is available. Keep gemini-3.5-flash-lite disabled. Before any separately approved activation, stop all other consumers, account for a full rolling 24 hours, preserve ledger history and billing locks and verify a single shared ledger with 10 RPM, 200,000 TPM and 450 requests per rolling day. Never enable billing or fallback.

| Resource | Relative to pending HTTPS origin |
|---|---|
| Application | / |
| Dashboard | /dashboard |
| Health | /health |
| Evaluator base | /api/eval |
| Start | POST /api/eval/conversations |
| Message | POST /api/eval/conversations/{id}/messages |

Valid evaluator calls receive 503 EVALUATOR_CLOSED after contract validation. No credentials should be submitted. There is no runtime switch to open live access. A separately approved release must bind the existing ConversationService to an isolated authorized tenant and store, enforce a time window, verify the HTTPS allowlist and notification suppression, restrict actions, protect logs, and test the unchanged contracts before opening. Close the window and verify rejection at expiry. IDs are bearer capabilities. Caller identity is not established. No real WhatsApp, polling or write-back. Live prepaid conversion and STOP synchronization are unverified. Notification suppression remains unknown.

## Evidence and remaining checks

- Eight frozen dataset checksums and 13 ignore checks passed. The publication candidate and built frontend had zero configured-secret or original fixture indicator matches.
- Node 24 local builds and typechecks passed. Backend 440 and frontend 5 tests passed, including three new deployment tests. All 536 offline cases passed (300 original, 40 holdout, 196 within tests). No live calls.
- Chrome at 1440 and 390 pixels loaded root and six authenticated routes without page errors or horizontal document overflow. Sign in, choose a synthetic shipment in the simulator, send a human handoff request and inspect the inbox. All shipment actions are mocked.
- Production-mode loopback restart preserved the synthetic message and invalidated the session. Five migrations, WAL, protected dashboard, login throttling, closed evaluator, malformed IDs, oversized requests, missing files and cross-origin header checks passed. Sampled logs contained no generated secrets, session token or conversation ID. Seeded mock failures can emit redacted error events.
- Docker is unavailable locally. Verify Linux image build, volume ownership, restart durability, sleep latency, HTTPS, public routes, private login, desktop/mobile interactions and actual usage after provisioning. No public deployment or live evaluator success is claimed. This is a synthetic pilot only.
