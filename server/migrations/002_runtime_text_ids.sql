-- 运行时 ID 采用带前缀的不透明字符串（如 case_<uuid>、tenant_demo），
-- 与 OpenAPI 的 string ID 契约保持一致；将 001 的 uuid 列统一调整为 text。
-- 注意：该迁移会短时移除并重建外键约束，应在维护窗口执行。

DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT conrelid::regclass AS tbl, conname FROM pg_constraint WHERE contype = 'f' LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
  END LOOP;
END $$;

DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT table_name, column_name, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public' AND data_type = 'uuid'
  LOOP
    IF r.column_default IS NOT NULL THEN
      EXECUTE format('ALTER TABLE %I ALTER COLUMN %I DROP DEFAULT', r.table_name, r.column_name);
    END IF;
    EXECUTE format('ALTER TABLE %I ALTER COLUMN %I TYPE text USING %I::text', r.table_name, r.column_name, r.column_name);
  END LOOP;
END $$;

ALTER TABLE agent_grants ADD CONSTRAINT agent_grants_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE;
ALTER TABLE agent_grants ADD CONSTRAINT agent_grants_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES users(id);
ALTER TABLE audit_events ADD CONSTRAINT audit_events_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES users(id);
ALTER TABLE audit_events ADD CONSTRAINT audit_events_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id);
ALTER TABLE case_members ADD CONSTRAINT case_members_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE;
ALTER TABLE case_members ADD CONSTRAINT case_members_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE case_parties ADD CONSTRAINT case_parties_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE;
ALTER TABLE case_parties ADD CONSTRAINT case_parties_party_id_fkey FOREIGN KEY (party_id) REFERENCES parties(id);
ALTER TABLE cases ADD CONSTRAINT cases_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id);
ALTER TABLE fact_sources ADD CONSTRAINT fact_sources_fact_id_fkey FOREIGN KEY (fact_id) REFERENCES facts(id) ON DELETE CASCADE;
ALTER TABLE fact_sources ADD CONSTRAINT fact_sources_source_id_fkey FOREIGN KEY (source_id) REFERENCES sources(id);
ALTER TABLE facts ADD CONSTRAINT facts_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE;
ALTER TABLE idempotency_records ADD CONSTRAINT idempotency_records_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE issues ADD CONSTRAINT issues_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE;
ALTER TABLE jobs ADD CONSTRAINT jobs_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id);
ALTER TABLE objectives ADD CONSTRAINT objectives_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE;
ALTER TABLE refresh_sessions ADD CONSTRAINT refresh_sessions_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id);
ALTER TABLE representations ADD CONSTRAINT representations_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE;
ALTER TABLE representations ADD CONSTRAINT representations_confirmed_by_fkey FOREIGN KEY (confirmed_by) REFERENCES users(id);
ALTER TABLE representations ADD CONSTRAINT representations_party_id_fkey FOREIGN KEY (party_id) REFERENCES parties(id);
ALTER TABLE risks ADD CONSTRAINT risks_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE;
ALTER TABLE sources ADD CONSTRAINT sources_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE;
ALTER TABLE sources ADD CONSTRAINT sources_previous_version_id_fkey FOREIGN KEY (previous_version_id) REFERENCES sources(id);
ALTER TABLE sources ADD CONSTRAINT sources_submitter_id_fkey FOREIGN KEY (submitter_id) REFERENCES users(id);
ALTER TABLE sources ADD CONSTRAINT sources_superseded_by_fkey FOREIGN KEY (superseded_by) REFERENCES sources(id);
ALTER TABLE tasks ADD CONSTRAINT tasks_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE;
ALTER TABLE tasks ADD CONSTRAINT tasks_issue_id_fkey FOREIGN KEY (issue_id) REFERENCES issues(id);
ALTER TABLE tasks ADD CONSTRAINT tasks_owner_id_fkey FOREIGN KEY (owner_id) REFERENCES users(id);
ALTER TABLE tasks ADD CONSTRAINT tasks_reviewer_id_fkey FOREIGN KEY (reviewer_id) REFERENCES users(id);
ALTER TABLE upload_parts ADD CONSTRAINT upload_parts_upload_id_fkey FOREIGN KEY (upload_id) REFERENCES upload_sessions(id) ON DELETE CASCADE;
ALTER TABLE upload_sessions ADD CONSTRAINT upload_sessions_case_id_fkey FOREIGN KEY (case_id) REFERENCES cases(id) ON DELETE CASCADE;
ALTER TABLE upload_sessions ADD CONSTRAINT upload_sessions_source_id_fkey FOREIGN KEY (source_id) REFERENCES sources(id);

-- 运行期还需要一张任务队列游标表与登录失败计数表
CREATE TABLE IF NOT EXISTS login_attempts (
  attempt_key text PRIMARY KEY,
  count integer NOT NULL DEFAULT 0,
  window_started_at bigint NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS notifications_read (
  tenant_id text NOT NULL,
  user_id text NOT NULL,
  notification_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, user_id, notification_id)
);

-- 运行时视图字段与关系表双写，保证接口读回无损且关系表可供查询
ALTER TABLE cases ADD COLUMN IF NOT EXISTS member_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS issue_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS client_party_id text;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS opponent_party_id text;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS role text;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS goal text;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS goal_type text;
ALTER TABLE cases ADD COLUMN IF NOT EXISTS authorization_scope text;

ALTER TABLE facts ADD COLUMN IF NOT EXISTS source_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE facts ADD COLUMN IF NOT EXISTS contrary_source_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE facts ADD COLUMN IF NOT EXISTS event_time date;
ALTER TABLE facts ADD COLUMN IF NOT EXISTS note text;

ALTER TABLE risks ADD COLUMN IF NOT EXISTS source_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS source_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS history jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS due_basis text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS issue_id text;
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS result text;
ALTER TABLE objectives ADD COLUMN IF NOT EXISTS issue_ids jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE upload_sessions ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'OPEN';

CREATE TABLE IF NOT EXISTS findings (
  id text PRIMARY KEY,
  tenant_id text NOT NULL,
  case_id text NOT NULL REFERENCES cases(id) ON DELETE CASCADE,
  run_id text NOT NULL,
  category text NOT NULL,
  title text NOT NULL,
  reasoning_summary text NOT NULL,
  source_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  fact_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  review_status text NOT NULL DEFAULT 'UNREVIEWED',
  snapshot_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
