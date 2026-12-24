-- 002_conversation_state.sql
-- Adds fine-grained conversation workflow_state without altering or losing existing rows.

ALTER TABLE conversations
  ADD COLUMN workflow_state TEXT NOT NULL DEFAULT 'initiated'
    CHECK (workflow_state IN (
      'initiated',
      'awaiting_customer',
      'collecting_details',
      'awaiting_confirmation',
      'executing_action',
      'human_takeover',
      'resolved',
      'escalated',
      'opted_out',
      'closed'
    ));

CREATE INDEX IF NOT EXISTS idx_conversations_tenant_workflow_state
  ON conversations (tenant_id, workflow_state);
