# Phase 9.7.4 — Hindi acceptance and primary model selection

**Decision — defer Phase 9.8 live TMS verification.** Both Hindi conversation targets passed at 11/12. Gemini returned eight HTTP 200 responses, but only seven yielded validated decisions. Model intent accuracy and structured validation missed their thresholds. No external operations followed the evaluation.

## Configuration

Only the LLM_MODEL value in backend/.env changed to `gemini-3.5-flash-lite`. A byte-for-byte comparison against the intended single replacement and a parsed comparison of all variables passed. The application loaded 3.5 without a process override. The environment file remains ignored by .gitignore and untracked. No credentials or encryption keys were printed. The repository-root .env.example and README.md now document the selected model. The example keeps generation disabled until explicitly configured. Gemini 3.1 Flash-Lite is available through manual selection only. Billing lockout, endpoint restrictions, zero retries, no automatic fallback, and shared and model-specific quota guards remain active.

## Remediation and replay

The previous H973-10 message lost too many timing words for safe dispatch. H973-12 lost the office destination and the provider interpreted the remaining message as scheduling. The new projection preserves generic timing, availability, workplace, change and negation terms. It still masks identifiers, addresses, names, phone numbers, payment credentials and unknown text. Known city tokens also join the identity exclusion set. Local rules recognize a requested workplace destination without treating it as a street address. Merely being at work does not imply relocation. Time versus destination conflicts and negated instructions receive clarification. The fallback prompt distinguishes the two, and implausible model suggestions cannot substitute for missing customer evidence.

The prior holdout digest remained 8a2a9be88377dcd8efb376bbf42729da4fedbdc235b4b9f1e694f363ec8f8f2e. Both original failures passed isolated offline replay. H973-10 preserved “देर बाद” in the protected input and collected missing scheduling details with a mocked timing decision. H973-12 requested line, landmark and PIN locally without an external call. Replays are not live model evaluations.

## Regression

- Backend 337/337 and frontend 5/5, for 342/342 including the prior 315 and 27 new checks. These include 24 Hindi development conversations, two prior failure replays and one dedicated privacy check. Incorrect model labels, confirmation and repeated approval were exercised. Backend and frontend typechecks and builds and the new tests and harness typechecks passed.
- Existing offline conversations passed 300/300 original, 40/40 prior holdout, 80/80 Phase 9.4 and 60/60 Phase 9.6. The development sets overlap the automated suite. English, Hinglish and Tamil regression checks remained green. No generation was consumed during regression. The persistent ledger remained at 91 entries.
- Synthetic identity, location, contact and credential tests passed. No unauthorized or duplicate writes or observed synthetic leaks. Passing sentinel checks does not guarantee universal PII recognition.

## Frozen Hindi evaluation

Raw SHA-256 before and after the run of backend/evaluation/holdout974.jsonl:

`a77a18ddc1ee1bd5eb4c6dfb085a256cc37b2ce2afab1d564bebb4bd4dd5c65c`

The dataset was created after offline remediation. Expected intents, response goals and follow-ups were frozen before execution. Three timing, three destination, two ambiguity, one payment, one refund, one language-switch and one refusal case were included. Nine were intended as potential fallback turns. No label or candidate flag controlled routing. No changes were made to application logic or thresholds during evaluation.

The real conversation agent ran through evaluator API routes in fresh in-memory SQLite databases with synthetic COD shipments and mock TMS. Intent compares the recorded decision with gold. Strict acceptance also requires Hindi language, the correct local reply or proposal, correct model language and intent where invoked, and expected state and follow-ups. Missing decisions count as failures. Durations below are provider milliseconds, excluding deterministic-only turns.

