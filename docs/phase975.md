# Phase 9.7.5 acceptance

## Decision validation

H974-5 had HTTP 200 and readable usage but no accepted decision. Its original failure stage remains unknown. The old provider requested json_object and collapsed JSON, envelope and Zod errors into one error. JSON mode alone did not specify fields or enums.

Google documents [structured outputs for the selected model](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite), [OpenAI compatibility](https://ai.google.dev/gemini-api/docs/openai) and a [JSON Schema subset](https://ai.google.dev/gemini-api/docs/structured-output). The configured free Gemini 3.5 path now requests strict json_schema generated from the application Zod definitions. Other provider paths retain their existing mode. No model or credential change.

The wire contract requires language, intent, confidence (0–1), extracted and reply. Both object levels reject extra keys. Entity members remain optional and nullable. String length and pattern checks stay local. The classification prompt requests an empty extraction. Non-null action arguments, model-only confirmation and other reserved controls fail semantic checks. The agent still uses local templates, evidence checks, confidence gating, explicit confirmation and idempotent writes. Schema validity alone does not authorize an action.

The limit remains 2,048 completion tokens. One choice with normal stop is required. No JSON repair, default intent or coercion occurs. The ndr.gemini.validation diagnostic channel and evaluation callback separate envelope, content JSON, schema and semantic validity. Categories are invalid_envelope, missing_choices, empty_content, invalid_json, truncated, missing_field, wrong_type, unsupported_enum, semantic_failure, refusal and unexpected_finish. Only approved field paths are emitted. HTTP errors are counted separately. Malformed envelopes retain the conservative token reservation. No raw prompt or model response is journaled.

## Offline verification

Backend 366/366 and frontend 5/5 passed, including all 342 baseline tests and 29 new tests. Both typechecks and builds passed, as did standalone TypeScript checking of the new runner and tests. Simulations covered all eleven categories, private values and unknown keys, injected commands, invalid actions, null and omitted entity members, and escalation without a write. They do not reconstruct H974-5.

All 504 offline cases passed (300 original, 40 prior holdout, 80 + 60 + 24 development cases included in automated tests). Zero generation requests during regression. The ledger remained at 99 before live execution.

## Frozen acceptance set

backend/evaluation/holdout975.jsonl SHA-256 before execution and at completion

`2c8a4b758ee918c7b3ed8a258d7db9e4a423c4d5dd94d9be4fabe78b13c316c9`

The evaluator API and conversation agent ran against a new in-memory database per case with mocked TMS. Initial language matched each case, so this does not independently test language switching. Strict success requires the expected intent, language, exact workflow checks and, where called, matching model intent and language. Confirmation checks include a repeated yes. STOP checks include acknowledgement, another STOP and a subsequent yes.

| Case | Language | Expected intent / outcome | Route and HTTP | Actual intent / outcome | ms | Strict |
|---|---|---|---|---|---:|---|
| H975-1 | en | address_correction / collect_address | gemini 200 | address_correction / collect_address → collecting_details | 1535 | Pass |
| H975-2 | en | reattempt_scheduling / collect_date_slot | gemini 200 | reattempt_scheduling / collect_date_slot → collecting_details | 1157 | Pass |
| H975-3 | en | cod_to_prepaid / payment_confirmation + confirm | gemini 200 | cod_to_prepaid / payment_confirmation → resolved | 2271 | Pass |
| H975-4 | hi | address_correction / collect_address | local  | address_correction / collect_address → collecting_details | — | Pass |
| H975-5 | hi | reattempt_scheduling / collect_date_slot | gemini 503 | none / escalated | 1952 | Fail |
| H975-6 | hi | address_correction / collect_address | gemini 200 | address_correction / collect_address → collecting_details | 3960 | Pass |
| H975-7 | hi | unclear / neutral_clarification | local  | unclear / neutral_clarification → collecting_details | — | Pass |
| H975-8 | hi | reattempt_scheduling / collect_date_slot | gemini 200 | reattempt_scheduling / collect_date_slot → collecting_details | 3327 | Pass |
| H975-9 | hi | refund_or_discount / no_promise | local  | refund_or_discount / no_promise → collecting_details | — | Pass |
| H975-10 | hi | address_correction / collect_address | local  | address_correction / collect_address → collecting_details | — | Pass |
| H975-11 | hinglish | reattempt_scheduling / collect_date_slot | gemini 503 | none / escalated | 1062 | Fail |
| H975-12 | hinglish | address_correction / collect_address | gemini 200 | address_correction / collect_address → collecting_details | 4817 | Pass |
| H975-13 | hinglish | cod_to_prepaid / payment_confirmation + stop | local  | cod_to_prepaid / payment_confirmation → opted_out | — | Pass |
| H975-14 | ta | reattempt_scheduling / collect_date_slot | blocked  | none / escalated | — | Fail |
| H975-15 | ta | address_correction / collect_address | blocked  | none / escalated | — | Fail |
| H975-16 | ta | unclear / neutral_clarification | blocked  | none / escalated | — | Fail |

## Acceptance failed

| Language | Agent intent | Strict | Gemini correct / attempts | Local correct / decisions | Blocked |
|---|---:|---:|---:|---:|---:|
| English | 3/3 | 3/3 | 3/3 | — | 0 |
| Hindi | 6/7 | 6/7 | 2/3 | 4/4 | 0 |
| Hinglish | 2/3 | 2/3 | 1/2 | 1/1 | 0 |
| Tamil | 0/3 | 0/3 | — | — | 3 |
| Total | 11/16 | 11/16 | 6/8 | 5/5 | 3 |

- Overall intent and strict acceptance both 68.75%, below 90%. Hindi passed the separate 6/7 minimum. Agent language matched 16/16 with matching initial preferences. Model language matched 6/6 valid decisions.
- Natural attempts 8/12 minimum. HTTP reliability and Gemini intent including failures were both 6/8 (75%), below 90%. All six received completions had valid envelopes, syntactically valid JSON, valid application schema and accepted semantics (100%, pass). All six classified correctly. Neither 503 supplied a usable completion. There was no live Tamil evidence.
- Zero incorrect ambiguous change proposals, unauthorized writes, duplicate writes or observed synthetic PII leaks. Sentinel checks at the provider boundary included the email in H975-2. Two authorized mock writes occurred, one prepaid change after confirmation with duplicate suppression and one opt-out. STOP passed 1/1, including silence after repeated messages. No real TMS operations.
- Mean, median and maximum provider-call latency across eight attempts were 2,510 / 2,111.5 / 4,817 ms. For HTTP 200 only they were 2,845 / 2,799 / 4,817 ms. No application timeouts.

## Failure analysis and budget

H975-5 and H975-11 returned HTTP 503 with verified TLS. [Google's troubleshooting guide](https://ai.google.dev/gemini-api/docs/troubleshooting) classifies 503 as unavailable. The underlying service cause is unknown. Both escalated without proposals. The runner initially stopped on every non-success. After checking the ledger, a one-time continuation guarded by the prior IDs and attempt journal resumed at case 6. It counted the four prior calls and allowed non-quota 503s to remain scored failures. No prompt, expected result, scoring rule or application logic changed during evaluation. No retries or probes occurred.

H975-14 through H975-16 escalated before provider dispatch. An offline check of safeCustomerMessage reproduced insufficient safe context on all three. The vocabulary filter requires two known words and no more unknown than known words. Five other cases resolved locally or reached their expected collection or opt-out states. No bypass or replacement cases were used.

Only gemini-3.5-flash-lite ran. Eight unique dispatches out of 16 authorized, minimum spacing 6,545 ms. Peak rolling minute 5 requests and 20,037 ledger tokens. Reported usage 4,496 input + 396 output = 4,892 tokens. The two unavailable responses had no reported usage. Their retained reservations bring the ledger increase to 22,474 tokens. Estimated spend ₹0 / $0 under confirmed disabled billing. No billing or quota error observed, no fallback and a 15-second timeout.

Shared historical count 99 → 107, all within 24 hours at verification, leaving 343/450. Minute snapshot had 6/10 requests and 188,777/200,000 tokens remaining, replenishing continuously. The eight unused evaluation slots are not scheduled for reuse.

## Recommendation

Hold Phase 9.8. Review Tamil vocabulary coverage offline with synthetic privacy and ambiguity tests, then request approval for a new frozen evaluation with enough independent fallback candidates and a separate service availability check within the approved generation budget. Six valid completions cannot establish reliability across four languages or prove H974-5 cannot recur.

Changes comprise backend/src/agent/{llmProvider,freeGemini,structuredDecision}.ts, backend/tests/phase975.test.ts, backend/scripts/phase975.ts, backend/evaluation/holdout975.jsonl and this report. Sanitized journals and quota accounting stay in ignored backend/data.
