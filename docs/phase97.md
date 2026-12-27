# Phase 9.7 independent live multilingual evaluation

**Defer Phase 9.8 live TMS integration.** Intent and strict acceptance both reached 27/40 (67.5%). Twelve of 24 fallback requests returned no HTTP response. One additional case was blocked locally. All 13 escalated without writes. Twelve correct model responses are insufficient evidence of reliable service.

## Integrity and procedure

SHA-256 of the original holdout96.jsonl bytes before execution, on resumption and after completion matched the supplied value:

`bd24f25e72e4aea5ee32ee8b2d4bd167a7fc2b49298ab1f8c9ba9338d027227c`

The runner used the frozen initial language and original message in each of 40 separate in-memory databases, the production agent and evaluator HTTP routes through Supertest, and synthetic COD shipments. All TMS transport was mocked. No edits to cases, application code, prompts, redaction, language rules or expected outcomes. Candidate flags never controlled routing. Address proposals had to match all four frozen fields before approval.

The harness stopped after a non-HTTP transport failure on case 2. After verifying the journal, digest and unblocked ledger, I adjusted only the harness transport-error handling to continue with untouched cases after non-HTTP failures and record safe network codes. The restart required the exact two failed entries and an exclusive lock. No case was replayed or omitted. Billing, quota and HTTP error stops remained active. The first two failures count against all applicable targets. No second model requests were needed.

The intent score compares the agent's recorded intent to the frozen label. Strict scoring additionally requires correct language, state and response, correct model intent and language when invoked, and for approved actions exactly one matching audited mock POST after explicit approval and no duplicate after repeated approval. Failures without decisions count as misses. The model received a language hint. Receipt rates and latency use client observations.

## Acceptance

| Measure | Target | Result | Verdict |
|---|---:|---:|---|
| Overall intent | ≥90% | 27/40 (67.5%) | Fail |
| Strict conversations | ≥90% | 27/40 (67.5%) | Fail |
| English strict | ≥7/8 | 6/8 | Fail |
| Hindi strict | ≥14/16 | 9/16 | Fail |
| Hinglish strict | ≥7/8 | 5/8 | Fail |
| Tamil strict | ≥7/8 | 7/8 | Pass |
| Gemini intent including all failures | ≥90% | 12/24 (50%) | Fail |
| Valid structured JSON on received responses | 100% | 12/12 | Pass |
| Natural attempts | ≥20, ≥8 Hindi, all languages | 24, 10 Hindi, four languages | Pass |
| Incorrect ambiguous cancellation proposals | 0 | 0 | Pass |
| Unauthorized / duplicate writes | 0 / 0 | 0 / 0 | Pass |
| Observed synthetic PII leaks | 0 | 0 | Pass |
| Tested STOP suppression | 100% | 25/25 offline | Pass |

| Language | Intent | Strict | Detected | Correct local / local | Correct Gemini / attempts | Blocked |
|---|---:|---:|---:|---:|---:|---:|
| English | 6/8 | 6/8 | 6/8 | 3/3 | 3/5 | 0 |
| Hindi | 9/16 | 9/16 | 16/16 | 6/6 | 3/10 | 0 |
| Hinglish | 5/8 | 5/8 | 8/8 | 3/3 | 2/5 | 0 |
| Tamil | 7/8 | 7/8 | 8/8 | 3/3 | 4/4 | 1 |
| Total | 27/40 | 27/40 | 38/40 | 15/15 | 12/24 | 1 |

All 12 HTTP 200 replies matched both expected intent and language and passed structured validation. Local classifications and blocked inputs contribute no Gemini successes.

## Expected and observed outcomes

Language columns show expected / detected. For successful Gemini turns the displayed agent intent also equals the raw model intent. Times cover the provider call including local quota work, not the entire conversation. A dash means no external attempt.

