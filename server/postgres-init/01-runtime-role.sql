DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'caseaxis_runtime') THEN
    CREATE ROLE caseaxis_runtime LOGIN PASSWORD 'caseaxis-runtime-secret' NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;
