CREATE TABLE IF NOT EXISTS confirmation_tokens (
  token text PRIMARY KEY,
  tenant_id text NOT NULL,
  case_id text NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES users(id),
  action text NOT NULL,
  resource_id text NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS confirmation_tokens_scope_idx ON confirmation_tokens (tenant_id, case_id, action, resource_id);
