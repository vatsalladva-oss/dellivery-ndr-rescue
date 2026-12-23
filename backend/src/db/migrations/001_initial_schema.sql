-- 001_initial_schema.sql
-- Initial relational schema for Dellivery NDR Rescue Agent.
-- All timestamps are stored as UTC ISO-8601 TEXT strings (e.g., 2026-12-23T18:00:00.000Z).

-- 1. Brand configurations
CREATE TABLE IF NOT EXISTS brand_configurations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  brand_name TEXT NOT NULL,
  allow_reattempt INTEGER NOT NULL DEFAULT 1 CHECK (allow_reattempt IN (0, 1)),
  allow_address_update INTEGER NOT NULL DEFAULT 1 CHECK (allow_address_update IN (0, 1)),
  allow_cod_to_prepaid INTEGER NOT NULL DEFAULT 1 CHECK (allow_cod_to_prepaid IN (0, 1)),
  max_reminders INTEGER NOT NULL DEFAULT 1 CHECK (max_reminders >= 0),
  sla_minutes INTEGER NOT NULL DEFAULT 30 CHECK (sla_minutes > 0),
  cost_alert_threshold_inr REAL NOT NULL DEFAULT 10.0 CHECK (cost_alert_threshold_inr >= 0),
  custom_greeting TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, brand_name)
);

CREATE INDEX IF NOT EXISTS idx_brand_configurations_tenant
  ON brand_configurations (tenant_id);

-- 2. NDR shipments / events
-- Note: A single AWB can have multiple NDR events across attempts, so AWB is NOT unique here.
-- Note: tms_status is nullable because paginated GET /v1/ndr responses may omit status.
CREATE TABLE IF NOT EXISTS ndr_shipments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  ndr_id TEXT NOT NULL,
  awb TEXT NOT NULL,
  brand TEXT NOT NULL,
  reason_code TEXT NOT NULL,
  courier_remark TEXT,
  attempt_no INTEGER NOT NULL DEFAULT 1 CHECK (attempt_no >= 1),
  attempted_at TEXT NOT NULL,
  payment_mode TEXT NOT NULL,
  cod_amount REAL NOT NULL DEFAULT 0 CHECK (cod_amount >= 0),
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  preferred_language TEXT,
  address_line1 TEXT NOT NULL,
  landmark TEXT,
  city TEXT NOT NULL,
  pincode TEXT NOT NULL,
  items_json TEXT NOT NULL,
  tms_status TEXT,
  local_status TEXT NOT NULL DEFAULT 'open'
    CHECK (local_status IN ('open', 'in_progress', 'rescued', 'rto', 'opted_out', 'escalated', 'closed')),
  source TEXT NOT NULL DEFAULT 'poll'
    CHECK (source IN ('poll', 'webhook', 'eval', 'manual')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, ndr_id)
);

CREATE INDEX IF NOT EXISTS idx_ndr_shipments_tenant_awb
  ON ndr_shipments (tenant_id, awb);
CREATE INDEX IF NOT EXISTS idx_ndr_shipments_tenant_status
  ON ndr_shipments (tenant_id, local_status);
CREATE INDEX IF NOT EXISTS idx_ndr_shipments_tenant_brand
  ON ndr_shipments (tenant_id, brand);
CREATE INDEX IF NOT EXISTS idx_ndr_shipments_attempted_at
  ON ndr_shipments (attempted_at);

