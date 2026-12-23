# Discovery Summary — Dellivery NDR Rescue Pilot

**Sources:** [client_brief.md](file:///c:/Users/vatsa/Desktop/project/dellivery-ndr-rescue/fixtures/client_brief.md) and [kickoff_transcript.md](file:///c:/Users/vatsa/Desktop/project/dellivery-ndr-rescue/fixtures/kickoff_transcript.md)

## 1. Problem & Current Process

About **18%** of Dellivery's cash-on-delivery (COD) shipments fail on the first delivery attempt (creating a Non-Delivery Report, or NDR). Today, a **40-person NDR desk in Gurugram** calls customers manually from a spreadsheet. They reach roughly **35%** of customers, often **after** the courier has already marked the shipment for Return to Origin (RTO). Each RTO costs the brand **₹150–₹200** in two-way freight, driving brand churn.

## 2. Users & Stakeholders

| Stakeholder / User | Role | Primary Need |
|---|---|---|
| **Ritu Malhotra** | Head of Last-Mile Operations | Lower RTO rates, rescue metrics, visibility into cost per rescued shipment (must justify if > ₹10). |
| **Fatima** | NDR Desk Lead | Single console showing all conversations, human takeover, polite handling of abusive/non-responsive cases, no PII sent to third-party AI. |
| **NDR Desk Agents (40)** | Ops team (Gurugram) | Replace spreadsheet calling; handle escalations, no-reply handoffs, and live chat takeovers. |
| **Karan** | TMS Engineer | Safe polling + rate-limit compliance (`30 req/min/key`), `Idempotency-Key` on writes, pincode checks before address updates, STOP opt-out enforcement. |
| **COD Customers** | End recipients | Fast, low-friction chat resolution in their own language (`en`, `hi`, `hinglish` Roman script, `ta`). |
| **D2C Brands (10 in pilot)** | Dellivery clients | Reduced RTO freight loss with zero unauthorized refunds, discounts, or free-delivery promises. |

## 3. Success Metrics (4-Week Pilot Targets)

- **RTO rate (pilot brands):** `31%` → **below `24%`**
- **Re-attempt success rate:** **above `70%`**
- **Median time to resolve NDR:** **under `2 hours`**
- **First outreach SLA:** reach every NDR customer within **30 minutes** of failed attempt
- **Unit economics:** track and report **cost per rescued shipment** (ops sensitivity threshold: **₹10**)

## 4. Pilot Scope

- **Ingestion:** Poll the paginated TMS NDR feed (`50/page`, supplemental webhook optional because webhooks drop events); deduplicate multiple events safely.
- **Multilingual AI Chat Agent:** WhatsApp-style resolution in **English, Hindi (Devanagari), Hinglish (Roman script), and Tamil** for:
  - Rescheduling delivery (`today` to `+3 days` IST, no Sundays; `morning`, `afternoon`, `evening`)
  - Updating address (house number/`line1`, landmark, pincode; validate via TMS pincode endpoint first)
  - Switching `COD` → `prepaid` (TMS sends payment link)
  - Confirming RTO when customer refuses or insists they never ordered
- **Safety & Legal Guardrails:**
  - Never promise refunds, discounts, or free delivery
  - `STOP` / opt-out: call TMS opt-out, confirm once, never message again
  - Abusive customer: end politely, offer ops contact, no TMS write-back
  - No reply: **one reminder**, then escalate to ops desk
  - Off-topic messages: redirect back to delivery
  - **No customer phone numbers or street addresses in third-party AI logs**
- **Reliable TMS Write-Back:** Global rate limiter (`30 req/min/key`), retry `5xx` with backoff, `Idempotency-Key` on all write calls, persistent write-back audit log.
- **Ops Console & Analytics:** View every conversation, take over any chat (pausing automation), track rescues and cost per rescued shipment.

## 5. Non-Scope (Out of Pilot Scope)

- Replacing the legacy TMS or changing its `30 req/min` rate limit.
- Issuing refunds, discounts, coupons, or free-delivery concessions.
- Outbound voice calling or bulk reminder/spam campaigns beyond one reminder.
- Multi-region deployment, Docker/PostgreSQL infrastructure, or live WhatsApp Business BSP integration (pilot uses WhatsApp-style web chat channel + evaluator API).

## 6. Key Risks & Mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| **TMS instability & rate limits** (`5xx`, slowness, `30 req/min`) | Failed syncs or dropped updates | Global token-bucket limiter, exponential backoff, `Retry-After` handling, dead-letter audit queue. |
| **Duplicate re-attempt booking** | Courier penalties | Mandatory `Idempotency-Key` persisted in SQLite (`UNIQUE(tenant_id, idempotency_key)`) and reused on retries. |
| **Silent event loss on webhooks** | Missed NDR SLAs | Primary paginated polling (`GET /v1/ndr`) regardless of webhook registration. |
| **Invalid/unserviceable pincodes return HTTP `200`** | Rejected address writes | Validate both `valid === true && serviceable === true` from `GET /v1/pincodes/{pincode}` before writing. |
| **Hinglish missing from `preferred_language`** | Poor customer experience | Detect language dynamically from customer turns instead of trusting `preferred_language` alone. |
| **PII leakage to third-party AI/logs** | Legal/compliance violation | Redact phone numbers and street addresses before LLM calls; enforce log key redaction and `pii_redacted = 1` usage records. |
| **AI cost exceeding ₹10/rescued shipment** | Finance pushback | Deterministic fast-paths (`STOP`, confirmations, validations), concise prompts, and per-call INR cost tracking in `llm_usage_logs`. |
| **Timezone / Sunday scheduling bugs** | Invalid TMS re-attempt dates | Compute date offsets (`today` to `+3 days`, excluding Sunday) strictly in **IST (`Asia/Kolkata`)**. |
