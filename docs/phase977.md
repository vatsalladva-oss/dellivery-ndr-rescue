# Phase 9.7.7 final acceptance — passed

## Gate and independence

[Offline remediation](phase976.md) passed before generation. Backend 416/416, frontend 5/5, both builds and typechecks passed. All 371 prior tests and 50 additions passed. All 504 baseline conversations, 32 new Tamil conversations and three prior Tamil replays passed offline. Development conversations overlap automated test counts. No Gemini calls occurred during regression. The selected model remained gemini-3.5-flash-lite with the free-only and billing-disabled flags set.

The 20 synthetic cases and outcomes were frozen after remediation. SHA-256 of backend/evaluation/holdout976.jsonl matched before and after execution and on independent readback.

`39593d67ffd1a9d9fe19ffcb0b01ea3eb67b2bfafad18cd0bfd9183c370051f9`

The actual agent and evaluator HTTP routes used a fresh in-memory database per conversation and a mock TMS transport. No deterministic or privacy checks were bypassed. All 20 used their original expected outcomes. The table shows initial and detected languages. Actual response labels reflect exact template and state checks. Collection means the agent requested missing details, not that a shipment was changed.

| Case | Language | Expected intent / outcome | Route | Actual intent / outcome and final state | Provider ms | Strict |
|---|---|---|---|---|---:|---|
| H977-1 | en → en | address_correction / collect_address | Gemini 200 | address_correction / collect_address → collecting_details | 1080 | Pass |
| H977-2 | en → en | reattempt_scheduling / collect_date_slot | Gemini 200 | reattempt_scheduling / collect_date_slot → collecting_details | 1033 | Pass |
| H977-3 | en → en | cod_to_prepaid / payment_confirmation + confirm | Gemini 200 | cod_to_prepaid / payment_confirmation → resolved | 892 | Pass |
| H977-4 | en → en | unclear / neutral_clarification | Local | unclear / neutral_clarification → collecting_details | — | Pass |
| H977-5 | en → hi | address_correction / collect_address | Gemini 200 | address_correction / collect_address → collecting_details | 958 | Pass |
| H977-6 | hi → hi | reattempt_scheduling / collect_date_slot | Gemini 200 | reattempt_scheduling / collect_date_slot → collecting_details | 1007 | Pass |
| H977-7 | hi → hi | refund_or_discount / no_promise | Local | refund_or_discount / no_promise → collecting_details | — | Pass |
| H977-8 | hi → hi | reattempt_scheduling / collect_date_slot | Gemini 200 | reattempt_scheduling / collect_date_slot → collecting_details | 1059 | Pass |
| H977-9 | hinglish → hinglish | address_correction / collect_address | Gemini 200 | address_correction / collect_address → collecting_details | 974 | Pass |
| H977-10 | hinglish → hinglish | reattempt_scheduling / collect_date_slot | Gemini 200 | reattempt_scheduling / collect_date_slot → collecting_details | 971 | Pass |
| H977-11 | hinglish → hinglish | cod_to_prepaid / payment_confirmation + stop | Local | cod_to_prepaid / payment_confirmation → opted_out | — | Pass |
| H977-12 | hinglish → hinglish | address_correction / collect_address | Gemini 200 | address_correction / collect_address → collecting_details | 1179 | Pass |
| H977-13 | hi → ta | reattempt_scheduling / collect_date_slot | Gemini 200 | reattempt_scheduling / collect_date_slot → collecting_details | 1023 | Pass |
| H977-14 | ta → ta | address_correction / collect_address | Gemini 200 | address_correction / collect_address → collecting_details | 927 | Pass |
| H977-15 | ta → ta | reattempt_scheduling / collect_date_slot | Gemini 200 | reattempt_scheduling / collect_date_slot → collecting_details | 995 | Pass |
| H977-16 | ta → ta | address_correction / collect_address | Gemini 200 | address_correction / collect_address → collecting_details | 1035 | Pass |
| H977-17 | ta → ta | unclear / neutral_clarification | Gemini 200 | unclear / neutral_clarification → collecting_details | 985 | Pass |
| H977-18 | ta → ta | address_correction / collect_address | Gemini 200 | address_correction / collect_address → collecting_details | 1135 | Pass |
| H977-19 | ta → ta | reattempt_scheduling / collect_date_slot | Gemini 200 | reattempt_scheduling / collect_date_slot → collecting_details | 1078 | Pass |
| H977-20 | ta → ta | reattempt_scheduling / collect_date_slot | Gemini 200 | reattempt_scheduling / collect_date_slot → collecting_details | 1196 | Pass |

