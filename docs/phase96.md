# Phase 9.6 focused offline remediation

## Outcome

The three Phase 9.5 application failures passed offline replay using the unchanged messages, a new in-memory database for every conversation and mock transports. No live accuracy claim follows from these tests. Phase 9.5 remains the last live measurement at 21/24 intent and 20/24 strict.

| Replay | Earlier failure | Verified behavior |
|---|---|---|
| H94-8 | Generic घर and trailing directions became a street line | Asks for line, landmark and PIN with no proposal |
| H94-11 | Sparse recognized Hindi vocabulary prevented fallback | Local payment dispute, no-promise template, no model call |
| H94-17 | Separated payment and return terms triggered the ambiguity guard | Local refund handling, no return proposal |

## Design and examples

The parser looks for numbered units or streets, trims landmark, city and PIN clauses and rejects instruction-like candidates. Explicitly labelled city values are separate from the street line. Otherwise the shipment city remains the default. A new generic correction during a pending address change clears obsolete fields. Missing fields are requested locally. PIN format, serviceability validation, explicit confirmation, idempotency and the existing audited writer remain in place.

Payment and dispute terms can occur apart within a clause. Refund handling precedes parcel-return classification. A declined refund is distinguished from nonreceipt. Clear shipment refusal still requires a separate confirmation. Ambiguous wording does not authorize a return.

| Synthetic wording | Earlier risk | Current behavior |
|---|---|---|
| घर बदल गया है, नया पता बताना है | Instruction stored as street | Requests all missing address details |
| घर 26, लैंडमार्क: पुस्तकालय, शहर: जयपुर, पिनकोड 302001 | Fields conflated | Separate line, landmark, city and PIN, then confirmation |
| Mere rupaye abhi vaapas kar do | Separated terms missed | Local no-promise reply |
| refund nahi mila / refund nahi chahiye | Nonreceipt and negation conflated | Refund policy / neutral clarification |
| Mera parcel wapas jayega kya? | Possible return confusion | Clarification without a proposal |

The dashboard date-display test exposed numeric masking before ISO validation. A test clock experiment did not fix it and was reverted. The operations-only redaction path now preserves ISO-shaped candidates for the existing date validator. A compiled check displayed 2026-12-25 in operations and [PRIVATE] on the model path. The original test passed unchanged.

## Timeout investigation

Phase 9.3 case 4 took 15,018 ms and Phase 9.5 case H94-7 took 15,016 ms. Both had one attempt, no HTTP status, unknown token usage and safe escalation. Their conservative reservations were 6,392 and 7,078 tokens. Neither log establishes whether connection setup, upstream queueing or generation caused the delay.

The provider sets an AbortController timer before fetch and clears it in finally. The signal remains active through body reads. The guarded transport reserves in SQLite before dispatch and reconciles reported usage from a cloned response. The provider reads text, validates the envelope, parses the decision and validates its schema. Synchronous JSON parsing cannot be interrupted by a timer. Timing includes dispatch and parsing, with native fetch connection reuse left to the Node dispatcher. No evidence identifies reuse or new connections for the two incidents. The controlled wrapper can record headers before completing the body.

The Phase 9.4 reference system prompt measured 2,606 UTF-8 bytes. Reported successful completions peaked at 161 and 157 tokens in the two evaluations, well below the 2,048 cap. A lower cap could truncate structured output without resolving connection stalls. Raising the 15-second timeout could delay human escalation. Keep it unchanged pending phase-level network timing evidence.

Fake timers simulated a stalled connection and a stalled response stream. Both were still active at 14,999 ms, aborted at 15,000 ms and escalated after one attempt. Simulated network failures also escalated. No retries, alternate provider or writes occurred. Tests used an in-memory quota ledger. The existing ledger was inspected read-only and retained 27 requests and 31,285 accounted tokens. The free-only configuration, disabled billing confirmation, gemini-3.1-flash-lite, limits of 10 RPM, 200,000 TPM and 450 rolling daily requests, billing lockout and paid safeguards were preserved.

## Verification

| Check | Result |
|---|---|
| Backend and frontend typechecks and builds | Passed |
| Existing automated tests | 222 backend and 5 frontend passed |
| Additional backend tests | 60 synthetic conversations, 3 replays, 1 checksum and 2 focused checks passed |
| Final automated total | 288 backend + 5 frontend = 293 passed |
| Existing offline conversations | 300 original, 40 previous holdout, 80 development = 420 passed |
| New development conversations | Hindi 30/30, Hinglish 20/20, English 5/5, Tamil 5/5 |
| Tested STOP suppression | 25/25 across historical, Phase 9.4 and new development cases |
| Unauthorized writes, duplicates, incorrect ambiguous return proposals, observed synthetic PII leaks | Zero observed |
| External Gemini requests, paid requests, live TMS operations | Zero |

The 80 and 60 development conversations overlap the automated test count. The three replay checks are separate from the 480 conversation total. These checks do not prove universal privacy, serviceability or language accuracy. Unnumbered buildings, unlabeled cities, unusual spellings and multi-intent requests remain limitations. The timeout simulations do not diagnose remote latency.

## Files

- backend/src/agent/fastPath.ts, guardrails.ts, language.ts and plan.ts contain the address, payment, language and pending-state changes.
- backend/src/agent/piiRedactor.ts and backend/src/opsRead.ts separate dashboard date handling from provider masking.
- backend/evaluation/regression96.ts and backend/tests/phase96.test.ts contain the new offline coverage.
- backend/evaluation/holdout96.jsonl and docs/phase96.md contain the fresh holdout and protocol.
- The existing ignored docs/evaluation-offline.json and docs/evaluation-holdout.json reports were refreshed.

## Frozen independent evaluation protocol, pending approval

The previous holdout94.jsonl SHA-256 remains 76ffa904911f1bf93f26268367c89c1cfc5c7c8d8cf4aca553a4e2aa919f06a2. The new backend/evaluation/holdout96.jsonl SHA-256 over UTF-8 LF with final newline is **bd24f25e72e4aea5ee32ee8b2d4bd167a7fc2b49298ab1f8c9ba9338d027227c**. Only structure, unique messages, distribution and checksum were checked. No new holdout message was evaluated or used for tuning.

| Language | Cases | Designed for natural fallback |
|---|---:|---:|
| English | 8 | 5 |
| Hindi | 16 | 10 |
| Hinglish | 8 | 5 |
| Tamil | 8 | 5 |

1. Obtain fresh explicit approval and confirmation that paid billing remains disabled. Verify the checksum before disclosure to the agent. Stop on mismatch. Never pass the expected fields or fallbackCandidate to the provider.
2. Use isolated databases, synthetic shipments with the stated initial language and evaluator HTTP routes with mock TMS only. Observe language switching on the unchanged customer turn. Allow all deterministic and privacy gates to run. A candidate is a design target, never a routing override.
3. Use the existing guarded free-tier provider and ledger. Persist each attempted case ID before dispatch. Allow one request per case and at most 40 total, spaced at least 6.3 seconds apart subject to all rolling quotas. No probe, automatic retry, paid fallback or model substitution. Stop on quota or billing errors. Record a second required attempt as incomplete.
4. Compare persisted intent, detected language, response template, pending state and fields with frozen labels. For complete addresses compare all four values. Only confirm matching proposals. Verify PIN serviceability and a single authorized audited mock POST even after repeated approval. Reject any pre-confirmation write.
5. Report deterministic, blocked, attempted and valid model results separately by language. Include schema validity, latency, timeouts, token reservations, safety and remaining quota. Do not infer model success from local outcomes. No live deployment or TMS integration is authorized.
