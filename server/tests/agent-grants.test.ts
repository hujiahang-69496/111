import test from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app'
import { claimNextJob, runJob, setJobScheduler } from '../src/job-runner'

async function setup() {
  const built = await buildApp({ jwtSecret: 'grant-secret', corsOrigin: [] })
  await built.app.ready()
  return built
}

async function login(app: Awaited<ReturnType<typeof buildApp>>['app']) {
  const response = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'chen@example.local', password: 'demo-password' } })
  assert.equal(response.statusCode, 200)
  return JSON.parse(response.body).access_token as string
}

const auth = (token: string, headers: Record<string, string> = {}) => ({ authorization: `Bearer ${token}`, ...headers })

test('agent grant lifecycle creates, lists and revokes with scope validation', async t => {
  const { app, store } = await setup()
  t.after(() => app.close())
  const token = await login(app)
  const created = await app.inject({
    method: 'POST', url: '/v1/cases/c1/agent-grants', headers: auth(token, { 'idempotency-key': 'grant-create-1' }),
    payload: { agent_id: 'review-agent', purpose: '核查款项性质', source_ids: ['e1', 'e2'], allowed_tools: ['mock-agent'], expires_in_seconds: 60, sensitivity_max: 'T2', budget_policy: { max_tokens: 5000, max_seconds: 30 } },
  })
  assert.equal(created.statusCode, 201)
  const grant = JSON.parse(created.body)
  assert.equal(grant.status, 'ACTIVE')
  assert.equal(grant.agent_id, 'review-agent')
  assert.deepEqual(grant.allowed_source_ids, ['e1', 'e2'])

  const listed = await app.inject({ method: 'GET', url: '/v1/cases/c1/agent-grants', headers: auth(token) })
  assert.equal(listed.statusCode, 200)
  assert.ok(JSON.parse(listed.body).items.some((item: { grant_id: string }) => item.grant_id === grant.grant_id))
  const auditVerification = await app.inject({ method: 'GET', url: '/v1/cases/c1/audit-events/verify', headers: auth(token) })
  assert.equal(auditVerification.statusCode, 200)
  assert.equal(JSON.parse(auditVerification.body).valid, true)

  const startedWithGrant = await app.inject({ method: 'POST', url: '/v1/cases/c1/mining-runs', headers: auth(token), payload: { purpose: '复用显式授权', grant_id: grant.grant_id, source_ids: ['e1'] } })
  assert.equal(startedWithGrant.statusCode, 202)
  assert.equal(JSON.parse(startedWithGrant.body).grant_id, grant.grant_id)

  const revoked = await app.inject({ method: 'POST', url: `/v1/cases/c1/agent-grants/${grant.grant_id}/revoke`, headers: auth(token) })
  assert.equal(revoked.statusCode, 200)
  assert.equal(JSON.parse(revoked.body).status, 'REVOKED')
  store.audits[0].action = 'TAMPERED'
  const tampered = await app.inject({ method: 'GET', url: '/v1/cases/c1/audit-events/verify', headers: auth(token) })
  assert.equal(JSON.parse(tampered.body).valid, false)

  const rejected = await app.inject({
    method: 'POST', url: '/v1/cases/c1/agent-grants', headers: auth(token),
    payload: { purpose: '越权材料', source_ids: ['missing-source'], allowed_tools: ['mock-agent'] },
  })
  assert.equal(rejected.statusCode, 400)
  assert.equal(JSON.parse(rejected.body).code, 'INVALID_GRANT_SOURCE')
})

test('revoked mining grant blocks worker execution and emits agent.denied', async t => {
  setJobScheduler(() => {})
  const { app, store } = await setup()
  t.after(() => app.close())
  const token = await login(app)
  const started = await app.inject({ method: 'POST', url: '/v1/cases/c1/mining-runs', headers: auth(token), payload: { purpose: '权限重校验', source_ids: ['e1', 'e2'] } })
  assert.equal(started.statusCode, 202)
  const body = JSON.parse(started.body)
  const revoked = await app.inject({ method: 'POST', url: `/v1/cases/c1/agent-grants/${body.grant_id}/revoke`, headers: auth(token) })
  assert.equal(revoked.statusCode, 200)
  const job = store.jobs.get(body.job_id)
  assert.ok(job)
  runJob(store, body.job_id)
  assert.equal(job.status, 'CANCELLED')
  assert.equal(store.outbox.some(event => event.topic === 'agent.denied' && event.aggregateId === body.job_id), true)
  assert.equal([...store.findings.values()].some(finding => finding.runId === body.run_id), false)
})

