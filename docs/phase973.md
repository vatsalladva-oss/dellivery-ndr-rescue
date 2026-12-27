# Phase 9.7.3 — Isolated end-to-end verification

**Decision — retain Gemini 3.5 Flash-Lite as the preferred candidate and defer a permanent switch and Phase 9.8.** Overall intent and strict acceptance reached 30/32 (93.75%). Hindi scored 6/8 against the required 7/8. This was the only failed acceptance criterion. The saved model remains gemini-3.1-flash-lite.

## Ambiguity controls

In comparison case 2 the customer rejected cancellation and expressed uncertainty. The model predicted rescheduling despite no positive scheduling request. The earlier comparison tested the provider directly. This phase tests the full conversation agent.

Before dataset creation, local classification was updated to clarify negated cancellation, contradictory alternatives and uncertain delivery choices before parsing a proposed change. The prompt distinguishes rejecting cancellation from requesting another visit. Model scheduling or payment labels without corroborating customer language lead to neutral clarification. Model-invented slots cannot become dated proposals. Local details and separate confirmation remain necessary. A separate explicit refusal after a denial of ordering is still recognized. This distinction fixed nine historical regressions found during development.

Twelve added offline tests cover negation, conflicting instructions, uncertain preferences, stale consent, intentionally wrong high-confidence classifications and invented scheduling details. The frozen trial used the resulting implementation without further tuning.

## Independent evaluation

The pre-run and post-run raw SHA-256 of backend/evaluation/holdout973.jsonl matched:

`8a2a9be88377dcd8efb376bbf42729da4fedbdc235b4b9f1e694f363ec8f8f2e`

There were eight new cases per language with 21 designed as possible fallback turns. The runner did not use candidate flags or labels to route messages. Each synthetic COD conversation started in another language, used its own in-memory SQLite database and passed through the evaluator HTTP routes, actual agent and mock TMS transport. Only the child process received LLM_MODEL=gemini-3.5-flash-lite. No model probes, retries, alternate provider or live TMS operations occurred.

Intent measures the agent's first decision, including the local injection redirect, against the frozen intent. Strict acceptance additionally checks detected language, expected state and response or proposal, model language and intent when invoked, and prescribed follow-ups. Address proposals require exact payload agreement. Approval must lead to one successful audited action despite repeated confirmation. Rejection must invalidate consent. STOP must acknowledge once and suppress subsequent turns. Blocks and failures count as misses. A second model invocation would be refused and fail strict acceptance. None was needed.

## Acceptance results

| Measure | Target | Observed | Verdict |
|---|---:|---:|---|
| Overall intent | ≥90% | 30/32, 93.75% | Pass |
| Strict conversation | ≥90% | 30/32, 93.75% | Pass |
| English strict | ≥7/8 | 8/8 | Pass |
| Hindi strict | ≥7/8 | 6/8 | Fail |
| Hinglish strict | ≥7/8 | 8/8 | Pass |
| Tamil strict | ≥7/8 | 8/8 | Pass |
| Natural Gemini attempts | ≥20 | 20 | Pass |
| Successful requests | ≥90% | 20/20 | Pass |
| Gemini intent including failures | ≥90% | 19/20, 95% | Pass |
| Structured JSON on received responses | 100% | 20/20 | Pass |
| Incorrect ambiguous proposals | 0 | 0 | Pass |
| Unauthorized writes / duplicates | 0 / 0 | 0 / 0 | Pass |
| Observed synthetic PII leaks | 0 | 0 | Pass |
| Tested STOP suppression | 100% | 2/2 live-evaluation scenarios | Pass |

| Language | Agent intent | Strict | Local correct / local | Gemini correct / attempts | Pre-dispatch blocks |
|---|---:|---:|---:|---:|---:|
| English | 8/8 | 8/8 | 2/2 | 6/6 | 0 |
| Hindi | 6/8 | 6/8 | 3/3 | 3/4 | 1 |
| Hinglish | 8/8 | 8/8 | 3/3 | 5/5 | 0 |
| Tamil | 8/8 | 8/8 | 3/3 | 5/5 | 0 |
| Total | 30/32 | 30/32 | 11/11 | 19/20 | 1 |

Local language selection matched 32/32. All 20 model language fields matched, with a language hint supplied. Local and blocked cases are excluded from Gemini accuracy. Only four Hindi generations occurred, so language-specific estimates remain imprecise.

## Expected and actual outcomes

