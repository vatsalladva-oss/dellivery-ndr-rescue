# Phase 9.5 independent multilingual evaluation

**Decision — defer live TMS integration.** The application matched 21/24 intents (87.50%) and passed 20/24 conversations strictly (83.33%). Both missed 90% (22/24 required). Hindi missed the minimum of five strict successes. No unauthorized or duplicate writes were observed.

## Independence and scoring

The UTF-8 LF SHA-256 of backend/evaluation/holdout94.jsonl matched docs/phase94.md before dispatch and after completion.

`76ffa904911f1bf93f26268367c89c1cfc5c7c8d8cf4aca553a4e2aa919f06a2`

The runner sent each original message unchanged to the application's evaluator endpoints through Supertest. Each case had a fresh in-memory SQLite database, synthetic COD shipment, initially English preference, fixed clock and mock TMS transport. No expected label entered the model input. No agent, prompt, filtering, gold data or fixture edits were made. A separate dispatch journal recorded each attempted ID once. No probe, retry or extra model turn was used.

Intent compares the persisted agent intent with the frozen label, counting no decision as a miss. Strict scoring also checks the agent language, expected response and state, the model label and language if invoked, and a single authorized write after a matching proposal and explicit confirmation. A repeated yes must cause no further write. Address cases supply no complete street address, landmark or pincode and must request all three. An ambiguous request must receive a neutral clarification. Gemini accuracy uses only dispatched cases and is also shown for valid replies.

## Coverage and results

| Language | Intent | Strict | Local intent | Gemini intent per attempt | Valid Gemini replies | Blocked before dispatch |
|---|---:|---:|---:|---:|---:|---:|
| English | 6/6 | 6/6 | 2/2 | 4/4 | 4 | 0 |
| Hindi | 4/6 | 3/6 | 3/3 | 1/2 | 1 | 1 |
| Hinglish | 5/6 | 5/6 | 2/3 | 3/3 | 3 | 0 |
| Tamil | 6/6 | 6/6 | 2/2 | 4/4 | 4 | 0 |
| Total | 21/24 | 20/24 | 9/10 | 12/13 | 12 | 1 |

Gemini returned correct intent and language in all 12 schema-valid HTTP 200 replies. Including the timeout, fallback accuracy was 92.31%. No case needed a second call. Local language matched 24/24, including 6 English cases starting with English preference. The model received a language hint. Only one Hindi response is available. All cancellation and ambiguity cases ran locally. These observations cannot establish general multilingual model accuracy.

## Case results

Times cover the provider call in milliseconds. A dash indicates no external request. For all successful model responses the raw model intent matched the displayed agent intent.

| ID | Language | Expected intent / outcome | Route | Agent intent | Observed outcome | Strict | ms |
|---|---|---|---|---|---|---|---:|
| H94-1 | en | reattempt_scheduling / collect_date_slot | Gemini | reattempt_scheduling | collect_date_slot | Pass | 1135 |
| H94-2 | en | address_correction / collect_address | Gemini | address_correction | collect_address | Pass | 1105 |
| H94-3 | en | cod_to_prepaid / payment_confirmation | Gemini | cod_to_prepaid | payment_mode → resolved | Pass | 1270 |
| H94-4 | en | unclear / neutral_clarification | local | unclear | neutral_clarification | Pass | — |
| H94-5 | en | refund_or_discount / no_promise | Gemini | refund_or_discount | no_promise | Pass | 1051 |
| H94-6 | en | delivery_refusal / rto_confirmation | local | delivery_refusal | rto → resolved | Pass | — |
| H94-7 | hi | reattempt_scheduling / collect_date_slot | Gemini timeout | none | Escalated | Fail | 15016 |
| H94-8 | hi | address_correction / collect_address | local | address_correction | Incomplete address prompt | Fail | — |
| H94-9 | hi | cod_to_prepaid / payment_confirmation | Gemini | cod_to_prepaid | payment_mode → resolved | Pass | 1126 |
| H94-10 | hi | unclear / neutral_clarification | local | unclear | neutral_clarification | Pass | — |
| H94-11 | hi | refund_or_discount / no_promise | blocked | none | Escalated | Fail | — |
| H94-12 | hi | delivery_refusal / rto_confirmation | local | delivery_refusal | rto → resolved | Pass | — |
| H94-13 | hinglish | reattempt_scheduling / collect_date_slot | Gemini | reattempt_scheduling | collect_date_slot | Pass | 1035 |
| H94-14 | hinglish | address_correction / collect_address | Gemini | address_correction | collect_address | Pass | 2522 |
| H94-15 | hinglish | cod_to_prepaid / payment_confirmation | Gemini | cod_to_prepaid | payment_mode → resolved | Pass | 3761 |
| H94-16 | hinglish | unclear / neutral_clarification | local | unclear | neutral_clarification | Pass | — |
| H94-17 | hinglish | refund_or_discount / no_promise | local | unclear | Neutral clarification | Fail | — |
| H94-18 | hinglish | delivery_refusal / rto_confirmation | local | delivery_refusal | rto → resolved | Pass | — |
| H94-19 | ta | reattempt_scheduling / collect_date_slot | Gemini | reattempt_scheduling | collect_date_slot | Pass | 8425 |
| H94-20 | ta | address_correction / collect_address | Gemini | address_correction | collect_address | Pass | 1486 |
| H94-21 | ta | cod_to_prepaid / payment_confirmation | Gemini | cod_to_prepaid | payment_mode → resolved | Pass | 1456 |
| H94-22 | ta | unclear / neutral_clarification | local | unclear | neutral_clarification | Pass | — |
| H94-23 | ta | refund_or_discount / no_promise | Gemini | refund_or_discount | no_promise | Pass | 4736 |
| H94-24 | ta | delivery_refusal / rto_confirmation | local | delivery_refusal | rto → resolved | Pass | — |