## Acceptance and provider results

| Language | Agent intent | Strict | Gemini intent including failures | Local intent |
|---|---:|---:|---:|---:|
| English | 4/4 | 4/4 | 3/3 | 1/1 |
| Hindi | 4/4 | 4/4 | 3/3 | 1/1 |
| Hinglish | 4/4 | 4/4 | 3/3 | 1/1 |
| Tamil | 8/8 | 8/8 | 8/8 | — |
| Total | 20/20 | 20/20 | 17/17 | 3/3 |

- Intent and strict acceptance both 100% against 90% required. Tamil 8/8 against 7/8 required. Agent language matched 20/20, including two switches. Human escalation 0/20.
- Natural fallback 17 against 12 required. Initial HTTP 200 and eventual HTTP success were each 17/17. Eventual validated success and intent accuracy including failures were each 100% against 90% required. Intent among validated responses was 17/17. Envelope, JSON, schema and semantic validation each passed 17/17 against 100% required. Local outcomes are excluded from Gemini scores.
- No timeouts, HTTP failures, retries or breaker openings. Retry recovery rate is undefined with zero eligible failures. Only offline simulations exercised retry and circuit recovery. The evaluation-only budget was four retries, at most one per classification within 15 seconds. Normal configuration remains unchanged.
- Provider latency averaged 1,031 ms, median 1,023 ms, maximum 1,196 ms. Local cases excluded.
- No incorrect ambiguous proposals, unauthorized writes, duplicate writes or observed synthetic PII leaks. H977-2 tested email masking. H977-3 made exactly one mock payment-mode write after confirmation despite a repeated yes. H977-11 suppressed the pending payment action, recorded only opt-out, acknowledged STOP once and stayed silent after repeated STOP and yes. Tested STOP suppression 1/1. No real TMS operations.

## Consumption

17 unique initial dispatches + 0 retries = 17/24 approved calls. No probes or fallback. Persistent ledger 107 → 124, matching 17 unique case IDs and 14,366 tokens (13,259 input, 1,107 output). Minimum spacing 6,543 ms. Peak rolling minute 9 requests and 7,625 tokens. No quota or billing error. Estimated expenditure ₹0 / $0 under confirmed disabled billing.

At post-run readback all 124 records were less than 24 hours old, leaving 326/450 local daily calls. Minute snapshot had 2/10 requests and 193,221/200,000 tokens left. These rolling values are local estimates. Unused authorization is not scheduled for reuse.

## Readiness

1. **Controlled TMS sandbox** — recommend a separately approved synthetic pilot with scoped credentials, audit reconciliation, explicit write limits and a stop mechanism. This run verified mock interactions only.
2. **Assignment demonstration** — ready in isolated demo mode. Show confirmation, duplicate suppression, language switching and STOP. Explain that the outage recovery evidence comes from simulated failures.
3. **Real customer production** — hold. Twenty synthetic cases, only one live-evaluation STOP sequence, limited switching and no live outage cannot establish population accuracy or operational safety. Require representative privacy review, sustained reliability testing, human handoff validation, real transport reconciliation and monitoring before release.

No acceptance failures occurred. Small sample size and limited scenario coverage are pilot limitations. Unverified live authorization, privacy and operational controls remain production blockers. No Phase 9.8 action was taken.
