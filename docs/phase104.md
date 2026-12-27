# Phase 10.4 | Isolated demonstration deployment

**Deployed on Railway Trial on 27 December 2026.** [Application](https://dellivery-ndr-rescue-production-5d215ad8.up.railway.app) · [Dashboard](https://dellivery-ndr-rescue-production-5d215ad8.up.railway.app/dashboard) · [Health](https://dellivery-ndr-rescue-production-5d215ad8.up.railway.app/health) · [Evaluator base](https://dellivery-ndr-rescue-production-5d215ad8.up.railway.app/api/eval) (closed).

## Platform decision

The verified Trial workspace has no payment method and stops on exhaustion of the one-time $5 grant or after 30 days, approximately 26 January 2027, whichever comes first. No billing or upgrade authorized. [Railway Free](https://docs.railway.com/pricing/free-plan) is a separate transition with a documented $5 monthly allowance. Recheck actual eligibility before switching.

[Render Free](https://render.com/docs/free) and [Koyeb Free](https://www.koyeb.com/docs/reference/instances) lack persistent disks for this service. [Oracle](https://www.oracle.com/cloud/free/faq/) requires card verification. [alwaysdata](https://www.alwaysdata.com/en/offers/) has a smaller personal memory allowance. Railway combines [GitHub deployment](https://docs.railway.com/deployments/github-autodeploys), [managed HTTPS](https://docs.railway.com/networking/public-networking), [encrypted storage](https://docs.railway.com/enterprise/security) and [sealed variables](https://docs.railway.com/variables). Restrict project membership and log access. No outbound API access required at runtime. Builds need public package and image registries.

## Provisioning

1. Use the existing authorized project and one empty service. Attach one [volume](https://docs.railway.com/volumes/reference) at `/app/backend/data`. Use fresh storage only on initial provisioning. Never import local databases, fixtures or credentials.
2. Generate three independent random 32-byte values in standard padded Base64 privately. Securely retain them and seal each as a service variable named `OPS_PASSWORD`, `DATA_ENCRYPTION_KEY` and `EVAL_ENCRYPTION_KEY`. Keep them stable across redeploys. No other secrets. Railway supplies PORT. The Dockerfile sets production, one worker, public bind address, dedicated database path, disabled messaging, polling and provider, zero retries and the retained free-only model.
3. Connect only the published repository on main at root. Select Dockerfile explicitly and mirror railway.toml in the dashboard (HTTP /health, 120 seconds, two retries on failure) because new services cannot rely on legacy config as code. Leave build and startup overrides empty. A push to main may redeploy and clear sessions. Use one replica and no overlapping workers. Generate an HTTPS domain targeting PORT. Check /health before login.
4. Both builds use Node 24 Debian and npm ci with locked dependencies, then npm run build. Backend includes native compilation tools and SQL migrations. The final stage checks better-sqlite3 in memory. Only compiled output and runtime dependencies ship. No secret build arguments. The entrypoint checks the mount and path, sets directory mode 0700, then drops privileges to node for `node dist/cloud.js` with umask 077. Missing protection fails startup. Do not substitute npm start.

## Security and contracts

Express serves only the six SPA routes, root and built assets. Same-origin fetch needs no CORS permissions. CSP restricts scripts and connections to self, permits inline styling and blocks framing. HSTS, nosniff, no-referrer and no-store headers apply. API logs use error level. Check platform access logs separately before allowing capability IDs. The login limit is ten failures per minute per process. Random, hashed in-memory sessions last eight hours at most and end on logout or restart. No separate session-secret variable. Evaluator and chat share 120 requests per minute by default and a 16 KiB JSON limit. Other JSON is bounded at 64 KiB. Static traffic and health checks have no application-level flood protection.

SQLite stores encrypted fields, conversation state, audit, idempotency and WAL/SHM together on the volume. Synthetic records persist. Default message retention is indefinite, so enter only fictitious text. The existing Gemini ledger path is on the same volume, unused here. No independent quota is available. Keep gemini-3.5-flash-lite disabled. Before any separately approved activation, stop all other consumers, account for a full rolling 24 hours, preserve ledger history and billing locks and verify a single shared ledger with 10 RPM, 200,000 TPM and 450 requests per rolling day. Never enable billing or fallback.

| Resource | Relative to the application origin |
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

## Hosted verification

Railway built commit 011a1458ca2d9f113b53904704f456499db79ef5 with the Node 24 Dockerfile, including the native SQLite smoke check. Mount and startup succeeded with one replica and serverless enabled. Startup requires the non-root handoff. No separate shell inspection of filesystem permissions was performed.

- HTTPS health returned 200, WAL and foreign keys enabled. Dashboard API returned 401 without a session. Environment and database paths returned 404. Both valid synthetic evaluator requests returned 503 EVALUATOR_CLOSED and oversized input returned 413. HSTS, CSP and frame denial were present. No cross-origin grant observed.
- Six pages rendered at desktop and mobile widths (1600 and 434 CSS pixels) without document overflow. No console errors or warnings or broken images observed in the sampled session. No exhaustive network trace. Five brand controls loaded without changing policy.
- 126 shipments matched dashboard events. Filtering resolved returned 66, matching the dashboard. 102 respondents out of 110 outreach records gives 92.7%. A resolved timeline showed confirmation before a simulated successful reattempt. Audit rows loaded. The simulator escalated a synthetic request, masked its numeric marker and recorded takeover, operator reply and release to awaiting customer. The reply survived navigation.
- Controlled restart restored healthy SQLite and cleared the operator session. After fresh sign-in, the masked request, exact operator reply, takeover, reply and release timeline survived. The state remained Awaiting customer. An earlier simulated reattempt audit row was present and the dashboard still showed 126 events and 66 resolved. The mounted volume retained state across container restart. Startup verified the stored key proof and the app read protected history. This verifies field encryption continuity, not independent inspection of disk encryption. HTTPS checks above passed again after restart. No natural sleep/wake interval was observed, so cold-start latency is unknown.

The hosted build keeps Gemini disabled and supplies only simulated transport. The pilot is suitable for a supervised synthetic demo. Live evaluator access, customer outreach and production use remain out of scope.

## Trial use and transition

At the early usage snapshot Railway displayed $5.00 remaining, under $0.01 consumed and ₹0 paid. Over roughly 15 minutes the meter reported 1.51 GB-min RAM, 0.03 vCPU-min, 1.13 GB-min volume and 0.00 GB egress rounded. At displayed rates this implies roughly $0.035/day before unrounded traffic, or $1.06 over 30 days if repeated. The time limit would likely bind first. Meter lag, traffic and sleep make this a rough estimate only.

Before expiry, pause synthetic writes and obtain an encrypted, access-restricted backup via an authorized SQLite online backup or a consistent stopped-service snapshot including sidecars. Keep all three secrets separately in secure storage. Verify integrity and test restoration on isolated storage with the same keys. No backup or restoration was performed. Trial volumes risk deletion 30 days after credit expiry. Do not depend on that grace period.

When service stops, select Free in workspace Plans only if no card, paid overage or subscription is required. Confirm the existing volume remains attached and fits the 0.5 GB limit. Redeploy one replica. Stop if the mount or keys are missing. Never initialize over existing data. Verify health, history, login and closed evaluator before sharing. Recheck the domain and update links if it changes. No production or live assignment evaluator readiness is implied.
