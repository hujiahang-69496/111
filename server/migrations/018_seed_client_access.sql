INSERT INTO departments (id, tenant_id, name, active)
SELECT 'dept_civil', u.tenant_id, '民商事一部', true
FROM users u WHERE u.team = '民商事一部'
ON CONFLICT (id) DO NOTHING;
INSERT INTO departments (id, tenant_id, name, active)
SELECT 'dept_dispute', u.tenant_id, '争议解决部', true
FROM users u WHERE u.team = '争议解决部'
ON CONFLICT (id) DO NOTHING;
UPDATE users SET department_id = CASE WHEN team = '民商事一部' THEN 'dept_civil' WHEN team = '争议解决部' THEN 'dept_dispute' ELSE department_id END
WHERE department_id IS NULL;
INSERT INTO users (id, tenant_id, name, email, password_hash, role, team, client_case_ids, active)
SELECT 'u_client', c.tenant_id, '张明远（客户）', 'client@example.local', 'demo-password', 'CLIENT', '客户', jsonb_build_array(c.id), true
FROM cases c WHERE c.id = 'c1'
ON CONFLICT (id) DO NOTHING;
