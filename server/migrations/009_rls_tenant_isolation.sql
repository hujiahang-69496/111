-- 运行时通过 app.current_tenant_id 传入认证主体租户。迁移、后台投递器和初始化使用
-- 明确的 __system__ 上下文，不以未设置变量作为放行条件。
DO $$
DECLARE tbl text;
BEGIN
  FOR tbl IN SELECT unnest(ARRAY[
    'users','cases','case_members','case_parties','parties','representations','objectives','issues',
    'sources','upload_sessions','facts','risks','tasks','jobs','findings','agent_grants',
    'legal_reviews','strategy_approvals','documents','confirmation_tokens','idempotency_records','refresh_sessions','notifications_read'
  ]) LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_setting(''app.current_tenant_id'', true) OR current_setting(''app.current_tenant_id'', true) = ''__system__'') WITH CHECK (tenant_id = current_setting(''app.current_tenant_id'', true) OR current_setting(''app.current_tenant_id'', true) = ''__system__'')',
      tbl
    );
  END LOOP;

  ALTER TABLE fact_sources ENABLE ROW LEVEL SECURITY;
  ALTER TABLE fact_sources FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS tenant_isolation ON fact_sources;
  CREATE POLICY tenant_isolation ON fact_sources
    USING (EXISTS (SELECT 1 FROM facts f WHERE f.id = fact_id AND (f.tenant_id = current_setting('app.current_tenant_id', true) OR current_setting('app.current_tenant_id', true) = '__system__')))
    WITH CHECK (EXISTS (SELECT 1 FROM facts f WHERE f.id = fact_id AND (f.tenant_id = current_setting('app.current_tenant_id', true) OR current_setting('app.current_tenant_id', true) = '__system__')));

  ALTER TABLE upload_parts ENABLE ROW LEVEL SECURITY;
  ALTER TABLE upload_parts FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS tenant_isolation ON upload_parts;
  CREATE POLICY tenant_isolation ON upload_parts
    USING (EXISTS (SELECT 1 FROM upload_sessions u WHERE u.id = upload_id AND (u.tenant_id = current_setting('app.current_tenant_id', true) OR current_setting('app.current_tenant_id', true) = '__system__')))
    WITH CHECK (EXISTS (SELECT 1 FROM upload_sessions u WHERE u.id = upload_id AND (u.tenant_id = current_setting('app.current_tenant_id', true) OR current_setting('app.current_tenant_id', true) = '__system__')));

  ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
  ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
  DROP POLICY IF EXISTS audit_tenant_insert ON audit_events;
  CREATE POLICY audit_tenant_insert ON audit_events
    FOR INSERT WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true) OR current_setting('app.current_tenant_id', true) = '__system__');
  DROP POLICY IF EXISTS audit_tenant_read ON audit_events;
  CREATE POLICY audit_tenant_read ON audit_events
    FOR SELECT USING (tenant_id = current_setting('app.current_tenant_id', true) OR current_setting('app.current_tenant_id', true) = '__system__');
  REVOKE UPDATE, DELETE ON audit_events FROM PUBLIC;
END $$;
