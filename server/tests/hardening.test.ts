import test from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app'

async function setup() {
  const built = await buildApp({ jwtSecret: 'hardening-secret', corsOrigin: [] })
  await built.app.ready()
  return built
}

async function login(app: Awaited<ReturnType<typeof buildApp>>['app'], email = 'chen@example.local') {
  const response = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: 'demo-password' } })
  assert.equal(response.statusCode, 200)
  return JSON.parse(response.body) as { access_token: string; refresh_token: string }
}

function auth(token: string, headers: Record<string, string> = {}) {
  return { authorization: `Bearer ${token}`, ...headers }
}

test('refresh tokens rotate and cannot be replayed', async t => {
  const { app } = await setup()
  t.after(() => app.close())
  const first = await login(app)
  const refreshed = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refresh_token: first.refresh_token } })
  assert.equal(refreshed.statusCode, 200)
  const second = JSON.parse(refreshed.body)
  assert.notEqual(second.refresh_token, first.refresh_token)
  const replay = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refresh_token: first.refresh_token } })
  assert.equal(replay.statusCode, 401)
  const logout = await app.inject({ method: 'POST', url: '/v1/auth/logout', headers: auth(second.access_token), payload: { refresh_token: second.refresh_token } })
  assert.equal(logout.statusCode, 204)
  const afterLogout = await app.inject({ method: 'POST', url: '/v1/auth/refresh', payload: { refresh_token: second.refresh_token } })
  assert.equal(afterLogout.statusCode, 401)
})

test('idempotency replay preserves status and rejects a changed payload', async t => {
  const { app } = await setup()
  t.after(() => app.close())
  const { access_token: token } = await login(app)
  const headers = auth(token, { 'idempotency-key': 'same-case' })
  const payload = { title: '幂等案件', cause: '合同纠纷', procedure_stage: '一审' }
  const first = await app.inject({ method: 'POST', url: '/v1/cases', headers, payload })
  const replay = await app.inject({ method: 'POST', url: '/v1/cases', headers, payload })
  assert.equal(first.statusCode, 201)
  assert.equal(replay.statusCode, 201)
  assert.equal(JSON.parse(replay.body).case_id, JSON.parse(first.body).case_id)
  const changed = await app.inject({ method: 'POST', url: '/v1/cases', headers, payload: { ...payload, title: '另一案件' } })
  assert.equal(changed.statusCode, 409)
  assert.equal(JSON.parse(changed.body).code, 'IDEMPOTENCY_KEY_REUSED')
})

test('upload completeness, If-Match and case visibility are enforced', async t => {
  const { app } = await setup()
  t.after(() => app.close())
  const { access_token: token } = await login(app)
  const start = await app.inject({ method: 'POST', url: '/v1/cases/c1/uploads', headers: auth(token), payload: { filename: 'two-parts.txt', bytes: 6 * 1024 * 1024, source_type: 'TXT' } })
  assert.equal(start.statusCode, 201)
  const upload = JSON.parse(start.body)
  const firstPart = await app.inject({ method: 'PUT', url: `/v1/uploads/${upload.upload_id}/parts/1`, headers: auth(token), payload: { bytes: 5 * 1024 * 1024, sha256: 'a'.repeat(64) } })
  assert.equal(firstPart.statusCode, 200)
  const incomplete = await app.inject({ method: 'POST', url: `/v1/uploads/${upload.upload_id}/complete`, headers: auth(token), payload: { sha256: 'b'.repeat(64), total_bytes: 6 * 1024 * 1024 } })
  assert.equal(incomplete.statusCode, 400)
  assert.equal(JSON.parse(incomplete.body).code, 'UPLOAD_PARTS_MISSING')

  const stale = await app.inject({ method: 'POST', url: '/v1/cases/c1/sources/e3/review', headers: auth(token, { 'if-match': '"99"' }), payload: { decision: 'APPROVED', reason: 'stale' } })
  assert.equal(stale.statusCode, 412)
  assert.equal(JSON.parse(stale.body).code, 'VERSION_CONFLICT')

  const zhou = await login(app, 'zhou@example.local')
  const tasks = await app.inject({ method: 'GET', url: '/v1/tasks', headers: auth(zhou.access_token) })
  assert.equal(tasks.statusCode, 200)
  assert.equal(JSON.parse(tasks.body).items.some((item: { case_id: string }) => item.case_id === 'c1'), false)

  const risk = await app.inject({ method: 'POST', url: '/v1/cases/c1/risks', headers: auth(token), payload: { title: '材料定位风险', level: 'MEDIUM', category: '证据', detail: '新增材料尚未完成定位', source_ids: ['e1'] } })
  assert.equal(risk.statusCode, 201)
  assert.equal(JSON.parse(risk.body).acknowledged, false)
})
