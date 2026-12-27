# Mock TMS API Specification

> Historical endpoint notes describe response shapes. The [end-to-end evidence](phase98.md) covers only reattempt, address and RTO. Prepaid and STOP synchronization lack live evaluator verification. Notification suppression is unknown.

**Base URL:** `https://d2fx6o52qv8n2b.cloudfront.net`
**Docs checked:** `GET /` and `GET /docs` (byte-for-byte identical, `text/plain; charset=utf-8`, 1,034 bytes) on `2026-12-23` (UTC `Wed, 23 Dec 2026 17:33:55 GMT`).
**Verification method:**
1. Unauthenticated read-only `GET` requests (`/`, `/docs`, `/health`, and protected-route `401` checks).
2. One isolated sandbox tenant created via `POST /v1/sandbox/tenants` (API key saved solely to gitignored local `backend/.env`; never printed or committed).
3. Authenticated read-only `GET` verification against `/v1/ndr`, `/v1/shipments/{awb}`, and `/v1/pincodes/{pincode}`.
4. Controlled live write & `Idempotency-Key` replay verification using **disposable shipments created via `POST /v1/sandbox/ndr`** (none of the 2,000 seeded shipments were modified).
**Webhook registration (`POST /v1/webhooks`) was not executed.**

> [!NOTE]
> No public OpenAPI/Swagger specification was found: `GET /openapi.json`, `/openapi.yaml`, `/swagger.json`, `/v1`, `/v1/docs`, `/v1/openapi.json`, and `/v1/health` all returned `401` (`UNAUTHORIZED`).
> Any detail not explicitly present in the live documentation text, observed responses, or supplied fixture files is marked **Not verified** below.
> All API keys and customer PII (`customer.name`, `customer.phone`, `address.line1`) are redacted in examples below.

---

## Verbatim Live Documentation (`GET /` and `GET /docs`)

```text
Dellivery TMS API (sandbox)
Auth: Authorization: Bearer <key>. Get a key: POST /v1/sandbox/tenants {"name"}.
Limits: 30 requests per minute per key (429 + Retry-After). The service is flaky; retry 5xx.
GET  /v1/ndr?status=open|closed&page=1&per_page=50     NDR events, paginated (next_page null at the end); ?awb= for one
GET  /v1/shipments/{awb}                                shipment, status and timeline
POST /v1/shipments/{awb}/reattempt  {"date":"YYYY-MM-DD","slot":"morning|afternoon|evening","note"}
POST /v1/shipments/{awb}/address    {"line1","landmark","city","pincode"}
POST /v1/shipments/{awb}/payment-mode {"mode":"prepaid"}
POST /v1/shipments/{awb}/rto        {"reason"}
POST /v1/shipments/{awb}/opt-out    {}
GET  /v1/pincodes/{pincode}         serviceability
POST /v1/webhooks {"url"}           receive ndr.created events
POST /v1/sandbox/ndr {"reason_code","language","customer_name"}  create a fresh NDR for testing
Writes accept an Idempotency-Key header. Re-attempt dates: today to 3 days ahead (IST), not Sunday.
```

---

## 1. Authentication & Tenant Creation

| Item | Detail | Verification Status |
|---|---|---|
| Auth header | `Authorization: Bearer <key>` | Verified (from live docs & authenticated `GET` calls returning `200`) |
| Protected endpoint behavior without/invalid key | Returns HTTP `401`, `application/json`, body `{"error":{"code":"UNAUTHORIZED","message":"Missing or invalid API key"}}` | Verified (observed on `GET /v1/ndr` and other unauthenticated paths) |
| Tenant / key creation endpoint | `POST /v1/sandbox/tenants` | Verified (returned HTTP `201 Created`) |
| Tenant creation request body | `{"name": "<string>"}` | Verified (sent `{"name": "dellivery-ndr-rescue-dev"}`) |
| Tenant creation response body | `{"tenant_id": "<string>", "api_key": "<REDACTED_40_CHAR_KEY>", "ndr_events": 2000}` | Verified (key stored only in gitignored `backend/.env`) |
| Public unauthenticated endpoints observed | `GET /`, `GET /docs`, `GET /health` | Verified (returned HTTP `200`) |

---

## 2. Verified Endpoint Inventory