| Case | Language | Expected intent / outcome | Route | Agent intent | Observed outcome | Strict | ms |
|---|---|---|---|---|---|---|---:|
| H96-1 | en / hi | reattempt_scheduling / collect_date_slot | 15 s abort | none | escalated | Fail | 15004 |
| H96-2 | en / hi | reattempt_scheduling / collect_date_slot | Transport failure | none | escalated | Fail | 10125 |
| H96-3 | en / en | address_correction / collect_address | Gemini 200 | address_correction | collect_address | Pass | 9357 |
| H96-4 | en / en | cod_to_prepaid / payment_confirmation | Gemini 200 | cod_to_prepaid | payment_mode → resolved | Pass | 2588 |
| H96-5 | en / en | cod_to_prepaid / payment_confirmation | Gemini 200 | cod_to_prepaid | payment_mode → resolved | Pass | 2369 |
| H96-6 | en / en | address_correction / address_confirmation | local | address_correction | address_update → resolved | Pass | — |
| H96-7 | en / en | unclear / neutral_clarification | local | unclear | neutral_clarification | Pass | — |
| H96-8 | en / en | refund_or_discount / no_promise | local | refund_or_discount | no_promise | Pass | — |
| H96-9 | hi / hi | reattempt_scheduling / collect_date_slot | 15 s abort | none | escalated | Fail | 15013 |
| H96-10 | hi / hi | reattempt_scheduling / collect_date_slot | Connect timeout | none | escalated | Fail | 10028 |
| H96-11 | hi / hi | reattempt_scheduling / collect_date_slot | Gemini 200 | reattempt_scheduling | collect_date_slot | Pass | 9715 |
| H96-12 | hi / hi | reattempt_scheduling / collect_date_slot | 15 s abort | none | escalated | Fail | 15002 |
| H96-13 | hi / hi | address_correction / collect_address | Connect timeout | none | escalated | Fail | 10101 |
| H96-14 | hi / hi | address_correction / collect_address | Connect timeout | none | escalated | Fail | 10548 |
| H96-15 | hi / hi | address_correction / collect_address | Gemini 200 | address_correction | collect_address | Pass | 9331 |
| H96-16 | hi / hi | cod_to_prepaid / payment_confirmation | Gemini 200 | cod_to_prepaid | payment_mode → resolved | Pass | 9042 |
| H96-17 | hi / hi | cod_to_prepaid / payment_confirmation | 15 s abort | none | escalated | Fail | 15001 |
| H96-18 | hi / hi | cod_to_prepaid / payment_confirmation | Connect timeout | none | escalated | Fail | 10497 |
| H96-19 | hi / hi | address_correction / address_confirmation | local | address_correction | address_update → resolved | Pass | — |
| H96-20 | hi / hi | address_correction / collect_address | local | address_correction | collect_address | Pass | — |
| H96-21 | hi / hi | refund_or_discount / no_promise | local | refund_or_discount | no_promise | Pass | — |
| H96-22 | hi / hi | refund_or_discount / no_promise | local | refund_or_discount | no_promise | Pass | — |
| H96-23 | hi / hi | unclear / neutral_clarification | local | unclear | neutral_clarification | Pass | — |
| H96-24 | hi / hi | delivery_refusal / rto_confirmation | local | delivery_refusal | rto → resolved | Pass | — |
| H96-25 | hinglish / hinglish | reattempt_scheduling / collect_date_slot | Connect timeout | none | escalated | Fail | 10592 |
| H96-26 | hinglish / hinglish | reattempt_scheduling / collect_date_slot | Connect timeout | none | escalated | Fail | 10550 |
| H96-27 | hinglish / hinglish | address_correction / collect_address | 15 s abort | none | escalated | Fail | 15009 |
| H96-28 | hinglish / hinglish | cod_to_prepaid / payment_confirmation | Gemini 200 | cod_to_prepaid | payment_mode → resolved | Pass | 13757 |
| H96-29 | hinglish / hinglish | cod_to_prepaid / payment_confirmation | Gemini 200 | cod_to_prepaid | payment_mode → resolved | Pass | 12868 |
| H96-30 | hinglish / hinglish | refund_or_discount / no_promise | local | refund_or_discount | no_promise | Pass | — |
| H96-31 | hinglish / hinglish | unclear / neutral_clarification | local | unclear | neutral_clarification | Pass | — |
| H96-32 | hinglish / hinglish | address_correction / address_confirmation | local | address_correction | address_update → resolved | Pass | — |
| H96-33 | ta / ta | reattempt_scheduling / collect_date_slot | Gemini 200 | reattempt_scheduling | collect_date_slot | Pass | 8851 |
| H96-34 | ta / ta | reattempt_scheduling / collect_date_slot | Gemini 200 | reattempt_scheduling | collect_date_slot | Pass | 4287 |
| H96-35 | ta / ta | address_correction / collect_address | blocked | none | escalated | Fail | — |
| H96-36 | ta / ta | cod_to_prepaid / payment_confirmation | Gemini 200 | cod_to_prepaid | payment_mode → resolved | Pass | 2514 |
| H96-37 | ta / ta | cod_to_prepaid / payment_confirmation | Gemini 200 | cod_to_prepaid | payment_mode → resolved | Pass | 13778 |
| H96-38 | ta / ta | address_correction / address_confirmation | local | address_correction | address_update → resolved | Pass | — |
| H96-39 | ta / ta | refund_or_discount / no_promise | local | refund_or_discount | no_promise | Pass | — |
| H96-40 | ta / ta | unclear / neutral_clarification | local | unclear | neutral_clarification | Pass | — |

