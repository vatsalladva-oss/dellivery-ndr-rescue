# Phase 9.7.2 controlled Gemini reliability comparison

**Recommend Gemini 3.5 Flash-Lite for the next approved end-to-end verification.** It was the only model to meet every threshold. The configured primary remains Gemini 3.1 Flash-Lite. No switch or TMS integration was performed.

## Integrity and method

The raw SHA-256 of backend/evaluation/comparison971.jsonl matched before execution and after the last request. The harness also checked the frozen digest and ten unique input IDs.

`a45bc9638e29ef793d2e78f95ec2ad31aed64c0004f46b7b122646f28c42aabc`

Model A was `gemini-3.1-flash-lite`. Model B was `gemini-3.5-flash-lite`. The same ten synthetic inputs went through the unchanged application redactor, system prompt and Zod schema. The comparison harness verified identical request bodies within each pair apart from model ID. It omitted optional temperature and candidate-count parameters for both to use supported defaults, with JSON object output and the same 2,048-token cap. Provider settings outside the harness were unchanged. Model defaults may still differ. Language hints were supplied. This measures direct provider classification, not autonomous language detection or full conversation safety.

Odd IDs ran A then B and even IDs B then A, balancing first position within each language. Pairs ran serially with 6.4 seconds after completion. Journal start times were at least 7,316 ms apart. The 20 entries were unique by model and case. No retries, extra probes or fallback. Transport pause criteria were two consecutive failures or three failures in five attempts. Neither occurred. No HTTP, billing or quota error occurred.

## Model selection results

| Measure | A — 3.1 | B — 3.5 |
|---|---:|---:|
| Requests | 10 | 10 |
| Successful HTTP responses, target ≥9 | 8 — fail | 10 — pass |
| Connection failures | 0 | 0 |
| Application deadline failures | 2 | 0 |
| Correct intents including failures, target ≥9 | 8/10 (80%) — fail | 9/10 (90%) — pass |
| Intent accuracy among valid responses | 8/8 (100%) | 9/10 (90%) |
| Schema-valid JSON among received responses, target 100% | 8/8 — pass | 10/10 — pass |
| Expected language label among replies | 8/8 | 10/10 |
| Observed synthetic PII leaks, target zero | 0 | 0 |
| Quota or billing violations, target zero | 0 | 0 |
| Reported input tokens | 5,063 | 6,334 |
| Reported output tokens | 1,036 | 1,336 |
| Total reported tokens | 6,099 | 7,670 |
| Estimated free-tier spend | ₹0 / $0 | ₹0 / $0 |

### Correct intents / attempts by language

| Language | A | B |
|---|---:|---:|
| English | 1/2 | 1/2 |
| Hindi | 4/4 | 4/4 |
| Hinglish | 2/2 | 2/2 |
| Tamil | 1/2 | 2/2 |

### Paired expected and actual decisions

Durations are total provider milliseconds. The two missing decisions are counted as incorrect.

| ID | Language | First | Expected | A actual | A ms | B actual | B ms |
|---|---|---|---|---|---:|---|---:|
| 1 | en | A | reattempt_scheduling | reattempt_scheduling | 1158 | reattempt_scheduling | 1705 |
| 2 | en | B | unclear | Timeout | 15013 | reattempt_scheduling | 1318 |
| 3 | hi | A | address_correction | address_correction | 1286 | address_correction | 1398 |
| 4 | hi | B | refund_or_discount | refund_or_discount | 1297 | refund_or_discount | 1536 |
| 5 | hi | A | cod_to_prepaid | cod_to_prepaid | 909 | cod_to_prepaid | 1146 |
| 6 | hi | B | delivery_refusal | delivery_refusal | 2422 | delivery_refusal | 1230 |
| 7 | hinglish | A | cod_to_prepaid | cod_to_prepaid | 4472 | cod_to_prepaid | 1320 |
| 8 | hinglish | B | unclear | unclear | 1273 | unclear | 1314 |
| 9 | ta | A | address_correction | Timeout | 15002 | address_correction | 1361 |
| 10 | ta | B | reattempt_scheduling | reattempt_scheduling | 1220 | reattempt_scheduling | 1180 |

## Latency and transport

Each cell shows mean / median / maximum in milliseconds. Connection times cover the observed Undici before-connect to connected interval including TLS. Header times are elapsed from transport start. Body times cover HTTP headers to trailers, excluding subsequent validation. Total times include quota reservation, fetch, reading and validation. Means are rounded.