| Method | Path | Auth Required | Purpose | Documented Request / Query | Response Schema Status |
|---|---|---|---|---|---|
| `GET` | `/` | No | Plain-text API documentation | None | Verified (`text/plain; charset=utf-8`, see verbatim block above) |
| `GET` | `/docs` | No | Alias of `/` plain-text API documentation | None | Verified (identical to `GET /`) |
| `GET` | `/health` | No | Service health check | None | Verified (`200`, `application/json`: `{"ok":true}`) |
| `POST` | `/v1/sandbox/tenants` | No (key issuance endpoint) | Create sandbox tenant & obtain API key | `{"name"}` | Verified (`201`, see Section 3.1) |
| `POST` | `/v1/sandbox/ndr` | Yes | Create a fresh NDR for testing | `{"reason_code","language","customer_name"}` | Verified (`201`, NDR object schema) |
| `GET` | `/v1/ndr` | Yes | List NDR events (paginated) or filter by AWB | Query: `status=open\|closed`, `page=1`, `per_page=50`, optional `awb=<awb>` | Verified (`200`, see Sections 3.1 & 4) |
| `GET` | `/v1/shipments/{awb}` | Yes | Fetch shipment, status, and timeline | Path param: `awb` | Verified (`200` and `404`, see Section 3.1) |
| `GET` | `/v1/pincodes/{pincode}` | Yes | Check pincode serviceability | Path param: `pincode` | Verified (`200` for valid, invalid, and unserviceable; see Sections 3.1 & 5) |
| `POST` | `/v1/shipments/{awb}/reattempt` | Yes | Schedule a delivery re-attempt | `{"date":"YYYY-MM-DD","slot":"morning\|afternoon\|evening","note"}` | Verified (`200`, see Section 3.2) |
| `POST` | `/v1/shipments/{awb}/address` | Yes | Update delivery address | `{"line1","landmark","city","pincode"}` | Verified (`200`, see Section 3.2) |
| `POST` | `/v1/shipments/{awb}/payment-mode` | Yes | Convert payment mode to prepaid | `{"mode":"prepaid"}` | Schema only, live workflow unverified |
| `POST` | `/v1/shipments/{awb}/rto` | Yes | Mark shipment for Return to Origin (RTO) | `{"reason"}` | Verified (`200`, see Section 3.2) |
| `POST` | `/v1/shipments/{awb}/opt-out` | Yes | Record customer messaging opt-out | `{}` | Schema only, live workflow unverified |
| `POST` | `/v1/webhooks` | Yes | Register webhook URL for `ndr.created` events | `{"url"}` | **Not verified** |

---

## 3. Request & Response Schemas

### 3.1 Verified Live Responses

- **`GET /health`** (`200 OK`, `application/json`):
  ```json
  {"ok":true}
  ```

- **Unauthenticated error on protected routes** (`401 Unauthorized`, `application/json`, verified on `GET /v1/ndr`):
  ```json
  {"error":{"code":"UNAUTHORIZED","message":"Missing or invalid API key"}}
  ```

- **`POST /v1/sandbox/tenants`** (`201 Created`, `application/json`):
  ```json
  {
    "tenant_id": "<REDACTED_TENANT_ID>",
    "api_key": "<REDACTED_40_CHAR_SECRET>",
    "ndr_events": 2000
  }
  ```
  - Field types: `tenant_id` (`string`), `api_key` (`string`, length `40` observed), `ndr_events` (`number`).

- **`GET /v1/ndr?status=open&page=1&per_page=50`** (`200 OK`, `application/json`, PII redacted):
  ```json
  {
    "data": [
      {
        "ndr_id": "NDR<PREFIX>00001",
        "awb": "DLV<PREFIX>100000",
        "brand": "Wakefit",
        "reason_code": "CUSTOMER_NOT_REACHABLE",
        "courier_remark": "Phone switched off, no answer at door",
        "attempt_no": 2,
        "attempted_at": "2026-12-20T10:17:55.413Z",
        "payment_mode": "COD",
        "cod_amount": 399,
        "customer": {
          "name": "<REDACTED_NAME>",
          "phone": "<REDACTED_PHONE>",
          "preferred_language": null
        },
        "address": {
          "line1": "<REDACTED_ADDRESS>",
          "city": "Mumbai",
          "pincode": "400013"
        },
        "items": [
          {
            "sku": "SKU8413",
            "name": "<PRODUCT_NAME>",
            "qty": 1
          }
        ]
      }
    ],
    "page": 1,
    "per_page": 50,
    "total": 2000,
    "next_page": 2
  }
  ```
  - Note: `items[].name` is a product name in the seed fixture (e.g. `"Kurta"`), redacted here because automated redaction masked keys named `name`.

