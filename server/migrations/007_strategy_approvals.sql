CREATE TABLE IF NOT EXISTS strategy_approvals (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  case_id text NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  plan_key text NOT NULL,
  snapshot_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  requested_by text NOT NULL REFERENCES users(id),
  approved_by text REFERENCES users(id),
  note text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, plan_key, snapshot_id)
);
CREATE INDEX IF NOT EXISTS strategy_approvals_case_idx ON strategy_approvals (tenant_id, case_id, snapshot_id);
