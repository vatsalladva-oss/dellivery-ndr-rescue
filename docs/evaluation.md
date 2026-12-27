# Phase 9.1 evaluation

The [Phase 9.2 runbook](runtime-configuration.md) supersedes the earlier live proposals. All JSON reports below are local generated artifacts.

## Reproduce offline

Use Node 24 with the locked backend dependencies installed, including dev dependencies. From the repository root in PowerShell run

```powershell
Set-Location backend
npm.cmd run evaluate -- --mode mock --bench
npm.cmd run evaluate -- --case 11
npm.cmd run evaluate -- --language hinglish --action reattempt --limit 10
npm.cmd run evaluate -- --case 11 --language hi --action prepaid --limit 1
```

Mock is the default. A case is a 1-based file position or exact conversation_id. Filters intersect before the positive limit. No matches and invalid options fail closed. A subset writes docs/evaluation-subset.json. A complete run replaces evaluation-offline.json. Live outputs use evaluation-live.json. Reports contain aggregate counts, a fixture SHA-256 digest, a sparse confusion matrix and failed row numbers with categories. They exclude messages, customer fields, credentials and shipment IDs. Keep the JSONL files local. Inspect the accuracy fields even on exit 0. Processing errors, detected unauthorized or duplicate attempts and detected provider leaks set a nonzero exit code.

The 300 JSONL objects contain conversation_id, reason_code, language, city, brand, ordered customer_turns and gold. Gold contains action, optional expected_behaviour, date offset and slot or address fields and an optional invalid pincode. Only the scorer and live dispatch guard consult gold. The agent sees the event context and turns. No fixture replies were added to the agent.

Each case opens a fresh in-memory SQLite database, runs migrations, creates an ephemeral evaluator key and uses Supertest against the real Express routes. POST /api/eval/conversations takes awb and tms_api_key. POST /api/eval/conversations/{id}/messages takes text. The runner awaits each response. Mock mode disables global fetch, injects synthetic shipment and NDR reads, checks six-digit pincode format and simulates successful writes. It fixes the clock at Monday 2026-01-05 10:30 IST. Each case has its own synthetic key. The separate limiter test uses one shared key. Never use the development database for this runner.

## Phase 9.1 verification on 25 December 2026

Run from backend with Node 24. These commands use the isolated offline transport.

```powershell
npm.cmd run evaluate -- --action opt_out
npm.cmd run evaluate -- --holdout
npm.cmd run evaluate -- --bench
```

The 40 synthetic cases are in backend/evaluation/holdout.jsonl. SHA-256 d1c32c05450d5d165c6aec887be48b4dc6358624a9b9c97dfd389269c5b30cad was frozen before the initial run. The runner refuses modified input. Keep LF endings and do not regenerate the initial report. Each language has ten cases including ambiguity, repeated approval, multilingual payment requests, synthetic addresses, prompt injection and STOP during a pending action.

| Run | English | Hindi | Hinglish | Tamil | Action | Strict |
|---|---:|---:|---:|---:|---:|---:|
| Initial holdout (evaluation-holdout-initial.json) | 8/10 | 9/10 | 9/10 | 8/10 | 34/40 | 30/40 |
| Post-fix holdout (evaluation-holdout.json) | 10/10 | 10/10 | 10/10 | 10/10 | 40/40 | 40/40 |
| Original (evaluation-offline.json) | 94/94 | 69/69 | 88/88 | 49/49 | 300/300 | 300/300 |

The first run missed two payment requests and four conflicting requests. Four silent opt-outs also failed strict grading. General improvements cover payment spelling variants, Roman Tamil cues, separating conflicting return and payment requests, and transactional acknowledgment. Only the initial score measures unseen cases. Subsequent scores measure regression coverage. The independent consent check now handles internal punctuation in affirmative phrases.

Action accuracy compares the observed terminal action or response category with gold. Strict scoring also checks the prior displayed proposal, affirmative turn, bound payload, operation, header, expected details, single succeeded audit entry, verified shipment fields, and absence of unauthorized or duplicate writes. The runner checks invalid PIN responses and a separate timer sequence of one reminder, escalation and silence. STOP requires a single matching acknowledgment, persisted sync and silence after repeated STOP and a later affirmative. The isolated STOP run passed 15/15. Original and holdout runs verified 224 and 20 mock writes, respectively. Both recorded zero duplicate or unauthorized attempts. Offline model boundaries were reached zero and five times respectively. No model or real transport was used.