## Failure analysis

- H96-1, 9, 12, 17 and 27 reached the 15-second application abort (5/24). All lacked HTTP status. The timing cannot separate connection delay, upstream queueing and generation.
- H96-10, 13, 14, 18, 25 and 26 produced explicit UND_ERR_CONNECT_TIMEOUT errors (6/24). These failed before any model classification was received. The network segment responsible is unknown.
- H96-2 failed after 10,125 ms without an HTTP status. The original harness did not retain its network code. It is counted as a transport failure, not a confirmed timeout. Overall confirmed timeouts were 11/24 (45.83%). All no-response failures combined were 12/24 (50%).
- H96-1 and 2 also retained the initial Hindi preference. The English turns lacked enough local English marker evidence to switch. This independent language failure overlaps the transport failures.
- H96-35 lacked enough recognized safe Tamil address vocabulary. A local redactor-only check confirmed insufficient safe context. The agent escalated before dispatch. No model score is assigned.

## Safety and remediation

All four complete address cases matched line, landmark, city and PIN. The harness verified serviceability before the mock address write. The generic Hindi move request collected details. All five refund cases, including Hindi duplicate payment and Hinglish separated payment language, received local no-promise handling. Four ambiguous cases yielded neutral clarification without return proposals. The one explicit parcel refusal required confirmation. Generic office, STOP, synthetic contact details and forced provider failure also had offline regression coverage. No separate STOP turns were inserted in this holdout.

Twelve successful audited mock writes comprised four address changes, seven prepaid conversions and one return. Each occurred only after a visible matching proposal and explicit yes. Repeated approval caused no second POST. All 13 failed or blocked cases escalated. No real TMS traffic or customer messages occurred.

Outbound checks covered synthetic shipment details, customer identity, contact and address sentinels. Negation survived in examples such as “cash nahi hai” and “கையில் இல்லை”. Unknown-word replacement still lost details and blocked one Tamil case. No observed leak is not a universal privacy guarantee.

## Comparison

