CREATE TABLE IF NOT EXISTS documents (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  case_id text NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('EVIDENCE_INDEX','LEGAL_MEMO','CLIENT_LETTER','COURT_SUBMISSION')),
  title text NOT NULL,
  status text NOT NULL CHECK (status IN ('DRAFT','FINAL','PUBLISHED','REVOKED')),
  snapshot_id text NOT NULL,
  content text NOT NULL,
  content_hash text NOT NULL,
  created_by text NOT NULL REFERENCES users(id),
  published_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS documents_case_idx ON documents (tenant_id, case_id, updated_at DESC);
