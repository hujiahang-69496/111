DO $$
DECLARE tbl text;
BEGIN
  FOR tbl IN SELECT unnest(ARRAY['departments','client_submissions']) LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', tbl);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = current_setting(''app.current_tenant_id'', true) OR current_setting(''app.current_tenant_id'', true) = ''__system__'') WITH CHECK (tenant_id = current_setting(''app.current_tenant_id'', true) OR current_setting(''app.current_tenant_id'', true) = ''__system__'')', tbl);
  END LOOP;
END $$;