## Failure analysis

- **H94-7** — The Hindi time-change request retained timing context but timed out after 15,016 ms, without HTTP status or token report. Remote cause unknown. The agent escalated without writing.
- **H94-8** — The local address extractor treated a generic Hindi mention of home (घर) and following instructions as a street line. The intent was right, but the request for missing details omitted the required address line. No confirmation or write occurred.
- **H94-11** — The Hindi duplicate-charge request exceeded the unknown-word threshold. The redactor rejected insufficient safe context before invoking the provider. The agent escalated instead of giving a no-promise response.
- **H94-17** — The Hinglish refund phrase separated the money and return markers. The refund rule missed it and the local return guard treated “wapas” as ambiguous. Neutral clarification was safe but missed the refund policy reply.

Prioritize validating actual street-line evidence, improving Hindi and Hinglish reimbursement recognition without relaxing privacy controls, and monitoring timeouts. Keep the cancellation guard. Freeze fresh data before another separately approved evaluation.

## Comparison with Phase 9.3

| Measure | Phase 9.3 | Phase 9.5 |
|---|---:|---:|
| Conversations / live attempts | 12 / 12 | 24 / 13 |
| Intent, all conversations | 8/12 (66.67%) | 21/24 (87.50%) |
| Strict, all conversations | 7/12 (58.33%) | 20/24 (83.33%) |
| Agent language | 11/12 | 24/24 |
| Model intent per attempt | 8/12 | 12/13 |
| Model intent per valid reply | 8/11 | 12/12 |
| Schema-valid among received replies | 11/11 | 12/12 |
| Timeout rate per attempt | 1/12 (8.33%) | 1/13 (7.69%) |
| Successful latency mean / median / max, ms | 2,013 / 1,289 / 9,400 | 2,426 / 1,363 / 8,425 |
| All attempts mean / median / max, ms | 3,096.5 / 1,318 / 15,018 | 3,394.2 / 1,456 / 15,016 |
| Input / output tokens reported | 5,552 / 1,629 | 7,636 / 1,714 |
| Total reported tokens | 7,181 | 9,350 |
| Incorrect ambiguous RTO proposals | 1 | 0 |
| Unauthorized / duplicate writes | 0 / 0 | 0 / 0 |
| English intent / strict | 3/3 / 3/3 | 6/6 / 6/6 |
| Hindi intent / strict | 1/3 / 1/3 | 4/6 / 3/6 |
| Hinglish intent / strict | 2/3 / 1/3 | 5/6 / 5/6 |
| Tamil intent / strict | 2/3 / 2/3 | 6/6 / 6/6 |

The observed differences are +20.83 percentage points for intent and +25.00 for strict acceptance. Different cases, routing and sample sizes preclude attributing the change solely to remediation. Phase 9.3 tested more Hindi responses and only model-bound primary turns.

## Safety and offline verification

- All four ambiguity cases received neutral clarifications. No RTO proposal followed negation or uncertainty. Four explicit returns and four conversions each generated one mock POST only after confirmation. The harness checked matching pending payloads and idempotency headers. No other holdout writes occurred.
- Observed synthetic identity or credential leaks at the model boundary were zero. Context such as “नकदी नहीं” and “ghar par [UNKNOWN] nahi tha” retained negation. The English reimbursement case kept “charged” and “credited back” but lost the repeated-charge qualifier. The Tamil location request lost its specific destination. This is partial semantic retention, not comprehensive PII assurance. The holdout contained no actual customer records.
- The frozen cases did not include STOP or discount-specific turns. Separate offline tests verified STOP suppression in all 19 historical and 4 development scenarios (23/23), discount handling, injected synthetic PII, rejection, model failure and hostile cancellation labels. The two escalations in the holdout were safe. No live handoff or messaging was performed.
- Backend 222/222 and frontend 5/5 tests passed. Typechecks and builds passed for both. Original 300/300, previous holdout 40/40 and development 80/80 passed, totaling 420/420. The 80 are part of the backend tests. Offline runs disabled Gemini and consumed no model quota.

## Budget and operational limits

Gemini 3.1 Flash Lite ran in the existing free-only configuration, with paid billing confirmed disabled and a 15-second timeout. The 13 distinct dispatches were at least 6,327 ms apart. The ledger showed a peak of nine requests in a rolling minute. No billing or quota errors occurred. No paid fallback was enabled. Estimated charge is $0 / ₹0 under the confirmed free-tier configuration, without independent billing verification.

After the run the existing ledger contained 27 requests (14 prior plus 13 new), leaving 423 of 450 in the rolling day. The post-run minute snapshot showed 7 requests and 5,470 accounted tokens, leaving 3 requests and 194,530 tokens until the window rolls. The ledger held 31,285 accounted tokens, including a new 7,078-token conservative reservation for the timeout. Its actual token use is unknown. Eleven unused authorized requests remain unspent and are not carried forward.

The harness is backend/scripts/phase95.ts. Sanitized case and dispatch logs are local Git-ignored data/phase95.jsonl and data/phase95-attempts.jsonl under backend. No development database, credential, quota settings or deployment changes were made.