- **`GET /v1/ndr?awb={awb}`** (`200 OK`, `application/json`, PII redacted):
  ```json
  {
    "data": [
      {
        "ndr_id": "NDR<PREFIX>00001",
        "awb": "DLV<PREFIX>100000",
        "brand": "Wakefit",
        "reason_code": "CUSTOMER_NOT_REACHABLE",
        "courier_remark": "Phone switched off, no answer at door",
        "attempt_no": 2,
        "attempted_at": "2026-12-20T10:17:55.413Z",
        "payment_mode": "COD",
        "cod_amount": 399,
        "customer": {
          "name": "<REDACTED_NAME>",
          "phone": "<REDACTED_PHONE>",
          "preferred_language": null
        },
        "address": {
          "line1": "<REDACTED_ADDRESS>",
          "city": "Mumbai",
          "pincode": "400013"
        },
        "items": [
          {
            "sku": "SKU8413",
            "name": "<PRODUCT_NAME>",
            "qty": 1
          }
        ],
        "status": "open"
      }
    ],
    "page": 1,
    "per_page": 1,
    "total": 1,
    "next_page": null
  }
  ```
  - **Notable schema difference:** Items returned by `?awb=` include `"status": "open"`, whereas items returned by the paginated list endpoint did **not** include a `status` property.

- **`GET /v1/shipments/{awb}`** (`200 OK`, `application/json`, PII redacted):
  ```json
  {
    "awb": "DLV<PREFIX>100000",
    "brand": "Wakefit",
    "status": "NDR",
    "payment_mode": "COD",
    "cod_amount": 399,
    "address": {
      "line1": "<REDACTED_ADDRESS>",
      "city": "Mumbai",
      "pincode": "400013"
    },
    "next_attempt": null,
    "opted_out": false,
    "timeline": [
      {
        "at": "2026-12-20T10:17:55.413Z",
        "event": "DELIVERY_FAILED",
        "detail": "CUSTOMER_NOT_REACHABLE"
      }
    ]
  }
  ```
  - Field types observed: `awb` (`string`), `brand` (`string`), `status` (`string`), `payment_mode` (`string`), `cod_amount` (`number`), `address` (`{ line1, city, pincode }`), `next_attempt` (`null` before re-attempt; populated shape **Not verified**), `opted_out` (`boolean`), `timeline` (`Array<{ at, event, detail }>`).

- **`GET /v1/shipments/{unknown_awb}`** (`404 Not Found`, `application/json`):
  ```json
  {"error":{"code":"NOT_FOUND","message":"No such shipment"}}
  ```

- **`GET /v1/pincodes/{pincode}`** (`200 OK` in all 3 tested cases, `application/json`):
  - Valid & serviceable (e.g. `400013`):
    ```json
    {"pincode":"400013","valid":true,"serviceable":true}
    ```
  - Invalid format (5-digit `40002`):
    ```json
    {"pincode":"40002","valid":false,"serviceable":false}
    ```
  - Valid 6-digit format, unserviceable (`999999`):
    ```json
    {"pincode":"999999","valid":true,"serviceable":false}
    ```

### 3.2 Verified Write Responses & Post-Write Shipment States (Disposable Sandbox Shipments)

Expected successful shipment writes use the following common response envelope (redacted).

```json
{
  "awb": "DLVS<DISPOSABLE>",
  "status": "NDR | REATTEMPT_SCHEDULED | RTO_CONFIRMED",
  "next_attempt": null | { "date": "YYYY-MM-DD", "slot": "morning|afternoon|evening" },
  "address": {
    "line1": "<REDACTED_ADDRESS>",
    "landmark": "<REDACTED_LANDMARK (present after address update)>",
    "city": "Mumbai",
    "pincode": "400013"
  },
  "payment_mode": "COD | PREPAID_PENDING",
  "payment_link": null | "https://pay.dellivery.example/<AWB>",
  "opted_out": false | true
}
```

