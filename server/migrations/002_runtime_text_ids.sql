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

DO $$
DECLARE item record;
BEGIN
  FOR item IN
    SELECT * FROM (VALUES
      ('agent_grants','agent_grants_case_id_fkey','case_id','cases','id',true),
      ('agent_grants','agent_grants_granted_by_fkey','granted_by','users','id',false),
      ('audit_events','audit_events_actor_id_fkey','actor_id','users','id',false),
      ('audit_events','audit_events_case_id_fkey','case_id','cases','id',false),
      ('case_members','case_members_case_id_fkey','case_id','cases','id',true),
      ('case_members','case_members_user_id_fkey','user_id','users','id',false),
      ('case_parties','case_parties_case_id_fkey','case_id','cases','id',true),
      ('case_parties','case_parties_party_id_fkey','party_id','parties','id',false),
      ('cases','cases_owner_id_fkey','owner_id','users','id',false),
      ('fact_sources','fact_sources_fact_id_fkey','fact_id','facts','id',true),
      ('fact_sources','fact_sources_source_id_fkey','source_id','sources','id',false),
      ('facts','facts_case_id_fkey','case_id','cases','id',true),
      ('idempotency_records','idempotency_records_user_id_fkey','user_id','users','id',false),
      ('issues','issues_case_id_fkey','case_id','cases','id',true),
      ('jobs','jobs_case_id_fkey','case_id','cases','id',false),
      ('objectives','objectives_case_id_fkey','case_id','cases','id',true),
      ('refresh_sessions','refresh_sessions_user_id_fkey','user_id','users','id',false),
      ('representations','representations_case_id_fkey','case_id','cases','id',true),
      ('representations','representations_confirmed_by_fkey','confirmed_by','users','id',false),
      ('representations','representations_party_id_fkey','party_id','parties','id',false),
      ('risks','risks_case_id_fkey','case_id','cases','id',true),
      ('sources','sources_case_id_fkey','case_id','cases','id',true),
      ('sources','sources_previous_version_id_fkey','previous_version_id','sources','id',false),
      ('sources','sources_submitter_id_fkey','submitter_id','users','id',false),
      ('sources','sources_superseded_by_fkey','superseded_by','sources','id',false),
      ('tasks','tasks_case_id_fkey','case_id','cases','id',false),
      ('tasks','tasks_issue_id_fkey','issue_id','issues','id',false),
      ('tasks','tasks_owner_id_fkey','owner_id','users','id',false),
      ('tasks','tasks_reviewer_id_fkey','reviewer_id','users','id',false),
      ('upload_parts','upload_parts_upload_id_fkey','upload_id','upload_sessions','id',true),
      ('upload_sessions','upload_sessions_case_id_fkey','case_id','cases','id',true),
      ('upload_sessions','upload_sessions_source_id_fkey','source_id','sources','id',false)
    ) AS x(table_name, constraint_name, column_name, ref_table, ref_column, cascade_delete)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      WHERE t.relname = item.table_name AND c.conname = item.constraint_name
    ) THEN
      EXECUTE format(
        'ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES %I(%I)%s',
        item.table_name, item.constraint_name, item.column_name, item.ref_table, item.ref_column,
        CASE WHEN item.cascade_delete THEN ' ON DELETE CASCADE' ELSE '' END
      );
    END IF;
  END LOOP;
END $$;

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
