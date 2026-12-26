-- confirmation_tokens 在 010 迁移中创建，单独迁移确保既有数据库和新数据库都启用租户隔离。
ALTER TABLE confirmation_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE confirmation_tokens FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON confirmation_tokens;
CREATE POLICY tenant_isolation ON confirmation_tokens
  USING (tenant_id = current_setting('app.current_tenant_id', true) OR current_setting('app.current_tenant_id', true) = '__system__')
  WITH CHECK (tenant_id = current_setting('app.current_tenant_id', true) OR current_setting('app.current_tenant_id', true) = '__system__');
