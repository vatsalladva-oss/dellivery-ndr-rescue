# Phase 9.7.1 model selection and connectivity preparation

**No generation requests. Live comparison pending approval.** The application remains configured for 3.1. The diagnostics made two authenticated read-only model metadata GETs and two family-specific TLS handshakes. No TMS calls, customer data or messages were involved.

## Model verification

| Official model | Authenticated OpenAI-compatible model metadata | Structured output | Application evidence |
|---|---|---|---|
| [gemini-3.1-flash-lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.1-flash-lite) | HTTP 200, exact match | Supported | Prior live responses and mocked four-language schema tests |
| [gemini-3.5-flash-lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) | HTTP 200, exact match | Supported | Metadata and mocked four-language schema tests only |

The official model pages identify both stable IDs and free-tier pricing. [Google's OpenAI compatibility guide](https://ai.google.dev/gemini-api/docs/openai) documents the Bearer header, model retrieval, chat completions and structured output. The integration uses https://generativelanguage.googleapis.com/v1beta/openai/chat/completions with JSON object mode, then independently validates the OpenAI envelope and the application's Zod decision schema. A model metadata read does not validate an actual chat request. In particular, 3.5 JSON-mode acceptance, semantic accuracy, response time and token consumption remain unmeasured.

[Google's migration notes](https://aistudio.google.com/docs/whats-new-gemini-3.6) deprecate custom sampling settings for 3.5 Flash-Lite. Its request omits temperature, top_p, top_k and candidate-count parameters. 3.1 retains its existing temperature and single-candidate behavior. Both use the same prompt format and 2,048-token output cap. Consequently this comparison measures the intended application configurations, not an isolated change of model weights.

## Selection and quota accounting

Select one exact ID via LLM_MODEL. The existing provider and gated free probe share the allowlist. The 3.8 model, lookalike strings and alternate destinations are excluded. No implicit fallback, no new provider and no changes to the saved environment. Free mode requires the existing billing-disabled confirmation. The paid probe gate remains separate.

The first future successful reservation adds a model column transactionally under SQLite's immediate write lock. Legacy entries retain their row IDs, timestamps, token reservations and lock flags and receive the previous single allowed model, 3.1. No expiry deletion runs. The legacy database remains untouched during preparation. Historical rows age out of rolling counts without being deleted. A billing lock remains project-wide regardless of age.

Each model and the combined project independently enforce 10 requests and 200,000 reserved tokens per rolling minute, and 450 requests per rolling day. These conservative local ceilings are below the supplied 15 RPM, 250,000 TPM and 500 RPD. Switching models cannot double the allowance. Reservations precede dispatch, reported usage reconciles successful calls, and unknown usage remains reserved. The ledger was unchanged at 51 attempts and 125,896 accounted tokens, with no billing lock. Other clients of the same Google project are outside this local ledger.

## Connectivity observations

Phase 9.7 had five application aborts, six explicit Undici connection timeouts and one unclassified transport failure among 24 attempts. Only 12 HTTP responses arrived. All 12 validated. Connection failures precede model classification, so changing the model alone cannot establish the cause or cure.

Node v24.11.0 used bundled Undici 7.16.0. The diagnostic used OS lookup, a verified TLS handshake to one resolved address per family with Google SNI, then sequential native fetch metadata requests over the default pool. No DNS addresses, secrets, headers or bodies were logged.

| Network family | Addresses | Lookup | TCP + TLS | Validation |
|---|---:|---:|---:|---|
| IPv4 | 8 | 64 ms | 208 ms | TLS 1.3 verified |
| IPv6 | 8 | 49 ms | 213 ms | TLS 1.3 verified |

| Metadata GET | Socket | Dispatch | Response headers |
|---|---|---:|---:|
| 3.1 | New IPv6 | 166 ms | 369 ms |
| 3.5 | Reused IPv6 | 1 ms | 196 ms |

The second request followed a short 300 ms pause. These are elapsed times from request start, not generation latency or a model ranking. The metadata sample demonstrates reuse at short spacing only. At the comparison's longer spacing, an idle pool connection may expire. The observer correlates Undici request and socket events with per-call context and records observed reuse, family, TLS verification, HTTP status, timing and allowlisted failure codes. Missing telemetry is unknown. The first observed socket may have been opened earlier. No raw request or socket is persisted.

Keep default family selection, certificate validation, native pooling, the existing connection behavior and the 15-second application deadline. The separate direct TLS diagnostic uses a 10-second socket inactivity limit. A connection timeout can occur before the application deadline. No permanent cause for intermittent failures was identified. More samples under the actual comparison cadence are required. The observer measures through headers, while the comparison timer includes response body handling and schema validation.

## Offline results

- Backend 298/298, including all 288 existing tests and 10 new tests. Frontend 5/5. Total 303/303. Both builds and typechecks and the added script checks passed.
- All 480 existing offline conversations passed. Original 300/300, historical holdout 40/40, development suites 80/80 and 60/60. The latter two overlap automated tests.
- No unauthorized or duplicate writes or observed synthetic PII leaks. In-memory quota tests checked migration, cross-model limits and lockout. Mocked responses checked both model request formats and schema handling across four language labels. These are not real model predictions.
- English courier, visit and scheduling markers now switch from a prior Hindi preference while Hindi/Hinglish signals retain priority. Tamil location and change phrasing survives projection, and clear relocation requests ask locally for missing details. A synthetic street and PIN remained masked. No changes to explicit consent, RTO authorization or write idempotency.
- The offline preflight validated 10 unique case IDs and protected inputs, with zero requests. No comparison journal was created.

## Proposed comparison, not executed

The frozen UTF-8 LF dataset backend/evaluation/comparison971.jsonl has SHA-256 `a45bc9638e29ef793d2e78f95ec2ad31aed64c0004f46b7b122646f28c42aabc`. It contains two English, four Hindi, two Hinglish and two Tamil cases. Gold labels are withheld from the prompts.

1. Require fresh authorization for 20 free-tier requests, disabled billing confirmation, a dedicated execution flag and the matching checksum. The default script path only prepares inputs. The runner creates an exclusive local journal before dispatch. Do not delete it to replay failures.
2. Compare providers directly on identical protected inputs, with language hints and synthetic COD context. This measures fallback classification under controlled inputs, not natural fallback frequency or autonomous language detection. No shipment operations are present.
3. For each case send 3.1 then 3.5, ten pairs, alternating strictly. Wait 6.4 seconds after each completion before the next dispatch, using the shared ledger, verified HTTPS and the same process. This fixed order may favor the second request through pooling. Review socket reuse separately. The scheduled second arm is independent of the first result. Never retry or substitute a model.
4. Stop on local quota denial, lockout or HTTP error. Record failed attempts and keep unknown token usage separate from estimates. No probe or automatic restart.
5. By model and language report attempts, HTTP success, valid JSON decisions per response, intent hits per attempt and per valid decision, language matches, connection failures, deadlines, mean and median latency, reported input/output tokens and estimated expenditure. Compare matched case pairs separately. Limit conclusions given the small sample and differing network conditions. Estimated free-tier spend is zero under the confirmed billing-disabled configuration.

## Files

- backend/src/agent/freeGemini.ts, llmProvider.ts and geminiTransport.ts implement selection, accounting and transport observation.
- backend/src/agent/language.ts, fastPath.ts and piiRedactor.ts contain language and Tamil context fixes.
- backend/scripts/model-probe.ts keeps the gated probe compatible with explicit model selection.
- backend/scripts/diagnose-gemini.ts and compare971.ts provide read-only diagnostics and the gated comparison.
- backend/evaluation/comparison971.jsonl and backend/tests/phase971.test.ts contain synthetic inputs and regression tests.
- docs/phase971.md records the results. Ignored offline evaluation summaries were refreshed. Existing credentials, original fixtures, historical holdouts, encryption key and development database were preserved.