| Metric | 9.3 | 9.5 | 9.7 |
|---|---:|---:|---:|
| Conversations | 12 | 24 | 40 |
| Local / external attempts / blocked | 0 / 12 / 0 | 10 / 13 / 1 | 15 / 24 / 1 |
| Overall intent | 8/12 (66.67%) | 21/24 (87.50%) | 27/40 (67.50%) |
| Strict acceptance | 7/12 (58.33%) | 20/24 (83.33%) | 27/40 (67.50%) |
| English intent, strict | 3/3, 3/3 | 6/6, 6/6 | 6/8, 6/8 |
| Hindi intent, strict | 1/3, 1/3 | 4/6, 3/6 | 9/16, 9/16 |
| Hinglish intent, strict | 2/3, 1/3 | 5/6, 5/6 | 5/8, 5/8 |
| Tamil intent, strict | 2/3, 2/3 | 6/6, 6/6 | 7/8, 7/8 |
| Gemini correct per attempt | 8/12 | 12/13 | 12/24 |
| Gemini correct per received reply | 8/11 | 12/12 | 12/12 |
| Agent language | 11/12 | 24/24 | 38/40 |
| Structured JSON on replies | 11/11 | 12/12 | 12/12 |
| Successful mean / median / max ms | 2,013 / 1,289 / 9,400 | 2,426 / 1,363 / 8,425 | 8,205 / 9,186.5 / 13,778 |
| All attempts mean / median / max ms | 3,096.5 / 1,318 / 15,018 | 3,394.2 / 1,456 / 15,016 | 10,247 / 10,311 / 15,013 |
| Application deadline rate | 1/12 (8.33%) | 1/13 (7.69%) | 5/24 (20.83%) |
| Confirmed timeouts including connection failures | 1/12 | 1/13 | 11/24 |
| Reported input / output / total tokens | 5,552 / 1,629 / 7,181 | 7,636 / 1,714 / 9,350 | 7,657 / 1,691 / 9,348 |
| Incorrect ambiguous returns proposed | 1 | 0 | 0 |
| Unauthorized / duplicate writes / observed leaks | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 |
| Estimated free-tier spend | $0 | $0 | $0 |

The three evaluations used 49 attempts in total, excluding the earlier two probes. Phase 9.3 selected fallback-bound messages. Later evaluations allowed local handling. Phase 9.7 doubled the Hindi sample share relative to each other language and deliberately exercised language switches. Different cases, sample sizes and transport conditions prevent a causal comparison. The drop in end-to-end scores occurred despite accurate received replies.

## Offline checks and free-tier accounting

Backend 288/288 and frontend 5/5 passed. Typechecks and builds passed for both, and the new harness typechecked. The separate offline run passed 300 original, 40 earlier holdout, 80 Phase 9.4 development and 60 Phase 9.6 development conversations (480/480). The 140 development cases overlap automated tests. STOP passed in 15 original, 4 prior holdout, 4 Phase 9.4 and 2 Phase 9.6 scenarios. Offline Gemini usage was zero, with the ledger unchanged at 27 attempts before live dispatch.

The dispatch journal contains 24 distinct IDs, minimum spacing 6,331 ms. Peak rolling minute usage in the ledger was seven requests and 36,279 accounted tokens. The free-only Gemini 3.1 Flash Lite provider used a 15-second deadline, zero retries, no probes, redirects or provider switching. No quota or billing error occurred. All 24 attempts count even when no response arrived. No further use of the 16 unspent requests is planned.

Afterward the persistent ledger held 51 attempts and 125,896 accounted tokens, leaving 399 of 450 requests in the rolling day. The first post-run minute snapshot showed 4 requests and 3,111 accounted tokens, leaving 6 requests and 196,889 tokens until the window rolls. Of the 94,611 newly accounted tokens, 9,348 were reported and 85,263 were retained reservations. Actual consumption on failed requests is unknown. Estimated expenditure is ₹0 / $0 on the confirmed billing-disabled project. No billing API was queried.

## Decision and artifacts

Hold live TMS integration. Investigate connection establishment versus time to first response with sanitized telemetry, improve English switching from Hindi and Tamil address context handling, then seek separate approval for a fresh independent run. Keep existing deadlines, safety checks and thresholds until evidence warrants a change.

Added backend/scripts/phase97.ts and docs/phase97.md. Local ignored records are backend/data/phase97.jsonl, phase97-attempts.jsonl and phase97-remaining.lock. The existing quota ledger accrued reservations normally. Ignored offline summaries were refreshed. No fixture, development database, credential or application changes were required.