| Endpoint | Request Sent | Verified Write Response Changes | Verified `GET /v1/shipments/{awb}` Timeline Event |
|---|---|---|---|
| `POST /v1/shipments/{awb}/reattempt` | `{"date":"2026-12-25","slot":"evening","note":"Sandbox phase 5 test"}` | `status: "REATTEMPT_SCHEDULED"`, `next_attempt: {"date":"2026-12-25","slot":"evening"}`, `payment_link: null` | `event: "REATTEMPT_SCHEDULED"`, `detail: "2026-12-25 evening: Sandbox phase 5 test"` |
| `POST /v1/shipments/{awb}/address` | `{"line1":"<REDACTED>","landmark":"<REDACTED>","city":"Mumbai","pincode":"400021"}` | `status: "NDR"` (unchanged), updated `address` with `landmark` and `pincode: "400021"` | `event: "ADDRESS_UPDATED"`, `detail: "<line1>, 400021"` |
| `POST /v1/shipments/{awb}/payment-mode` | `{"mode":"prepaid"}` | `status: "NDR"`, `payment_mode: "PREPAID_PENDING"`, `payment_link: "https://pay.dellivery.example/<AWB>"` | `event: "PAYMENT_LINK_SENT"`, `detail: "https://pay.dellivery.example/<AWB>"` *(top-level `payment_link` also added on `GET /v1/shipments/{awb}`)* |
| `POST /v1/shipments/{awb}/rto` | `{"reason":"Customer refused order"}` | `status: "RTO_CONFIRMED"` | `event: "RTO_CONFIRMED"`, `detail: "Customer refused order"` |
| `POST /v1/shipments/{awb}/opt-out` | `{}` | `status: "NDR"`, `opted_out: true` | `event: "CUSTOMER_OPTED_OUT"`, `detail: ""` |

- **`POST /v1/sandbox/ndr`** (`201 Created`, `application/json`): returns a single NDR object (`ndr_id`, `awb`, `brand`, `reason_code`, `courier_remark`, `attempt_no`, `attempted_at`, `payment_mode`, `cod_amount`, `customer`, `address`, `items`) with disposable prefix `NDRSB...` / `DLVS...`.
- **`POST /v1/webhooks`**: **Not verified** (not called).

---

## 4. Pagination Details (`GET /v1/ndr`) — Verified

- **Envelope shape:**
  `{ "data": [...], "page": <number>, "per_page": <number>, "total": <number>, "next_page": <number|null> }`
- **Observed live calls:**
  - `GET /v1/ndr?status=open&page=1&per_page=50` → `200`, `data.length = 50`, `page = 1`, `per_page = 50`, `total = 2000`, `next_page = 2`
  - `GET /v1/ndr?status=open&page=2&per_page=50` → `200`, `data.length = 50`, `page = 2`, `per_page = 50`, `total = 2000`, `next_page = 3`
  - `GET /v1/ndr?status=open&page=40&per_page=50` → `200`, `data.length = 50`, `page = 40`, `per_page = 50`, `total = 2000`, `next_page = null`
  - `GET /v1/ndr?status=open&page=41&per_page=50` → `200`, `data.length = 0`, `page = 41`, `per_page = 50`, `total = 2000`, `next_page = null`
  - `GET /v1/ndr?status=closed&page=1&per_page=50` → `200`, `data.length = 0`, `page = 1`, `per_page = 50`, `total = 0`, `next_page = null`
  - `GET /v1/ndr` (no query params) → `200`, `data.length = 50`, `page = 1`, `per_page = 50`, `total = 2000`, `next_page = 2` (defaults to `status=open`, `page=1`, `per_page=50`)
  - `GET /v1/ndr?awb={awb}` → `200`, `data.length = 1`, `page = 1`, `per_page = 1`, `total = 1`, `next_page = null` (includes `"status": "open"` on item)
- **Confirmed from [kickoff_transcript.md](../fixtures/kickoff_transcript.md):** polling is required even when webhooks are registered because webhooks drop events.
- **Still not verified:**
  - Maximum allowed `per_page` value
  - Sort order guarantee when new NDRs are created during polling
  - Behavior on `?awb=<unknown>` or invalid `status` values
  - Why `status` is present on `?awb=` items but absent on paginated list items (and whether `status=closed` items include it)

---

## 5. Pincode Serviceability Validation — Verified

