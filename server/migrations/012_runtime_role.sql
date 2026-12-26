-- 为生产运行时提供不具备 BYPASSRLS 的数据库角色。
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'caseaxis_runtime') THEN
    CREATE ROLE caseaxis_runtime LOGIN PASSWORD 'caseaxis-runtime-secret' NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;
DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO caseaxis_runtime', current_database()); END $$;
GRANT USAGE ON SCHEMA public TO caseaxis_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO caseaxis_runtime;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO caseaxis_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO caseaxis_runtime;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO caseaxis_runtime;