-- 3. Conversations
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  ndr_shipment_id INTEGER NOT NULL,
  awb TEXT NOT NULL,
  channel TEXT NOT NULL DEFAULT 'whatsapp'
    CHECK (channel IN ('whatsapp', 'eval', 'ops')),
  detected_language TEXT,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'awaiting_confirmation', 'human_takeover', 'resolved', 'opted_out', 'escalated', 'closed')),
  outcome TEXT
    CHECK (outcome IS NULL OR outcome IN ('reattempt', 'address_update', 'prepaid', 'rto', 'opt_out', 'close_politely', 'no_reply', 'escalated')),
  state_json TEXT,
  assigned_agent TEXT,
  is_eval INTEGER NOT NULL DEFAULT 0 CHECK (is_eval IN (0, 1)),
  started_at TEXT NOT NULL,
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (ndr_shipment_id) REFERENCES ndr_shipments (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_conversations_tenant_awb
  ON conversations (tenant_id, awb);
CREATE INDEX IF NOT EXISTS idx_conversations_tenant_status
  ON conversations (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_conversations_ndr_shipment
  ON conversations (ndr_shipment_id);

-- 4. Messages
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  conversation_id TEXT NOT NULL,
  sender_role TEXT NOT NULL
    CHECK (sender_role IN ('customer', 'agent', 'human_ops', 'system')),
  text TEXT NOT NULL,
  language TEXT,
  external_message_id TEXT,
  metadata_json TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_messages_conversation_created
  ON messages (conversation_id, created_at);

-- 5. Shipment timeline events
CREATE TABLE IF NOT EXISTS shipment_timeline_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  ndr_shipment_id INTEGER NOT NULL,
  awb TEXT NOT NULL,
  event_type TEXT NOT NULL,
  detail TEXT,
  source TEXT NOT NULL DEFAULT 'tms'
    CHECK (source IN ('tms', 'agent', 'ops', 'system')),
  occurred_at TEXT NOT NULL,
  metadata_json TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (ndr_shipment_id) REFERENCES ndr_shipments (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_timeline_tenant_awb_occurred
  ON shipment_timeline_events (tenant_id, awb, occurred_at);
CREATE INDEX IF NOT EXISTS idx_timeline_ndr_shipment
  ON shipment_timeline_events (ndr_shipment_id);

-- 6. Idempotency keys (scoped per tenant)
CREATE TABLE IF NOT EXISTS idempotency_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  endpoint TEXT NOT NULL,
  awb TEXT,
  request_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'succeeded', 'failed')),
  response_status INTEGER,
  response_body_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_tenant_awb
  ON idempotency_keys (tenant_id, awb);
CREATE INDEX IF NOT EXISTS idx_idempotency_keys_status
  ON idempotency_keys (status);

-- 7. TMS write-back audit records
CREATE TABLE IF NOT EXISTS tms_writeback_audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  ndr_shipment_id INTEGER NOT NULL,
  conversation_id TEXT,
  awb TEXT NOT NULL,
  action_type TEXT NOT NULL
    CHECK (action_type IN ('reattempt', 'address_update', 'payment_mode', 'rto', 'opt_out')),
  endpoint TEXT NOT NULL,
  http_method TEXT NOT NULL DEFAULT 'POST',
  idempotency_key_id INTEGER,
  request_payload_json TEXT NOT NULL,
  response_status INTEGER,
  response_body_json TEXT,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'succeeded', 'failed', 'dead_letter')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  last_error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (ndr_shipment_id) REFERENCES ndr_shipments (id) ON DELETE CASCADE,
  FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE SET NULL,
  FOREIGN KEY (idempotency_key_id) REFERENCES idempotency_keys (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_writeback_audit_tenant_awb
  ON tms_writeback_audit (tenant_id, awb);
CREATE INDEX IF NOT EXISTS idx_writeback_audit_status
  ON tms_writeback_audit (status);
CREATE INDEX IF NOT EXISTS idx_writeback_audit_conversation
  ON tms_writeback_audit (conversation_id);
CREATE INDEX IF NOT EXISTS idx_writeback_audit_ndr_shipment
  ON tms_writeback_audit (ndr_shipment_id);

-- 8. Customer opt-outs
CREATE TABLE IF NOT EXISTS customer_opt_outs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  awb TEXT,
  ndr_shipment_id INTEGER,
  conversation_id TEXT,
  reason TEXT,
  tms_synced INTEGER NOT NULL DEFAULT 0 CHECK (tms_synced IN (0, 1)),
  opted_out_at TEXT NOT NULL,
  UNIQUE (tenant_id, customer_phone),
  FOREIGN KEY (ndr_shipment_id) REFERENCES ndr_shipments (id) ON DELETE SET NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_customer_opt_outs_tenant_awb
  ON customer_opt_outs (tenant_id, awb);

-- 9. Reminders (unique per conversation + reminder_no)
CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  reminder_no INTEGER NOT NULL DEFAULT 1 CHECK (reminder_no >= 1),
  status TEXT NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled', 'sent', 'cancelled', 'escalated')),
  scheduled_for TEXT NOT NULL,
  sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (conversation_id, reminder_no),
  FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_reminders_tenant_status_due
  ON reminders (tenant_id, status, scheduled_for);

-- 10. LLM usage and cost records
-- Schema enforces pii_redacted = 1 to record compliance with legal PII rules.
CREATE TABLE IF NOT EXISTS llm_usage_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tenant_id TEXT NOT NULL,
  conversation_id TEXT,
  ndr_shipment_id INTEGER,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  purpose TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  cost_usd REAL NOT NULL DEFAULT 0 CHECK (cost_usd >= 0),
  cost_inr REAL NOT NULL DEFAULT 0 CHECK (cost_inr >= 0),
  latency_ms INTEGER CHECK (latency_ms IS NULL OR latency_ms >= 0),
  pii_redacted INTEGER NOT NULL DEFAULT 1 CHECK (pii_redacted = 1),
  created_at TEXT NOT NULL,
  FOREIGN KEY (conversation_id) REFERENCES conversations (id) ON DELETE SET NULL,
  FOREIGN KEY (ndr_shipment_id) REFERENCES ndr_shipments (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_llm_usage_tenant_created
  ON llm_usage_logs (tenant_id, created_at);
CREATE INDEX IF NOT EXISTS idx_llm_usage_conversation
  ON llm_usage_logs (conversation_id);
CREATE INDEX IF NOT EXISTS idx_llm_usage_ndr_shipment
  ON llm_usage_logs (ndr_shipment_id);