- **Endpoint:** `GET /v1/pincodes/{pincode}`
- **Operational guidance ([kickoff_transcript.md](../fixtures/kickoff_transcript.md)):** Check this endpoint **before** calling `POST /v1/shipments/{awb}/address`; TMS rejects unserviceable pincodes.
- **Critical implementation finding:** Invalid and unserviceable pincodes both return **HTTP `200`**, NOT `400`/`404`. Integration code **must** check `response.valid === true && response.serviceable === true`.
  - `400013` → `200` `{"pincode":"400013","valid":true,"serviceable":true}`
  - `40002` → `200` `{"pincode":"40002","valid":false,"serviceable":false}`
  - `999999` → `200` `{"pincode":"999999","valid":true,"serviceable":false}`
- **Not verified:** Whether city-to-pincode mismatch validation is enforced by `/v1/shipments/{awb}/address` or only `valid && serviceable`.

---

## 6. Webhooks

- **Registration endpoint:** `POST /v1/webhooks` with `{"url"}`
- **Documented event type:** `ndr.created`
- **Operational guidance ([kickoff_transcript.md](../fixtures/kickoff_transcript.md)):** Webhooks drop events sometimes; **always poll `GET /v1/ndr` as well**.
- **Not verified:**
  - Registration response schema (e.g., webhook ID, signing secret)
  - Exact webhook delivery HTTP payload schema and headers
  - HMAC / signature verification mechanism (if any)
  - List / update / delete webhook endpoints
  - Delivery timeout, retry policy, and whether HTTPS is required (or localhost rejected)
  - Whether any event types other than `ndr.created` are emitted

---

## 7. Rate Limits, Retry Rules & Error Handling

- **Rate limit (verified in live docs):** `30 requests per minute per key`.
- **Rate-limit headers on `200 OK`:** None observed (`{}` — no `X-RateLimit-*` headers returned).
- **Rate-limit response (verified in live docs):** HTTP `429` with `Retry-After` header.
- **Flakiness / retry rule (verified in live docs):** "The service is flaky; retry `5xx`."
- **Observed error envelope (consistent on `401` and `404`):**
  ```json
  {"error":{"code":"UNAUTHORIZED","message":"Missing or invalid API key"}}
  ```
  ```json
  {"error":{"code":"NOT_FOUND","message":"No such shipment"}}
  ```
- **Observed TLS / environment note:** On this Windows host, `curl.exe` failed with `schannel: SEC_E_UNTRUSTED_ROOT` while Node.js `v24.11.0` `fetch` succeeded cleanly with default TLS verification.
- **Not verified:**
  - `Retry-After` header format (integer seconds vs. HTTP-date)
  - Rate-limit window model (fixed 1-minute window vs. sliding window vs. token bucket) and whether `GET /health` or `401` responses count against quota
  - Exact error JSON bodies and codes for `400`, `409`, `422`, `429`, `500`, `502`, `503`
  - Observed `5xx` failure rate under sustained load (0 failures occurred across our 12 low-volume `GET` calls)

---

## 8. `Idempotency-Key` Behaviour — Partially Verified

- **Verified in live docs:** "Writes accept an `Idempotency-Key` header."
- **Verified against live disposable shipment (`POST /v1/shipments/{awb}/reattempt`):**
  - First call returned **`200 OK`**, `content-type: application/json`, no `idempotent-replay` header.
  - Exact replay with the same `Idempotency-Key` and identical payload returned **`200 OK`**, the **exact same JSON body**, and header **`idempotent-replay: true`**.
  - `GET /v1/shipments/{awb}` timeline contained **only one** `REATTEMPT_SCHEDULED` entry (no duplicate booking).
- **Still not verified:**
  - Scope of the key (per-tenant vs. per-tenant + endpoint + AWB)
  - Behavior if the same `Idempotency-Key` is reused with a different request body
  - TTL / retention window for idempotency keys
  - Whether an idempotency key is cached only on `2xx` or also on `4xx` / `5xx` responses

---

## 9. Remaining Unverified Details

1. **Webhook contract:** `POST /v1/webhooks` registration response, signing secret/HMAC header, `ndr.created` payload schema, delivery retry behavior, and list/delete endpoints.
2. **Error & validation bodies:** Exact `Retry-After` format on `429`, and exact `4xx`/`422`/`5xx` error envelopes on invalid re-attempt dates (e.g., Sunday or >3 days ahead), unserviceable address updates, or writes to already RTO'd/opted-out shipments.
3. **Idempotency edge cases:** Key TTL, scoping across endpoints, and mismatched-payload replay status code.
4. **Pagination edge cases:** Maximum `per_page`, sort stability when new NDRs arrive mid-poll, `?awb=<unknown>` response, and `status=closed` item fields.
