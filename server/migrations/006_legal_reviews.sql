CREATE TABLE IF NOT EXISTS legal_reviews (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  case_id text NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  reviewer_id text NOT NULL REFERENCES users(id),
  snapshot_id text NOT NULL,
  status text NOT NULL CHECK (status IN ('DRAFT','APPROVED','REJECTED')),
  rule_package_id text NOT NULL,
  source_policy text NOT NULL,
  reasoning text NOT NULL,
  note text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS legal_reviews_case_idx ON legal_reviews (tenant_id, case_id, snapshot_id);
