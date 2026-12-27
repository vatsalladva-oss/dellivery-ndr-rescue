CREATE TABLE polling_progress (
  tenant_id TEXT PRIMARY KEY, snapshot TEXT NOT NULL
);
CREATE TABLE first_outreach (
  tenant_id TEXT NOT NULL,
  ndr_shipment_id INTEGER NOT NULL REFERENCES ndr_shipments(id),
  conversation_id TEXT NOT NULL UNIQUE REFERENCES conversations(id),
  message_id INTEGER NOT NULL UNIQUE REFERENCES messages(id),
  adapter TEXT NOT NULL CHECK(adapter='simulated_whatsapp'),
  status TEXT NOT NULL CHECK(status IN ('queued','simulated_sent','cancelled','failed')),
  created_at TEXT NOT NULL, queued_at TEXT NOT NULL, due_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt TEXT NOT NULL,
  simulated_sent_at TEXT, sent_at TEXT, confirmed_receipt_at TEXT,
  PRIMARY KEY(tenant_id,ndr_shipment_id)
);
CREATE INDEX outreach_ready ON first_outreach(tenant_id,status,next_attempt);
CREATE TRIGGER cancel_stale_outreach AFTER UPDATE OF workflow_state ON conversations
WHEN NEW.workflow_state <> 'awaiting_customer'
BEGIN
  UPDATE first_outreach SET status='cancelled' WHERE conversation_id=NEW.id AND status='queued';
END;
