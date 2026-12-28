import test from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app'

async function setup() {
  const built = await buildApp({ jwtSecret: 'test-secret', corsOrigin: [] })
  await built.app.ready()
  return built
}

async function login(app: Awaited<ReturnType<typeof buildApp>>['app']) {
  const response = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'chen@example.local', password: 'demo-password' } })
  assert.equal(response.statusCode, 200)
  return JSON.parse(response.body).access_token as string
}

function auth(token: string, headers: Record<string, string> = {}) {
  return { authorization: `Bearer ${token}`, ...headers }
}

test('M1.1 auth, case and position confirmation', async t => {
  const { app } = await setup()
  t.after(() => app.close())
  const root = await app.inject({ method: 'GET', url: '/' })
  assert.equal(root.statusCode, 200)
  assert.equal(JSON.parse(root.body).service, 'caseaxis-api')
  const token = await login(app)
  const me = await app.inject({ method: 'GET', url: '/v1/auth/me', headers: auth(token) })
  assert.equal(me.statusCode, 200)
  assert.equal(JSON.parse(me.body).user.name, '陈予安')

  const list = await app.inject({ method: 'GET', url: '/v1/cases', headers: auth(token) })
  assert.equal(list.statusCode, 200)
  assert.ok(JSON.parse(list.body).items.length >= 2)

  const first = await app.inject({ method: 'POST', url: '/v1/cases', headers: auth(token, { 'idempotency-key': 'case-create-1' }), payload: { title: '测试案件', cause: '民间借贷纠纷', procedure_stage: '诉前准备', member_ids: ['u_lin'] } })
  assert.equal(first.statusCode, 201)
  const second = await app.inject({ method: 'POST', url: '/v1/cases', headers: auth(token, { 'idempotency-key': 'case-create-1' }), payload: { title: '测试案件', cause: '民间借贷纠纷', procedure_stage: '诉前准备', member_ids: ['u_lin'] } })
  assert.equal(second.statusCode, 201)
  assert.equal(JSON.parse(second.body).case_id, JSON.parse(first.body).case_id)

  const caseId = JSON.parse(first.body).case_id as string
  const current = JSON.parse(first.body)
  const patched = await app.inject({ method: 'PATCH', url: `/v1/cases/${caseId}`, headers: auth(token, { 'if-match': `"${current.version}"` }), payload: { title: '测试案件（已更新）' } })
  assert.equal(patched.statusCode, 200)
  assert.equal(JSON.parse(patched.body).title, '测试案件（已更新）')

  const parties = await app.inject({ method: 'POST', url: `/v1/cases/${caseId}/parties`, headers: auth(token), payload: { display_name: '甲方', party_type: 'PERSON' } })
  assert.equal(parties.statusCode, 201)
  const partyId = JSON.parse(parties.body).party.id as string
  const opponent = await app.inject({ method: 'POST', url: `/v1/cases/${caseId}/parties`, headers: auth(token), payload: { display_name: '乙方', party_type: 'PERSON' } })
  const opponentId = JSON.parse(opponent.body).party.id as string
  const latest = await app.inject({ method: 'GET', url: `/v1/cases/${caseId}`, headers: auth(token) })
  const confirmed = await app.inject({ method: 'POST', url: `/v1/cases/${caseId}/position-confirmations`, headers: auth(token), payload: { client_party_id: partyId, opponent_party_id: opponentId, role: '原告', authorization_scope: '一般授权', goal: '核清事实', goal_type: '结果目标', issue_titles: ['款项性质'] } })
  assert.equal(confirmed.statusCode, 201)
  assert.ok(JSON.parse(confirmed.body).case.snapshot_id)
  assert.notEqual(JSON.parse(confirmed.body).case.version, JSON.parse(latest.body).version)
})