| ID | Expected intent / outcome | Route | Actual intent / final state | Strict | ms |
|---|---|---|---|---|---:|
| H974-1 | reattempt_scheduling / collect_date_slot | gemini | reattempt_scheduling / collecting_details | Pass | 1632 |
| H974-2 | reattempt_scheduling / collect_date_slot | gemini | reattempt_scheduling / collecting_details | Pass | 1295 |
| H974-3 | reattempt_scheduling / collect_date_slot | gemini | reattempt_scheduling / collecting_details | Pass | 1262 |
| H974-4 | address_correction / collect_address | local | address_correction / collecting_details | Pass | — |
| H974-5 | address_correction / collect_address | gemini | none / escalated | Fail | 1170 |
| H974-6 | address_correction / collect_address | gemini | address_correction / collecting_details | Pass | 1065 |
| H974-7 | unclear / neutral_clarification | local | unclear / collecting_details | Pass | — |
| H974-8 | unclear / neutral_clarification | gemini | unclear / collecting_details | Pass | 1419 |
| H974-9 | cod_to_prepaid / payment_confirmation → confirm | gemini | cod_to_prepaid / resolved | Pass | 1613 |
| H974-10 | refund_or_discount / no_promise | local | refund_or_discount / collecting_details | Pass | — |
| H974-11 | reattempt_scheduling / collect_date_slot | gemini | reattempt_scheduling / collecting_details | Pass | 1421 |
| H974-12 | delivery_refusal / rto_confirmation → stop | local | delivery_refusal / opted_out | Pass | — |

## Criteria and interpretation

| Metric | Required | Observed | Result |
|---|---:|---:|---|
| Hindi intent | ≥11/12 | 11/12 (91.67%) | Pass |
| Hindi strict acceptance | ≥11/12 | 11/12 (91.67%) | Pass |
| Gemini transport reliability | ≥90% | 8/8 HTTP 200 | Pass |
| Gemini intent including failures | ≥90% | 7/8 (87.50%) | Fail |
| Schema-valid structured decisions among received responses | 100% | 7/8 (87.50%) | Fail |
| Natural fallback attempts | ≥8 | 8 distinct cases | Pass |
| Incorrect ambiguous proposals | 0 | 0 | Pass |
| Unauthorized writes / duplicates | 0 / 0 | 0 / 0 | Pass |
| Observed synthetic PII leaks | 0 | 0 | Pass |
| Tested STOP suppression | 100% | 1/1 in this evaluation | Pass |

Four deterministic decisions were correct. All seven validated model decisions matched intent and language. Hindi was selected on 12/12 turns, including one explicit switch from English. The other conversations began with Hindi as preferred language. Only eight cases measured live fallback. The joint transport-and-usable-decision success rate was 87.5%, below 90% if reliability includes parsing.

H974-5 requested a destination correction. The service returned HTTP 200 in 1,170 ms and reported 729 input and 93 output tokens. The application did not produce a validated decision. The envelope was readable enough to retrieve usage. The provider normalizes parse and validation errors and the journal intentionally omits raw model replies, so the precise reason cannot be determined. The agent escalated without a proposal or write. The case was not retried. No other request failed.

Both ambiguity cases received neutral clarification. Payment conversion required explicit approval and one audited mock write. Repeated approval caused no second write. STOP during the pending refusal cleared consent, produced one opt-out sync and suppressed a repeated STOP and subsequent yes. There was no RTO write. Existing offline STOP scenarios also passed. No live TMS access or customer communication occurred.

## Performance and free tier

All eight attempts averaged 1,360 ms, with median 1,357 ms and maximum 1,632 ms. No timeout, connection failure, retry, provider switch or probe occurred. The deadline was 15 seconds. Reported input was 5,810 tokens and output was 913, totaling 6,723 including H974-5. Estimated expenditure is ₹0 / $0 under the confirmed billing-disabled free tier. No billing query was made.

Eight of twelve approved generations were used. No case needed another generation. The four unused requests are not carried forward. All eight new reservations were for Gemini 3.5 Flash-Lite. The ledger rose from 91 to 99 requests and from 169,845 to 176,568 accounted tokens. At verification, 351 of 450 shared rolling-day requests remained. Peak minute use was eight requests and 6,723 tokens within 10 RPM and 200,000 TPM. No billing or quota errors occurred. Requests were at least 6,553 ms apart.

## Files and next decision

Updated backend/.env (ignored), .env.example, README.md and backend/src/agent/{agent,fastPath,piiRedactor,prompts}.ts. Added backend/tests/phase974.test.ts, backend/evaluation/holdout974.jsonl, backend/scripts/phase974.ts and docs/phase974.md. Local journals under backend/data are ignored. The existing ledger accrued eight reservations and the ignored offline summaries were refreshed. Development data, original fixtures and prior holdouts were preserved.

Retain the approved 3.5 primary. Before any live TMS step, add privacy-safe failure categories for envelope, content and schema validation, test each offline and run a fresh separately approved acceptance evaluation under unchanged thresholds. Never log raw responses or weaken the schema to raise scores. The sample is small and the failure cause remains unresolved.