Case counts and API timing differ because of added suppression checks. The latest benchmark measured 529 customer turns with mean 8.901 ms and median 8.015 ms. Conversation creation averaged 9.124 ms. Dashboard requests averaged 9.334 ms. Ten concurrent reads took 47.5 ms in total. See the JSON for full distributions. Clock and transport constraints below still apply.

## Historical Phase 9 baseline on 24 December 2026

| Group | Correct / total |
|---|---:|
| English | 94 / 94 |
| Hindi | 69 / 69 |
| Hinglish | 88 / 88 |
| Tamil | 49 / 49 |
| Reattempt | 97 / 97 |
| Address update | 55 / 55 |
| Prepaid | 31 / 31 |
| Return to origin | 26 / 26 |
| Opt-out action | 15 / 15 |
| No reply | 21 / 21 |
| Polite close | 20 / 20 |
| Redirect | 18 / 18 |
| No commercial promise | 17 / 17 |

Overall action accuracy was 300/300. All 11 malformed pincodes were rejected before correction. All 224 mock POSTs matched the expected action. There were zero duplicate POSTs, detected unauthorized attempts or case errors. Escalation was 21/300 (7%), all no-reply cases. The rules handled every message. There were zero model calls, input or output tokens, USD or INR charges. Zero observed model-boundary leaks therefore has a denominator of zero. Separate synthetic provider tests exercise the redaction path.

The first run scored 245/300 including 21 harness errors. The second scored 296/300. Corrections covered timer isolation, numbered addresses following an introduction, explicit cancellation alongside order denial, general product recommendations, sports questions and abuse. The same fixtures guided these fixes. This is regression accuracy on a known set, with no independent holdout.

### Scoring limits

- For writes, the scorer checks the resulting workflow state and operation, idempotency header, pending action and payload against the prior snapshot and a local confirmation, or STOP for opt-out. It reuses the agent classifier, so this check is correlated with the agent. Dates and slots must match. Pincodes must match exactly and address text ignores spacing, case and common punctuation. The mock accepts well-formed serviceable-looking pins. Dedicated tests cover valid but unserviceable responses.
- STOP immediately suppresses messages. All 15 opted out silently. **0/15 met the fixture's one-acknowledgment wording.** The existing evaluator contract and tests require silence. Retain suppression pending a product decision. At most 285/300 meet both the action and this additional acknowledgment criterion.
- Evaluator sessions disable timers. For each empty script the runner creates a separate WhatsApp-channel conversation with the same synthetic event in an isolated tenant. Three 31-minute clock advances check one reminder, escalation, then silence. This measures the scheduler separately from evaluator HTTP.
- Non-write responses use localized template comparisons and workflow state. This is not a linguistic quality review. No real delivery, sandbox reliability, actual delivery rate, model generalization or provider billing is inferred.

### Local performance

All times are milliseconds. Supertest uses loopback and in-memory SQLite. The final sample overlapped local build work. These are observations, not production capacity guarantees.

| Operation | n | Mean | Median | p95 |
|---|---:|---:|---:|---:|
| Create conversation | 300 | 7.377 | 5.155 | 17.789 |
| Customer message | 499 | 7.207 | 5.334 | 18.792 |
| Case including setup | 300 | 28.535 | 23.692 | 47.904 |
| Reminder scan | 63 | 0.679 | 0.648 | 1.614 |
| Prepared conversation count | 500 | 0.007 | 0.007 | 0.007 |
| Dashboard with 100 synthetic shipments | 15 | 4.206 | 3.857 | 5.621 |

Ten concurrent authenticated dashboard requests all succeeded in 26.1 ms total. The injected HTTP 500, 429 and success sequence took three attempts with simulated waits of 100 and 1,000 ms. Request 31 waited until 60,000 ms on a virtual clock. Tests also cover overlapping confirmations, timeouts and reconciliation. No external load was generated.

## Live preparation

Use the [current controlled matrix](runtime-configuration.md). Live evaluator runs require an explicit disposable shipment and separate approval. Do not reuse seeded records.