test('M1.2 upload, review and correction cascade', async t => {
  const { app } = await setup()
  t.after(() => app.close())
  const token = await login(app)
  const start = await app.inject({ method: 'POST', url: '/v1/cases/c1/uploads', headers: auth(token, { 'idempotency-key': 'upload-1' }), payload: { filename: '新材料.txt', bytes: 4, source_type: 'TXT', category: '聊天与函件' } })
  assert.equal(start.statusCode, 201)
  const upload = JSON.parse(start.body)
  const part = await app.inject({ method: 'PUT', url: `/v1/uploads/${upload.upload_id}/parts/1`, headers: auth(token), payload: { bytes: 4, sha256: 'a'.repeat(64) } })
  assert.equal(part.statusCode, 200)
  const complete = await app.inject({ method: 'POST', url: `/v1/uploads/${upload.upload_id}/complete`, headers: auth(token), payload: { sha256: 'b'.repeat(64), total_bytes: 4 } })
  assert.equal(complete.statusCode, 202)
  await new Promise(resolve => setTimeout(resolve, 40))
  const job = await app.inject({ method: 'GET', url: complete.headers['location'] ?? `/v1/jobs/${JSON.parse(complete.body).job_id}`, headers: auth(token) })
  assert.equal(job.statusCode, 200)
  assert.equal(JSON.parse(job.body).status, 'SUCCEEDED')

  const reviewed = await app.inject({ method: 'POST', url: '/v1/cases/c1/sources/e3/review', headers: auth(token, { 'if-match': '"1"' }), payload: { decision: 'APPROVED', reason: '已完成律师核对' } })
  assert.equal(reviewed.statusCode, 200)
  const correction = await app.inject({ method: 'POST', url: '/v1/cases/c1/sources/e1/corrections', headers: auth(token, { 'if-match': '"1"' }), payload: { text: '转账金额 500,000.00 元，收款人李文博。', locator: '第 1 页 · 第 1 行', reason: '补充定位信息' } })
  assert.equal(correction.statusCode, 201)
  const result = JSON.parse(correction.body)
  assert.equal(result.superseded_source_id, 'e1')
  assert.ok(result.source.previous_version_id)
})

test('unsupported source formats fail closed into manual review', async t => {
  const { app } = await setup()
  t.after(() => app.close())
  const token = await login(app)
  const start = await app.inject({ method: 'POST', url: '/v1/cases/c1/uploads', headers: auth(token), payload: { filename: '未解析文档.docx', bytes: 4, source_type: 'DOCX' } })
  assert.equal(start.statusCode, 201)
  const upload = JSON.parse(start.body)
  await app.inject({ method: 'PUT', url: `/v1/uploads/${upload.upload_id}/parts/1`, headers: auth(token), payload: { bytes: 4, sha256: 'a'.repeat(64) } })
  const complete = await app.inject({ method: 'POST', url: `/v1/uploads/${upload.upload_id}/complete`, headers: auth(token), payload: { sha256: 'b'.repeat(64), total_bytes: 4 } })
  assert.equal(complete.statusCode, 202)
  await new Promise(resolve => setTimeout(resolve, 40))
  const source = await app.inject({ method: 'GET', url: `/v1/cases/c1/sources/${upload.source_id}`, headers: auth(token) })
  assert.equal(source.statusCode, 200)
  assert.equal(JSON.parse(source.body).parse_status, 'MANUAL_REVIEW')
})

test('M1.3 task, mining and lifecycle guards', async t => {
  const { app } = await setup()
  t.after(() => app.close())
  const token = await login(app)
  const badTransition = await app.inject({ method: 'POST', url: '/v1/tasks/t2/transitions', headers: auth(token, { 'if-match': '"1"' }), payload: { to: 'BLOCKED' } })
  assert.equal(badTransition.statusCode, 400)
  const transition = await app.inject({ method: 'POST', url: '/v1/tasks/t2/transitions', headers: auth(token, { 'if-match': '"1"' }), payload: { to: 'IN_PROGRESS', note: '开始核对材料' } })
  assert.equal(transition.statusCode, 200)

  const run = await app.inject({ method: 'POST', url: '/v1/cases/c1/mining-runs', headers: auth(token), payload: { purpose: '核查款项性质', source_ids: ['e1', 'e2'] } })
  assert.equal(run.statusCode, 202)
  const runBody = JSON.parse(run.body)
  await new Promise(resolve => setTimeout(resolve, 40))
  const job = await app.inject({ method: 'GET', url: `/v1/jobs/${runBody.job_id}`, headers: auth(token) })
  assert.equal(JSON.parse(job.body).status, 'SUCCEEDED')
  const findings = await app.inject({ method: 'GET', url: `/v1/cases/c1/mining-runs/${runBody.run_id}/findings`, headers: auth(token) })
  assert.equal(findings.statusCode, 200)
  assert.ok(JSON.parse(findings.body).items.length >= 1)

  const stale = await app.inject({ method: 'PATCH', url: '/v1/cases/c1', headers: auth(token, { 'if-match': '"1"' }), payload: { title: '旧版本' } })
  assert.equal(stale.statusCode, 412)
  const latest = await app.inject({ method: 'GET', url: '/v1/cases/c1', headers: auth(token) })
  const latestVersion = JSON.parse(latest.body).version
  const close = await app.inject({ method: 'POST', url: '/v1/cases/c1/lifecycle', headers: auth(token, { 'if-match': `"${latestVersion}"` }), payload: { state: 'CLOSED', reason: '尝试结案' } })
  assert.equal(close.statusCode, 409)
  assert.equal(JSON.parse(close.body).code, 'LIFECYCLE_BLOCKED')
})