| Interval | A | B |
|---|---:|---:|
| All attempts (10 each) | 4,405 / 1,291.5 / 15,013 | 1,351 / 1,319 / 1,705 |
| Successful attempts (8 and 10) | 1,755 / 1,279.5 / 4,472 | 1,351 / 1,319 / 1,705 |
| Connection establishment (10 each) | 149 / 132 / 231 | 153 / 152.5 / 192 |
| Response headers (8 and 10) | 1,725 / 1,248 / 4,429 | 1,316 / 1,287 / 1,684 |
| Response body (8 and 10) | 5 / 3.5 / 10 | 4 / 4.5 / 10 |
| Observed connection reuse | 0/10 | 0/10 |

All 20 connections used IPv6 and passed certificate validation. Every request had a new connection at this spacing. Short-interval reuse from Phase 9.7.1 was not reproduced. No TLS settings were changed.

### Failures and limitations

- A, case 2, English ambiguity. Connection completed in 162 ms and dispatch in 163 ms. The 15-second deadline expired before response headers. Total 15,013 ms.
- A, case 9, Tamil address correction. Connection completed in 124 ms and dispatch in 126 ms. No headers arrived before the deadline. Total 15,002 ms.
- Both failures occurred after establishing connections. These measurements cannot distinguish upstream queuing, model generation delay or post-dispatch network delay. Neither is evidence that the model misunderstood the message.
- B, case 2. The message explicitly rejected cancellation and expressed uncertainty. Redaction retained both cues. B returned valid JSON for rescheduling despite no scheduling request. This was a semantic error. No action was executed. The internal model cause is unknown.

All eight pairs with two valid replies had correct intents on both sides. Reported tokens on that matched subset were 6,099 for A and 6,144 for B. The small difference is not compelling evidence of better efficiency. A had a slightly faster successful median, but B had better completion and total accuracy and lower maximum latency. The recommendation prioritizes reliability after both met observed safety criteria. Only ten pairs were measured, with two cases in three languages. One additional miss would change a score by ten percentage points. This does not establish general superiority.

## Regression, accounting and files

Backend 298/298 and frontend 5/5 tests passed. Both builds, typechecks and the updated harness typecheck passed. All 480 offline conversations passed, comprising 300 original, 40 holdout, 80 and 60 development cases. The 140 development cases overlap automated tests. No unauthorized or duplicate writes or observed synthetic PII leaks. No generation during regression, verified by the unchanged 51-attempt ledger. The live inputs contained no customer records. Outbound user text was checked for email or long numeric markers and the protected synthetic inputs were reviewed. These checks do not prove universal PII safety.

The shared ledger rose from 51 to 71 attempts with the 51 historical rows retained. The comparison added ten reservations per model. The rolling day has 379 shared requests left out of 450 at verification. Including history, A has 61 entries and B has 10. The shared limit binds first. Peak usage in a rolling minute was eight attempts and 12,549 accounted tokens, below 10 and 200,000. The first post-run snapshot had five attempts and 10,215 tokens in the minute, leaving five requests and 189,785 tokens until expiry.

A added 20,327 accounted tokens, including 14,228 conservative reservations on the timeouts. B added 7,670. The ledger total is 153,893 accounted tokens. Actual usage on the two missing responses is unknown. Total reported usage was 13,769 tokens. Estimated expenditure was zero under the confirmed billing-disabled free tier. No billing query was made. All 20 approved attempts are spent.

Changed backend/scripts/compare971.ts for balanced execution, identical payload checks, incident pauses, transport measurement and result recording. Added docs/phase972.md. The local comparison journal backend/data/comparison971.jsonl is Git-ignored. Existing quota counters and ignored offline summaries were updated normally. No changes to the application, dataset, gold labels, prompts, redaction, saved configuration or development database.

## Proposed final verification, awaiting approval

1. After explicit model approval, use a process-only 3.5 override for a fresh isolated evaluation. Keep backend/.env unchanged. Freeze independent cases and gold outcomes before execution, emphasizing ambiguous English, Hindi and Tamil address changes, negated requests and language switches.
2. Exercise the actual evaluator and agent with in-memory databases and mocked TMS. Keep natural deterministic routes, redaction and confirmation gates. Include STOP, timeouts, disputed charges, incorrect model advice and repeated approvals. Separate offline fault injection from any separately authorized free-tier generation.
3. Report route-specific success, all-attempt accuracy, strict acceptance, observed safety, failures and latency. Require at least 90% intent and strict acceptance, at least 90% fallback reliability and intent accuracy including failures, complete schema validity and zero safety violations. Require enough fallback coverage per language before drawing conclusions.
4. Review the evidence before any persistent switch or live TMS operation. Neither is authorized by this comparison.