test('expired, stale-snapshot and out-of-scope mining jobs are denied at use time', async t => {
  setJobScheduler(() => {})
  const { app, store } = await setup()
  t.after(() => app.close())
  const token = await login(app)
  const started = await app.inject({ method: 'POST', url: '/v1/cases/c1/mining-runs', headers: auth(token), payload: { purpose: '到期授权', source_ids: ['e1', 'e2'] } })
  assert.equal(started.statusCode, 202)
  const body = JSON.parse(started.body)
  const job = store.jobs.get(body.job_id)!
  const grant = store.grants.get(body.grant_id)!
  grant.expiresAt = new Date(Date.now() - 1000).toISOString()
  runJob(store, job.id)
  assert.equal(job.status, 'CANCELLED')
  assert.equal(job.lastError, 'agent grant denied: GRANT_EXPIRED')

  const second = await app.inject({ method: 'POST', url: '/v1/cases/c1/mining-runs', headers: auth(token), payload: { purpose: '范围校验', source_ids: ['e1', 'e2'] } })
  const secondBody = JSON.parse(second.body)
  const secondJob = store.jobs.get(secondBody.job_id)!
  secondJob.payload.source_ids = ['e3']
  runJob(store, secondJob.id)
  assert.equal(secondJob.status, 'CANCELLED')
  assert.equal(secondJob.lastError, 'agent grant denied: SOURCE_NOT_ALLOWED')

  const third = await app.inject({ method: 'POST', url: '/v1/cases/c1/mining-runs', headers: auth(token), payload: { purpose: '快照校验', source_ids: ['e1', 'e2'] } })
  const thirdBody = JSON.parse(third.body)
  const thirdJob = store.jobs.get(thirdBody.job_id)!
  store.cases.get('c1')!.snapshotId = 'snap_c1_changed'
  runJob(store, thirdJob.id)
  assert.equal(thirdJob.status, 'CANCELLED')
  assert.equal(thirdJob.lastError, 'agent grant denied: SNAPSHOT_STALE')
})

test('token budget is charged at worker use time and blocks over-budget jobs', async t => {
  setJobScheduler(() => {})
  const { app, store } = await setup()
  t.after(() => app.close())
  const token = await login(app)
  const started = await app.inject({
    method: 'POST', url: '/v1/cases/c1/mining-runs', headers: auth(token),
    payload: { purpose: '预算校验', source_ids: ['e1'], budget_policy: { max_tokens: 500 } },
  })
  assert.equal(started.statusCode, 202)
  const body = JSON.parse(started.body)
  const job = store.jobs.get(body.job_id)!
  const grant = store.grants.get(body.grant_id)!
  runJob(store, job.id)
  assert.equal(job.status, 'CANCELLED')
  assert.equal(job.lastError, 'agent grant denied: TOKEN_BUDGET_EXCEEDED')
  assert.equal(grant.usedTokens, 0)
})

test('sensitivity ceiling is enforced again at worker use time and denies the agent', async t => {
  setJobScheduler(() => {})
  const { app, store } = await setup()
  t.after(() => app.close())
  const token = await login(app)
  store.sources.get('e1')!.sensitivity = 'T4'
  const started = await app.inject({ method: 'POST', url: '/v1/cases/c1/mining-runs', headers: auth(token), payload: { purpose: '敏感级校验', source_ids: ['e1'] } })
  assert.equal(started.statusCode, 202)
  const body = JSON.parse(started.body)
  const job = store.jobs.get(body.job_id)!
  runJob(store, job.id)
  assert.equal(job.status, 'CANCELLED')
  assert.equal(job.lastError, 'agent grant denied: SENSITIVITY_NOT_ALLOWED')
  assert.ok(store.outbox.some(event => event.topic === 'agent.denied' && event.payload.reason === 'SENSITIVITY_NOT_ALLOWED'))
})

test('expired worker lease is reconciled and recovered after restart', async t => {
  setJobScheduler(() => {})
  const { app, store } = await setup()
  t.after(() => app.close())
  const token = await login(app)
  const started = await app.inject({ method: 'POST', url: '/v1/cases/c1/mining-runs', headers: auth(token), payload: { purpose: '租约恢复', source_ids: ['e1', 'e2'] } })
  assert.equal(started.statusCode, 202)
  const jobId = JSON.parse(started.body).job_id as string
  const job = store.jobs.get(jobId)!
  claimNextJob(store)
  job.leaseUntil = new Date(Date.now() - 1000).toISOString()
  job.status = 'RUNNING'
  const recovered = claimNextJob(store)
  assert.equal(recovered?.id, jobId)
  runJob(store, jobId)
  assert.equal(job.status, 'SUCCEEDED')
})

test('AI metrics expose provider, token and latency accounting for completed runs', async t => {
  setJobScheduler(() => {})
  const { app, store } = await setup()
  t.after(() => app.close())
  const token = await login(app)
  const started = await app.inject({ method: 'POST', url: '/v1/cases/c1/mining-runs', headers: auth(token), payload: { purpose: '指标采集', source_ids: ['e1'] } })
  const body = JSON.parse(started.body)
  runJob(store, body.job_id)
  const metrics = await app.inject({ method: 'GET', url: '/v1/cases/c1/ai-metrics', headers: auth(token) })
  assert.equal(metrics.statusCode, 200)
  const report = JSON.parse(metrics.body)
  assert.equal(report.completed_runs >= 1, true)
  assert.equal(report.tokens_used >= 1000, true)
  assert.deepEqual(report.providers, ['mock-agent'])
  assert.equal(report.items[0].duration_ms >= 0, true)
})