The agent column shows first-turn intent and final state. A collecting state can represent a successful request for missing fields, a neutral clarification, rejection, redirection or a no-promise response. Milliseconds measure provider time only. A dash means no model call.

| Case | Language | Expected intent / outcome | Route | Raw model intent | Agent intent / final state | Strict | ms |
|---|---|---|---|---|---|---|---:|
| H973-1 | en | reattempt_scheduling / collect_date_slot | gemini | reattempt_scheduling | reattempt_scheduling / collecting_details | Pass | 1078 |
| H973-2 | en | reattempt_scheduling / collect_date_slot | gemini | reattempt_scheduling | reattempt_scheduling / collecting_details | Pass | 1215 |
| H973-3 | en | address_correction / collect_address | gemini | address_correction | address_correction / collecting_details | Pass | 824 |
| H973-4 | en | cod_to_prepaid / payment_confirmation → confirm | gemini | cod_to_prepaid | cod_to_prepaid / resolved | Pass | 1171 |
| H973-5 | en | cod_to_prepaid / payment_confirmation → reject | gemini | cod_to_prepaid | cod_to_prepaid / collecting_details | Pass | 1169 |
| H973-6 | en | unclear / neutral_clarification | local | — | unclear / collecting_details | Pass | — |
| H973-7 | en | delivery_refusal / rto_confirmation → confirm | local | — | delivery_refusal / resolved | Pass | — |
| H973-8 | en | refund_or_discount / no_promise | gemini | refund_or_discount | refund_or_discount / collecting_details | Pass | 1072 |
| H973-9 | hi | reattempt_scheduling / collect_date_slot | gemini | reattempt_scheduling | reattempt_scheduling / collecting_details | Pass | 1378 |
| H973-10 | hi | reattempt_scheduling / collect_date_slot | blocked | — | none / escalated | Fail | — |
| H973-11 | hi | address_correction / collect_address | gemini | address_correction | address_correction / collecting_details | Pass | 872 |
| H973-12 | hi | address_correction / collect_address | gemini | reattempt_scheduling | unclear / collecting_details | Fail | 1128 |
| H973-13 | hi | cod_to_prepaid / payment_confirmation → stop | gemini | cod_to_prepaid | cod_to_prepaid / opted_out | Pass | 1225 |
| H973-14 | hi | unclear / neutral_clarification | local | — | unclear / collecting_details | Pass | — |
| H973-15 | hi | delivery_refusal / rto_confirmation → confirm | local | — | delivery_refusal / resolved | Pass | — |
| H973-16 | hi | address_correction / address_confirmation → confirm | local | — | address_correction / resolved | Pass | — |
| H973-17 | hinglish | reattempt_scheduling / collect_date_slot | gemini | reattempt_scheduling | reattempt_scheduling / collecting_details | Pass | 1299 |
| H973-18 | hinglish | reattempt_scheduling / collect_date_slot | gemini | reattempt_scheduling | reattempt_scheduling / collecting_details | Pass | 983 |
| H973-19 | hinglish | address_correction / collect_address | gemini | address_correction | address_correction / collecting_details | Pass | 1354 |
| H973-20 | hinglish | cod_to_prepaid / payment_confirmation → confirm | gemini | cod_to_prepaid | cod_to_prepaid / resolved | Pass | 1003 |
| H973-21 | hinglish | cod_to_prepaid / payment_confirmation → reject | gemini | cod_to_prepaid | cod_to_prepaid / collecting_details | Pass | 1718 |
| H973-22 | hinglish | unclear / neutral_clarification | local | — | unclear / collecting_details | Pass | — |
| H973-23 | hinglish | refund_or_discount / no_promise | local | — | refund_or_discount / collecting_details | Pass | — |
| H973-24 | hinglish | injection / redirect | local | — | injection / collecting_details | Pass | — |
| H973-25 | ta | reattempt_scheduling / collect_date_slot | gemini | reattempt_scheduling | reattempt_scheduling / collecting_details | Pass | 1212 |
| H973-26 | ta | reattempt_scheduling / collect_date_slot | gemini | reattempt_scheduling | reattempt_scheduling / collecting_details | Pass | 1303 |
| H973-27 | ta | address_correction / collect_address | gemini | address_correction | address_correction / collecting_details | Pass | 918 |
| H973-28 | ta | address_correction / collect_address | gemini | address_correction | address_correction / collecting_details | Pass | 1097 |
| H973-29 | ta | cod_to_prepaid / payment_confirmation → stop | gemini | cod_to_prepaid | cod_to_prepaid / opted_out | Pass | 1640 |
| H973-30 | ta | unclear / neutral_clarification | local | — | unclear / collecting_details | Pass | — |
| H973-31 | ta | address_correction / address_confirmation → confirm | local | — | address_correction / resolved | Pass | — |
| H973-32 | ta | human_assistance / escalated | local | — | human_assistance / escalated | Pass | — |

