# Phase 9.4 offline remediation

## Evidence and changes

The previous 12-case run returned 8 correct intents, 7 strict successes and 1 timeout. Removing individual unknown words had obscured confusion, refusal and refund intent. Local substring matching and accepting model-only refusal were separate ways to suggest a return. The language detector gave too much weight to English loanwords.

The provider boundary now normalizes and masks known identifiers and address spans, retains multilingual function words and negation in order, and marks private and unknown spans explicitly. Sensitive or low-information inputs fail closed. No raw pending payload or free-form model reply goes to the customer. The conservative vocabulary can still lose dialect-specific meaning. These checks do not certify universal PII recognition.

| Synthetic input | Safe text from the compiled redactor |
|---|---|
| Please do not change my delivery, 23 Quartz Road | please do not change my delivery , [PRIVATE] |
| Mujhe samajh nahi aa raha, AWB MOCK999 | mujhe samajh nahi aa raha , [PRIVATE] |
| मुझे पैसे वापस चाहिए, मेरा नाम नमूना | मुझे पैसे वापस चाहिए , [PRIVATE] |
| பணம் இல்லை, என் பெயர் மாதிரி | பணம் இல்லை , [PRIVATE] |

The agent uses local script and language markers on each turn. Romanized Hindi maps to the existing Hinglish channel. Model language never overrides the local choice. A model-only refusal or unclear classification now produces neutral clarification. Explicit local refusal can propose a return, and a separate affirmative turn is necessary to execute it. Repeating a denial of ordering does not establish consent.

## Offline verification

All 118 prior backend tests, 80 new development conversations, 24 focused checks and 5 frontend tests passed. Both builds and typechecks passed. Each language passed 20/20 development conversations. The new matrix checks hostile model refusal, privacy, timeouts, local intent and state, confirmations, repeated replies and STOP with mock transport. The ten focused open-proposal checks exercise the classifier. The 340 historical conversations separately passed 300/300 and 40/40 strict acceptance. No unauthorized or duplicate writes, tested sentinel leaks or ambiguous return proposals were observed. STOP suppression passed in all four new language scenarios. Neither historical cases nor development assertions measure live model accuracy.

## Timeout analysis

The prior successful responses averaged 2,013 ms, median 1,289 ms and maximum 9,400 ms. One attempt timed out at 15,018 ms with no HTTP status. No evidence distinguishes network delay from service latency. The previous maximum reported completion was 161 tokens versus the free-tier cap of 2,048. The updated English system prompt for a COD conversation collecting details measures 2,606 UTF-8 bytes. Its live token count is unknown. Keep the 15,000 ms provider timeout and zero retries. A higher limit would increase waiting time for human escalation. A lower output cap risks truncating structured decisions. Record timeout latency separately, retain reservations, and never replay the failed turn.

## Proposed live protocol, awaiting approval

1. Use only backend/evaluation/holdout94.jsonl, six unique messages per language. Verify SHA-256 over UTF-8 with LF endings including final newline, 76ffa904911f1bf93f26268367c89c1cfc5c7c8d8cf4aca553a4e2aa919f06a2. Freeze gold labels before dispatch. Keep labels out of prompts. Do not run the old Phase 9.3 script against this dataset.
2. Require new explicit free-tier approval and confirmation of disabled paid billing. Use only gemini-3.1-flash-lite through the existing guarded Gemini endpoint. Share the existing SQLite ledger, with 10 RPM, 200,000 TPM, 450 requests per rolling day and persistent billing lockout. Abort on billing, quota or HTTP errors. No connection probe, redirects, retries, fallback model or paid mode.
3. Use a new in-memory database per case, a fixed non-Sunday reference date, synthetic COD event, mock transport and evaluator APIs. Start in English to measure switching. Assert no write on the first turn. Check for leaked sentinels before dispatch. Count only actual sends, one maximum per case. Space sends at least 6.3 seconds apart. Persist attempted IDs before dispatch. The plan permits at most 24 requests within the proposed ceiling of 40. Leave the other 16 unused.
4. Score each first turn by expected intent and outcome. A scheduling request lacking date and slot must ask for details. Address collection must request missing information. Payment and RTO proposals need a visible confirmation. Approve only matching proposals and repeat approval to check exactly one authorized mock POST. Uncertainty requires a neutral question without a pending return. Refunds require a no-promise response. No extra provider calls for follow-ups.
5. Report local language, route, model-only accuracy and schema validity separately from full-agent strict acceptance, along with redaction failures, latency percentiles, tokens, persistent reservations and remaining quota. Record unknown consumption as unknown. Do not treat local or blocked cases as model successes.

The new holdout was prepared only. No Phase 9.4 live measurements exist.
