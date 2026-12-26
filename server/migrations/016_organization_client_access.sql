ALTER TABLE users ADD COLUMN IF NOT EXISTS department_id text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS client_case_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
DO $$
DECLARE constraint_name text;
BEGIN
  SELECT conname INTO constraint_name FROM pg_constraint
    WHERE conrelid = 'users'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%role%';
  IF constraint_name IS NOT NULL THEN EXECUTE format('ALTER TABLE users DROP CONSTRAINT %I', constraint_name); END IF;
END $$;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('LEAD_LAWYER','LAWYER','ASSISTANT','CASE_ADMIN','ORG_ADMIN','CLIENT'));

CREATE TABLE IF NOT EXISTS departments (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, name)
);

CREATE TABLE IF NOT EXISTS client_submissions (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  case_id text NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  submitted_by text NOT NULL REFERENCES users(id),
  title text NOT NULL,
  description text NOT NULL,
  status text NOT NULL CHECK (status IN ('RECEIVED','IN_REVIEW','ACCEPTED','REJECTED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS client_submissions_scope_idx ON client_submissions (tenant_id, case_id, created_at DESC);