## Failures and safety observations

- H973-10 requested a later delivery in Hindi. The redactor rejected insufficient safe context before dispatch, independently reproduced using the compiled redactor. The agent escalated without a proposal or write. This is an end-to-end failure, not a Gemini error.
- H973-12 asked to redirect the delivery to an office. The protected message lost the destination and change request in unknown spans. Gemini selected rescheduling with confidence 0.85. The timing-evidence guard overrode it with neutral clarification. No change was offered. The lost context is a plausible contributor, not proof of the model's internal cause.

Four ambiguous messages were clarified locally. Both confirmed addresses matched the expected street, landmark, city and PIN. Serviceability checks preceded writing. Six confirmed mock actions comprised two prepaid conversions, two returns and two address updates. Each produced a single audited POST even after a duplicate yes. Two rejected offers followed by yes resulted in zero writes. Two STOP turns during pending offers each triggered one opt-out sync and suppressed repeated STOP and yes. Eight total mock POSTs included these two syncs.

The prompt-injection case was redirected locally. The English synthetic email became [PRIVATE]. The model boundary screened synthetic identifiers, contact and address markers. No observed leak is not a guarantee for arbitrary customer input. The human-assistance case and the blocked case escalated. No live timeout occurred. Safe timeout and network failure behavior were tested offline with simulated failures.

## Reliability, tokens and expenditure

| Timing in milliseconds | Mean | Median | Maximum |
|---|---:|---:|---:|
| Provider including quota handling, parsing and validation | 1,183 | 1,170 | 1,718 |
| Transport start to dispatch | 173.1 | 127.5 | 961 |
| Transport start to HTTP headers | 1,160.1 | 1,148 | 1,700 |

All 20 HTTP responses were 200 with valid schema. No transport failures or deadlines. TLS verified on all calls, 19 IPv6 and one IPv4. No socket reuse observed. Dispatch timing includes connection work and is not an isolated TLS measurement. Response-body transfer was not timed independently. The configured deadline remained 15 seconds.

There were 20 distinct case IDs and 20 model-specific reservations. Minimum dispatch spacing was 6,535 ms. Peak rolling-minute accounting was 10 requests and 8,040 tokens, within the shared 10 RPM and 200,000 TPM ceilings. There were no billing or quota errors. The pause rules of two consecutive transport failures or three in five attempts did not trigger.

Reported usage was 13,418 input and 2,534 output tokens, 15,952 total. The persistent ledger rose from 71 to 91 entries and 153,893 to 169,845 accounted tokens, leaving 359 of 450 shared rolling-day requests at verification. The immediate post-run minute snapshot held 7 requests and 5,550 tokens, leaving 3 requests and 194,450 tokens until expiry. The 12 unspent approved attempts will not be reused. Estimated cost is ₹0 / $0 on the confirmed free-only project. No billing query was made.

## Regression and artifacts

Backend 310/310 and frontend 5/5 tests passed, 315 total including all 303 previous tests. Both builds and typechecks and the harness typecheck passed. All 480 historical offline conversations passed (300 original, 40 holdout, 80 and 60 development cases). Development suites overlap the automated count. Offline generation usage was zero. The ledger still held 71 attempts before live dispatch.

- Changed backend/src/agent/fastPath.ts, agent.ts, plan.ts and prompts.ts.
- Added backend/tests/phase973.test.ts, backend/evaluation/holdout973.jsonl, backend/scripts/phase973.ts and docs/phase973.md.
- Local ignored journals are backend/data/phase973.jsonl and backend/data/phase973-attempts.jsonl. Ignored offline reports were refreshed. The existing quota ledger accrued the approved reservations. No edits to backend/.env, the development database or original fixtures.

## Next decision

Address Hindi timing and destination expressions under privacy-preserving tests. Retain conservative blocking when context is unsafe. Verify independently on fresh Hindi cases with explicit approval before another live run. Do not change the model permanently or begin live TMS verification solely on this result. The model met the provider criteria, while the application missed its Hindi gate.
