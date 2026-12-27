ALTER TABLE brand_configurations ADD COLUMN languages TEXT NOT NULL DEFAULT 'en,hi,hinglish,ta';
CREATE INDEX ops_activity ON conversations(tenant_id,channel,updated_at);
