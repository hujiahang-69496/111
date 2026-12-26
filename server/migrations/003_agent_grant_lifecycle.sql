ALTER TABLE agent_grants ADD COLUMN IF NOT EXISTS agent_id text NOT NULL DEFAULT 'mock-agent';
ALTER TABLE agent_grants ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE agent_grants ADD COLUMN IF NOT EXISTS tool_policies jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE agent_grants ADD COLUMN IF NOT EXISTS sensitivity_max text NOT NULL DEFAULT 'T2';
ALTER TABLE agent_grants ADD COLUMN IF NOT EXISTS max_tokens integer;
ALTER TABLE agent_grants ADD COLUMN IF NOT EXISTS max_seconds integer;
ALTER TABLE agent_grants ADD COLUMN IF NOT EXISTS run_id text;
ALTER TABLE agent_grants ADD COLUMN IF NOT EXISTS last_checked_at timestamptz;

CREATE INDEX IF NOT EXISTS agent_grants_case_status_idx ON agent_grants (tenant_id, case_id, status, expires_at);
CREATE INDEX IF NOT EXISTS agent_grants_run_idx ON agent_grants (tenant_id, run_id);

ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS previous_hash text;
ALTER TABLE audit_events ADD COLUMN IF NOT EXISTS chain_hash text;
CREATE INDEX IF NOT EXISTS audit_events_tenant_chain_idx ON audit_events (tenant_id, occurred_at, id);
