-- gen_random_uuid() 自 PostgreSQL 13 起为核心内置函数，无需 pgcrypto 扩展；
-- 运行期 ID 见 002_runtime_text_ids.sql，统一为带前缀的不透明字符串。

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL,
  email text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('LEAD_LAWYER','LAWYER','ASSISTANT','CASE_ADMIN','ORG_ADMIN')),
  team text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, email)
);

CREATE TABLE IF NOT EXISTS cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  serial text NOT NULL,
  title text NOT NULL,
  cause text NOT NULL,
  procedure_stage text NOT NULL,
  source text,
  external_ref text,
  lifecycle_state text NOT NULL CHECK (lifecycle_state IN ('INTAKE','ACTIVE','ON_HOLD','CLOSED','ARCHIVED')),
  owner_id uuid NOT NULL REFERENCES users(id),
  version integer NOT NULL DEFAULT 1,
  snapshot_id text NOT NULL,
  snapshot_version integer NOT NULL DEFAULT 1,
  closed_at timestamptz,
  outcomes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, serial)
);

CREATE TABLE IF NOT EXISTS case_members (
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  PRIMARY KEY (case_id, user_id)
);

CREATE TABLE IF NOT EXISTS parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  display_name text NOT NULL,
  party_type text NOT NULL CHECK (party_type IN ('PERSON','ORGANIZATION')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS case_parties (
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  party_id uuid NOT NULL REFERENCES parties(id),
  relation text NOT NULL CHECK (relation IN ('CLIENT','OPPONENT','OTHER')),
  PRIMARY KEY (case_id, party_id, relation)
);

CREATE TABLE IF NOT EXISTS representations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  party_id uuid NOT NULL REFERENCES parties(id),
  litigation_role text NOT NULL,
  authorization_scope text NOT NULL,
  effective_from timestamptz NOT NULL,
  effective_to timestamptz,
  confirmed_by uuid REFERENCES users(id),
  confirmed_at timestamptz,
  version integer NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS objectives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  goal text NOT NULL,
  goal_type text NOT NULL,
  constraint_type text,
  version integer NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  title text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  version integer NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  original_filename text NOT NULL,
  sha256 text,
  bytes bigint NOT NULL DEFAULT 0,
  source_type text NOT NULL,
  submitter_id uuid NOT NULL REFERENCES users(id),
  category text,
  formed_at timestamptz,
  carrier text,
  locator_summary text,
  quote text,
  parse_status text NOT NULL,
  review_status text NOT NULL,
  security_status text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  previous_version_id uuid REFERENCES sources(id),
  superseded_by uuid REFERENCES sources(id),
  correction_text text,
  correction_locator text,
  review_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS upload_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  source_id uuid NOT NULL REFERENCES sources(id),
  filename text NOT NULL,
  expected_bytes bigint NOT NULL,
  part_size integer NOT NULL,
  status text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS upload_parts (
  upload_id uuid NOT NULL REFERENCES upload_sessions(id) ON DELETE CASCADE,
  part_no integer NOT NULL,
  bytes bigint NOT NULL,
  sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (upload_id, part_no)
);

CREATE TABLE IF NOT EXISTS facts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  title text NOT NULL,
  event_time date,
  note text,
  review_status text NOT NULL,
  support_status text NOT NULL,
  version integer NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS fact_sources (
  fact_id uuid NOT NULL REFERENCES facts(id) ON DELETE CASCADE,
  source_id uuid NOT NULL REFERENCES sources(id),
  relation text NOT NULL CHECK (relation IN ('SUPPORT','CONTRARY')),
  PRIMARY KEY (fact_id, source_id, relation)
);

CREATE TABLE IF NOT EXISTS risks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  title text NOT NULL,
  level text NOT NULL CHECK (level IN ('HIGH','MEDIUM','LOW')),
  category text NOT NULL,
  detail text NOT NULL,
  advice text,
  acknowledged boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  title text NOT NULL,
  type text NOT NULL,
  owner_id uuid NOT NULL REFERENCES users(id),
  reviewer_id uuid REFERENCES users(id),
  due_at timestamptz,
  due_basis text,
  reason text NOT NULL,
  deliverable_standard text NOT NULL,
  priority text NOT NULL,
  status text NOT NULL,
  issue_id uuid REFERENCES issues(id),
  result text,
  version integer NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  case_id uuid REFERENCES cases(id),
  kind text NOT NULL,
  status text NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 3,
  lease_until timestamptz,
  last_error text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS outbox_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  topic text NOT NULL,
  aggregate_type text NOT NULL,
  aggregate_id uuid NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

CREATE TABLE IF NOT EXISTS agent_grants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  case_id uuid NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  granted_by uuid NOT NULL REFERENCES users(id),
  purpose text NOT NULL,
  allowed_source_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  allowed_tools jsonb NOT NULL DEFAULT '[]'::jsonb,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  actor_id uuid NOT NULL REFERENCES users(id),
  case_id uuid REFERENCES cases(id),
  resource_type text NOT NULL,
  resource_id uuid,
  resource_version integer,
  action text NOT NULL,
  reason text,
  request_id text NOT NULL,
  trace_id text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  before_hash text,
  after_hash text
);

CREATE TABLE IF NOT EXISTS idempotency_records (
  key text PRIMARY KEY,
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id),
  route text NOT NULL,
  request_hash text NOT NULL,
  status_code integer NOT NULL,
  response jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS refresh_sessions (
  token_hash text PRIMARY KEY,
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cases_tenant_updated ON cases (tenant_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_sources_case_status ON sources (tenant_id, case_id, review_status);
CREATE INDEX IF NOT EXISTS idx_facts_case_review ON facts (tenant_id, case_id, review_status);
CREATE INDEX IF NOT EXISTS idx_tasks_case_status ON tasks (tenant_id, case_id, status);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs (tenant_id, status, updated_at);
CREATE INDEX IF NOT EXISTS idx_audit_case_time ON audit_events (tenant_id, case_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_outbox_unpublished ON outbox_events (created_at) WHERE published_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_refresh_user_expiry ON refresh_sessions (tenant_id, user_id, expires_at);

REVOKE UPDATE, DELETE ON audit_events FROM PUBLIC;

CREATE OR REPLACE FUNCTION reject_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_events_append_only ON audit_events;
CREATE TRIGGER audit_events_append_only
  BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
