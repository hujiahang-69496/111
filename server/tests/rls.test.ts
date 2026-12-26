import test from 'node:test'
import assert from 'node:assert/strict'
import { Client } from 'pg'

const url = process.env.CASEAXIS_RLS_DATABASE_URL ?? 'postgres://caseaxis_runtime:caseaxis-runtime-secret@127.0.0.1:54329/caseaxis_test'

test('PostgreSQL runtime role enforces tenant RLS at the database layer', async t => {
  const client = new Client({ connectionString: url })
  try { await client.connect() } catch { return t.skip('RLS runtime role数据库不可用') }
  t.after(() => client.end())
  const role = await client.query('SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user')
  assert.equal(role.rows[0].rolsuper, false)
  assert.equal(role.rows[0].rolbypassrls, false)
  await client.query("SELECT set_config('app.current_tenant_id', 'tenant_other', false)")
  assert.equal(Number((await client.query('SELECT count(*)::int AS n FROM cases')).rows[0].n), 0)
  await client.query("SELECT set_config('app.current_tenant_id', 'tenant_demo', false)")
  assert.ok(Number((await client.query('SELECT count(*)::int AS n FROM departments')).rows[0].n) >= 0)
  assert.ok(Number((await client.query('SELECT count(*)::int AS n FROM cases')).rows[0].n) > 0)
})

test('confirmation tokens are isolated by tenant RLS', async t => {
  const client = new Client({ connectionString: url })
  try { await client.connect() } catch { return t.skip('RLS runtime role数据库不可用') }
  t.after(() => client.end())
  await client.query("SELECT set_config('app.current_tenant_id', 'tenant_demo', false)")
  await client.query("INSERT INTO confirmation_tokens (token, tenant_id, case_id, user_id, action, resource_id, expires_at) VALUES ('rls-confirmation-demo', 'tenant_demo', 'c1', 'u_chen', 'DOCUMENT_PUBLISH', 'doc_demo', now() + interval '5 minutes') ON CONFLICT (token) DO NOTHING")
  assert.equal(Number((await client.query("SELECT count(*)::int AS n FROM confirmation_tokens WHERE token = 'rls-confirmation-demo'")).rows[0].n), 1)
  await client.query("SELECT set_config('app.current_tenant_id', 'tenant_other', false)")
  assert.equal(Number((await client.query('SELECT count(*)::int AS n FROM departments')).rows[0].n), 0)
  assert.equal(Number((await client.query("SELECT count(*)::int AS n FROM confirmation_tokens WHERE token = 'rls-confirmation-demo'")).rows[0].n), 0)
  const update = await client.query("UPDATE confirmation_tokens SET action = 'DOCUMENT_REVOKE' WHERE token = 'rls-confirmation-demo'")
  assert.equal(update.rowCount, 0)
  await client.query("SELECT set_config('app.current_tenant_id', '__system__', false)")
  assert.equal((await client.query("SELECT action FROM confirmation_tokens WHERE token = 'rls-confirmation-demo'")).rows[0].action, 'DOCUMENT_PUBLISH')
})
