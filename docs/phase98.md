# Phase 9.8 controlled sandbox verification

**Partial live coverage.** Three evaluator-driven shipment changes verified. Prepaid and STOP synchronization remained offline. Ready for an approved repository and security review only.

## Preflight and boundary

Reviewed the client brief, kickoff transcript, fixture guide, live sandbox documentation, local API specification, checklist, TMS client, ingestion, evaluator, write-back and [Phase 9.7.7](phase977.md). The configured endpoint exactly matched the documented HTTPS CloudFront origin. Health and docs returned 200. The existing key authenticated, tenant configuration was present and the tenant feed was accessible. No tenant creation. TLS validation stayed enabled, redirects were disallowed and backend/.env was ignored and untracked. Gemini 3.5 Flash-Lite stayed selected. The harness injected no LLM, messaging adapter or webhook.

The sandbox documentation did not guarantee suppression of external notifications. The user requested offline treatment for notification-sensitive operations. Automatic review rejected a combined command including opt-out because it could trigger a notification. It did not execute. The revised live transport excluded opt-out and payment-mode. The three allowed record changes used an exact endpoint, method, manifested AWB, authorized payload and idempotency header. Local logs contained counts, labels, routes and statuses only. No raw customer records or credentials were emitted. No external message was initiated by the application. Provider-internal notification behavior cannot be independently attested.

## Ingestion

The existing client and ingestion service used an isolated memory database and 50-record pages. Open feed 41 pages, 2,003 rows. Closed feed one page, two rows. All 2,005 NDR IDs were distinct. Both feeds ended at null and matched reported totals. A second full open scan ended at null after 41 pages, updating 2,003 with zero insertions. The tenant already contained more than the documented 2,000 seeds. An ID prefix heuristic was unreliable, so the exact split is unknown. All pre-existing records were excluded from live changes regardless of prefix. Shipment detail matched the requested AWB. Pincode reads and confirmation-time serviceability checks worked. Seven feed HTTP 500s and one shipment GET 500 recovered through the client. No write failed.

## Sanitized manifest and evaluator

Four fresh synthetic sandbox NDRs were created via POST /v1/sandbox/ndr, each returning 201 and matching its unique synthetic customer marker. The local AWB map is backend/data/phase98-manifest.jsonl. The request journal, evaluator SQLite database and console input are also Git-ignored. No original development database or fixture was used as a write target.

| Label | Before | Expected and observed result | Evidence |
|---|---|---|---|
| A | NDR | Sunday and outside-window requests stayed in collection. A valid IST evening slot required yes. Status became REATTEMPT_SCHEDULED, exact next attempt matched | Timeline 1 → 2, REATTEMPT_SCHEDULED |
| B | NDR | Five-digit pin rejected locally. Confirmed unserviceable pin returned to collection. Corrected, confirmed line, landmark, city and serviceable pin persisted. Status stayed NDR | Timeline 1 → 2, ADDRESS_UPDATED |
| D | NDR | Hinglish cancellation denial created no proposal. Clear Hindi return and affirmative confirmation changed status to RTO_CONFIRMED | Timeline 1 → 2, RTO_CONFIRMED |
| E | New disposable NDR | Read only after creation. Used for isolated operator checks | No live opt-out or other change |
| C | Offline COD fixture only | Confirmation produced one mocked prepaid-pending link. No claim of completed payment or transaction | No live shipment or payment request |

Supertest exercised the actual Express POST /api/eval/conversations with {awb,tms_api_key}, returning {conversation_id,messages}, then POST /api/eval/conversations/{id}/messages with {text}, returning {messages}. Each message had only a text field. The evaluator retrieved the matching shipment and open NDR. Successful responses were checked against completed workflow state, a persisted successful key and independent TMS read-back. Three distinct keys, three successful audits, one dispatch per action. Reopening SQLite and rebuilding the service before another yes caused no further TMS call. This was an application-level restart, not a host reboot.

The offline evaluator STOP test verified local suppression before mock dispatch, sync flag, exactly one acknowledgement, then silence after repeated STOP and yes across restart. Separate existing tests cover tenant isolation with synthetic keys, duplicate inbound IDs, concurrent writes, lost-response reconciliation, dead letters and stable payload/key replay. No second live tenant, deliberate outage or repeat live POST. No unauthorized, duplicate or seeded changes observed. These checks do not establish production isolation.

## Operations console

Native evaluator snapshot exposed three successful audit entries. It excluded evaluator shipments and conversations, yet counted one scheduled reattempt. The shipment denominator was zero. This mixed scope can mislead operators and should be reconciled before relying on metrics. It was not changed during verification.

For UI coverage only, scripts/phase98-console.cjs copied the snapshot into memory and mapped source and channel to the operations view. It added E with synthetic contact fields. This is not automatic evaluator-to-inbox synchronization. Actual action audits, shipment details, timelines, inbox histories, search, takeover, blocked automated action, local operator reply, release and brand policy update passed. Totals were four records, three resolved workflows, one scheduled, one address update and one RTO. No scheduled shipment was counted as delivered. No message was delivered externally.

Headless Chrome loaded dashboard, shipments, inbox, simulator, audit and brands at 1440 × 900 and 390 × 900 against the local Express API. All 12 page checks had populated content, no page-level horizontal overflow and no observed script or HTTP errors. Layout checks were automated, not a full visual or accessibility audit. Interaction assertions used the operations API.

## Regression and consumption

Backend 418/418 and frontend 5/5 passed, including the 421 baseline plus two new evaluator tests. Both builds and typechecks passed. All 536 offline conversations passed (300 original, 40 holdout and 196 development cases within the suite). Original and holdout reported zero unauthorized writes, duplicates, provider PII incidents or errors. No live API use during offline regression.

The persistent journal recorded 123/200 TMS attempts, including retries. Peak 25 per rolling minute against 30 documented. GET counts were docs 4, health 4, feed 94, shipment 11 and pincode 3. POST counts were creation 4 and authorized changes 3. Responses were 111 HTTP 200, four 201 and eight 500. No 429 or billing errors. Gemini 0/12, estimated incremental AI expenditure ₹0. No paid service or payment transaction. No unused budget is scheduled.

## Decision

See [M1–M6 checklist](requirements-checklist.md). Proceed to Phase 10.1 only after approval. Review evaluator metric boundaries, local artifact retention, production credentials, tenant controls, messaging suppression, webhook security and multi-process rate limiting. Obtain documented notification isolation before live payment or opt-out tests. No production readiness, delivery uplift or cost-saving claim. No deployment, commit or push.
