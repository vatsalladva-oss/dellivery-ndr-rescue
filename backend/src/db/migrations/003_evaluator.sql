CREATE TABLE evaluator_credentials (
  tenant_id TEXT PRIMARY KEY,
  nonce BLOB NOT NULL CHECK(length(nonce)=12),
  ciphertext BLOB NOT NULL,
  tag BLOB NOT NULL CHECK(length(tag)=16)
);
CREATE TABLE chat_sessions (
  conversation_id TEXT PRIMARY KEY REFERENCES conversations(id) ON DELETE CASCADE
);
CREATE INDEX eval_event_lookup ON conversations(tenant_id,ndr_shipment_id)
  WHERE channel='eval' AND is_eval=1;
