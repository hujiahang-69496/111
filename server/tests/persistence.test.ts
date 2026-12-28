import test from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app'
import { PgStore } from '../src/pg-store'
import { OutboxDispatcher } from '../src/outbox'
import { claimNextJob, runJob, setJobScheduler } from '../src/job-runner'
import type { OutboxEvent } from '../src/types'

const url = process.env.CASEAXIS_TEST_DATABASE_URL ?? 'postgres://caseaxis_runtime:caseaxis-runtime-secret@127.0.0.1:54329/caseaxis_test'
const migrationUrl = process.env.CASEAXIS_MIGRATION_DATABASE_URL ?? 'postgres://postgres:caseaxis@127.0.0.1:54329/caseaxis_test'
const auth = (token: string) => ({ authorization: `Bearer ${token}` })
const openTestStore = () => PgStore.open({ connectionString: url, migrationConnectionString: migrationUrl })

async function canConnect() {
  try {
    const probe = await openTestStore()
    await probe.close()
    return true
  } catch {
    return false
  }
}

test('PostgreSQL persistence: transactional commit, audit/outbox atomicity and restart durability', async t => {
  if (!(await canConnect())) return t.skip('本地 PostgreSQL 不可用，跳过持久化验收')

  const store = await openTestStore()
  const { app } = await buildApp({ store, jwtSecret: 'test-secret', corsOrigin: [] })
  await app.ready()
  t.after(async () => { await app.close(); await store.close() })

  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'chen@example.local', password: 'demo-password' } })
  assert.equal(login.statusCode, 200)
  const token = JSON.parse(login.body).access_token as string
  const headers = { authorization: `Bearer ${token}` }

  const before = await store.pool.query('SELECT count(*)::int AS n FROM audit_events')
  const created = await app.inject({
    method: 'POST', url: '/v1/cases',
    headers: { ...headers, 'idempotency-key': `pg-persist-case-${Date.now()}` },
    payload: { title: '持久化验收案件', cause: '民间借贷纠纷', procedure_stage: '诉前准备', member_ids: ['u_lin'] },
  })
  assert.equal(created.statusCode, 201)
  const caseId = JSON.parse(created.body).case_id as string

  const auditCount = await store.pool.query('SELECT count(*)::int AS n FROM audit_events')
  assert.ok(auditCount.rows[0].n > before.rows[0].n, '审计事件应与业务写入同事务提交')
  const outbox = await store.pool.query('SELECT topic, payload FROM outbox_events WHERE payload->>\'case_id\' = $1', [caseId])
  assert.ok(outbox.rows.length >= 1, 'outbox 事件应与业务写入同事务提交')

  // 失败请求应回滚内存与数据库，不留脏数据
  const bad = await app.inject({
    method: 'PATCH', url: `/v1/cases/${caseId}`,
    headers: { ...headers, 'if-match': '"999"' },
    payload: { title: '不应写入' },
  })
  assert.equal(bad.statusCode, 412)
  const row = await store.pool.query('SELECT title FROM cases WHERE id = $1', [caseId])
  assert.equal(row.rows[0].title, '持久化验收案件')

  // 模拟进程重启：重新从 PostgreSQL 加载
  await app.close()
  await store.close()
  const reopened = await openTestStore()
  t.after(() => reopened.close())
  const persisted = reopened.cases.get(caseId)
  assert.ok(persisted, '重启后案件应仍存在')
  assert.equal(persisted.title, '持久化验收案件')
  assert.ok(persisted.memberIds.includes('u_lin') && persisted.memberIds.includes('u_chen'))
})

test('Outbox dispatcher and worker execute jobs transactionally', async t => {
  if (!(await canConnect())) return t.skip('本地 PostgreSQL 不可用，跳过队列验收')

  setJobScheduler(() => {}) // 模拟独立 worker 进程接管执行
  const store = await openTestStore()
  const { app } = await buildApp({ store, jwtSecret: 'test-secret', corsOrigin: [] })
  await app.ready()
  t.after(async () => { await app.close(); await store.close() })

  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'chen@example.local', password: 'demo-password' } })
  const token = JSON.parse(login.body).access_token as string
  const headers = { authorization: `Bearer ${token}` }

  const key = `pg-queue-${Date.now()}`
  const upload = await app.inject({
    method: 'POST', url: '/v1/cases/c1/uploads',
    headers: { ...headers, 'idempotency-key': key },
    payload: { filename: 'queue-proof.txt', bytes: 4, source_type: 'TXT', category: '聊天与函件' },
  })
  assert.equal(upload.statusCode, 201)
  const uploadId = JSON.parse(upload.body).upload_id as string
  const part = await app.inject({ method: 'PUT', url: `/v1/uploads/${uploadId}/parts/1`, headers: auth(token), payload: { bytes: 4, sha256: 'a'.repeat(64) } })
  assert.equal(part.statusCode, 200)
  const complete = await app.inject({ method: 'POST', url: `/v1/uploads/${uploadId}/complete`, headers: { ...headers, 'idempotency-key': `${key}-complete` }, payload: { sha256: 'b'.repeat(64), total_bytes: 4 } })
  assert.equal(complete.statusCode, 202)
  const { source_id: sourceId, job_id: jobId } = JSON.parse(complete.body) as { source_id: string; job_id: string }

  const published: OutboxEvent[] = []
  const dispatcher = new OutboxDispatcher(store, async event => { published.push(event) })
  const delivered = await dispatcher.drain()
  assert.ok(delivered >= 1, '应至少投递一条 outbox 事件')
  assert.ok(published.some(e => e.topic === 'job.requested'), '应投递 job.requested 事件')
  const remaining = await store.pool.query('SELECT count(*)::int AS n FROM outbox_events WHERE published_at IS NULL')
  assert.equal(remaining.rows[0].n, 0, '投递成功后 outbox 应全部标记已发布')

  await store.withTransaction(() => {
    const claimed = claimNextJob(store)
    assert.ok(claimed, 'worker 应认领待处理任务')
    runJob(store, jobId)
  })
  const jobRow = await store.pool.query('SELECT status FROM jobs WHERE id = $1', [jobId])
  assert.equal(jobRow.rows[0].status, 'SUCCEEDED')
  const sourceRow = await store.pool.query('SELECT security_status, review_status FROM sources WHERE id = $1', [sourceId])
  assert.equal(sourceRow.rows[0].security_status, 'PASSED')
  assert.equal(sourceRow.rows[0].review_status, 'REVIEW_REQUIRED')
})

test('PostgreSQL pool survives idle client ECONNRESET', async t => {
  if (!(await canConnect())) return t.skip('本地 PostgreSQL 不可用，跳过连接池验收')

  const store = await openTestStore()
  t.after(() => store.close())

  // 从服务端终止池中空闲连接，复现空闲连接被重置时 pg-pool 广播的 'error' 事件
  // pool 是 LIFO，需先占用执行终止命令的连接，避免误杀自己
  const terminator = await store.pool.connect()
  const idle = await store.pool.connect()
  const pid = (await idle.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number
  idle.release()
  try {
    await terminator.query('SELECT pg_terminate_backend($1)', [pid])
  } finally {
    terminator.release()
  }
  await new Promise(resolve => setTimeout(resolve, 100))

  await store.withTransaction(() => {})
  const probe = await store.pool.query('SELECT 1 AS ok')
  assert.equal(probe.rows[0].ok, 1, '空闲连接重置后连接池应继续可用且进程不退出')
})
