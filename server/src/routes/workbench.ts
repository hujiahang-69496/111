import type { FastifyInstance } from 'fastify'
import { cursorPage, nowIso, sha256 } from '../utils'
import { auth, canAccessCase, getCase } from '../context'
import { MemoryStore } from '../store'
import { parse, notificationReadSchema } from '../validation'

export function registerWorkbenchRoutes(app: FastifyInstance, store: MemoryStore) {
  app.get('/v1/workbench', async request => {
    const context = auth(request)
    const cases = [...store.cases.values()].filter(record => canAccessCase(store, request, record))
    const caseIds = new Set(cases.map(record => record.id))
    if (context.role === 'CLIENT') {
      return {
        as_of: nowIso(),
        metrics: { active_cases: cases.filter(record => record.state === 'ACTIVE').length, my_tasks: 0, pending_reviews: 0, open_risks: 0 },
        cases: cases.map(record => ({ case_id: record.id, serial: record.serial, title: record.title, state: record.state, updated_at: record.updatedAt })),
        tasks: [], reviews: [], risks: [], next_cursor: undefined,
      }
    }
    const tasks = [...store.tasks.values()].filter(task => caseIds.has(task.caseId) && task.ownerId === context.userId && !['COMPLETED', 'CANCELLED'].includes(task.status))
    const reviews = [
      ...[...store.sources.values()].filter(source => caseIds.has(source.caseId) && ['PENDING_REVIEW', 'REVIEW_REQUIRED'].includes(source.reviewStatus)).map(source => ({ type: 'source', id: source.id, title: source.originalFilename, case_id: source.caseId })),
      ...[...store.facts.values()].filter(fact => caseIds.has(fact.caseId) && ['PENDING_REVIEW', 'RECHECK'].includes(fact.review)).map(fact => ({ type: 'fact', id: fact.id, title: fact.title, case_id: fact.caseId })),
    ]
    const risks = [...store.risks.values()].filter(risk => caseIds.has(risk.caseId) && !risk.acknowledged)
    return {
      as_of: nowIso(),
      metrics: { active_cases: cases.filter(record => record.state === 'ACTIVE').length, my_tasks: tasks.length, pending_reviews: reviews.length, open_risks: risks.length },
      cases: cases.map(record => ({ case_id: record.id, serial: record.serial, title: record.title, state: record.state, updated_at: record.updatedAt })),
      tasks: tasks.map(task => ({ task_id: task.id, case_id: task.caseId, title: task.title, status: task.status, due_at: task.dueAt, urgent: task.priority === 'URGENT', owner_id: task.ownerId })),
      reviews,
      risks: risks.map(risk => ({ risk_id: risk.id, case_id: risk.caseId, title: risk.title, level: risk.level, category: risk.category, source_ids: risk.sourceIds, detail: risk.detail, advice: risk.advice })),
      next_cursor: undefined,
    }
  })

  app.get('/v1/cases/:caseId/ai-metrics', async request => {
    const context = auth(request)
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    const jobs = [...store.jobs.values()].filter(job => job.tenantId === context.tenantId && job.caseId === caseId && job.kind === 'MINING_RUN')
    const completed = jobs.filter(job => job.status === 'SUCCEEDED')
    const denied = jobs.filter(job => job.status === 'CANCELLED' && String(job.lastError ?? '').startsWith('agent grant denied:'))
    const durations = completed.map(job => Number(job.payload.duration_ms ?? 0)).filter(Number.isFinite)
    const tokens = jobs.reduce((total, job) => total + Number(job.payload.tokens_used ?? 0), 0)
    return {
      case_id: caseId,
      runs: jobs.length,
      completed_runs: completed.length,
      denied_runs: denied.length,
      tokens_used: tokens,
      average_duration_ms: durations.length ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length) : 0,
      providers: [...new Set(jobs.map(job => String(job.payload.provider_id ?? 'unknown')))],
      items: jobs.map(job => ({ job_id: job.id, status: job.status, provider_id: job.payload.provider_id, tokens_used: job.payload.tokens_used ?? 0, duration_ms: job.payload.duration_ms, error: job.lastError, created_at: job.createdAt, completed_at: job.payload.completed_at })),
    }
  })

  app.get('/v1/workbench/calendar', async request => {
    const context = auth(request)
    if (context.role === 'CLIENT') return { from: (request.query as { from?: string }).from, to: (request.query as { to?: string }).to, items: [] }
    const cases = new Set([...store.cases.values()].filter(record => canAccessCase(store, request, record)).map(record => record.id))
    const tasks = [...store.tasks.values()].filter(task => cases.has(task.caseId) && task.dueAt).map(task => ({ calendar_id: `task:${task.id}`, case_id: task.caseId, title: task.title, start_at: task.dueAt, end_at: task.dueAt, kind: 'TASK' }))
    return { from: (request.query as { from?: string }).from, to: (request.query as { to?: string }).to, items: tasks }
  })

  app.get('/v1/workbench/events', async request => {
    const context = auth(request)
    const query = request.query as { cursor?: string; limit?: string }
    const visibleCaseIds = new Set([...store.cases.values()].filter(record => canAccessCase(store, request, record)).map(record => record.id))
    const items = store.audits
      .filter(event => event.tenantId === context.tenantId && (event.caseId ? visibleCaseIds.has(event.caseId) : event.actorId === context.userId))
      .filter(event => context.role !== 'CLIENT' || ['SOURCE_EXTERNAL_SHARE_ENABLED', 'SOURCE_EXTERNAL_SHARE_DISABLED', 'DOCUMENT_PUBLISHED', 'DOCUMENT_REVOKED'].includes(event.action))
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    const page = cursorPage(items, query.cursor, Number(query.limit))
    return { items: page.items, next_cursor: page.nextCursor }
  })

  app.get('/v1/cases/:caseId/audit-events', async request => {
    const context = auth(request)
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    const query = request.query as { cursor?: string; limit?: string; action?: string }
    const items = store.audits
      .filter(event => event.tenantId === context.tenantId && event.caseId === caseId && (!query.action || event.action === query.action))
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    const page = cursorPage(items, query.cursor, Number(query.limit))
    return { items: page.items, next_cursor: page.nextCursor }
  })

  app.get('/v1/cases/:caseId/audit-events/verify', async request => {
    const { caseId } = request.params as { caseId: string }
    const context = auth(request)
    getCase(store, request, caseId)
    const events = store.audits.filter(event => event.tenantId === context.tenantId).sort((a, b) => `${a.occurredAt}|${a.id}`.localeCompare(`${b.occurredAt}|${b.id}`))
    let previous: string | undefined
    let invalid: { event_id: string; reason: string } | undefined
    for (const event of events) {
      const { chainHash, ...body } = event
      if (!chainHash) { invalid = { event_id: event.id, reason: 'CHAIN_HASH_MISSING' }; break }
      if (event.previousHash !== previous) { invalid = { event_id: event.id, reason: 'PREVIOUS_HASH_MISMATCH' }; break }
      if (sha256(body) !== chainHash) { invalid = { event_id: event.id, reason: 'CHAIN_HASH_MISMATCH' }; break }
      previous = chainHash
    }
    return { valid: !invalid, checked: events.length, invalid_event: invalid, tenant_id: context.tenantId }
  })

  app.post('/v1/notifications/read', async request => {
    const body = parse(notificationReadSchema, request.body)
    const context = auth(request)
    for (const notificationId of body.notification_ids) store.notificationsRead.add(`${context.tenantId}:${context.userId}:${notificationId}`)
    return { updated: body.notification_ids.length }
  })

  app.get('/v1/notifications/read', async request => {
    const context = auth(request)
    const prefix = `${context.tenantId}:${context.userId}:`
    return { notification_ids: [...store.notificationsRead].filter(value => value.startsWith(prefix)).map(value => value.slice(prefix.length)) }
  })

  app.get('/v1/workbench/stream', async (request, reply) => {
    const context = auth(request)
    const query = request.query as { cursor?: string }
    const visibleCaseIds = new Set([...store.cases.values()]
      .filter(record => canAccessCase(store, request, record))
      .map(record => record.id))
    const origin = String(request.headers.origin ?? '')
    const configuredOrigins = (process.env.CASEAXIS_CORS_ORIGIN ?? 'http://127.0.0.1:3000,http://localhost:3000').split(',').map(value => value.trim()).filter(Boolean)
    const allowOrigin = origin && configuredOrigins.includes(origin) ? origin : configuredOrigins[0]
    reply.hijack()
    reply.raw.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no', 'Access-Control-Allow-Origin': allowOrigin, Vary: 'Origin' })
    let cursor = query.cursor ?? ''
    const cursorOf = (event: { occurredAt: string; id: string }) => `${event.occurredAt}|${event.id}`
    const publish = () => {
      const events = store.audits
        .filter(event => event.tenantId === context.tenantId && event.caseId && visibleCaseIds.has(event.caseId))
        .filter(event => context.role !== 'CLIENT' || ['SOURCE_EXTERNAL_SHARE_ENABLED', 'SOURCE_EXTERNAL_SHARE_DISABLED', 'DOCUMENT_PUBLISHED', 'DOCUMENT_REVOKED'].includes(event.action))
        .sort((a, b) => cursorOf(a).localeCompare(cursorOf(b)))
        .filter(event => cursorOf(event) > cursor)
      for (const event of events) {
        cursor = cursorOf(event)
        reply.raw.write(`id: ${cursor}\nevent: activity\ndata: ${JSON.stringify({ ...event, cursor })}\n\n`)
      }
    }
    reply.raw.write(`event: ready\ndata: ${JSON.stringify({ as_of: nowIso(), tenant_id: context.tenantId, cursor })}\n\n`)
    publish()
    const poll = setInterval(publish, 2000)
    const heartbeat = setInterval(() => reply.raw.write(`event: heartbeat\ndata: ${JSON.stringify({ at: nowIso(), cursor })}\n\n`), 15000)
    const close = () => { clearInterval(poll); clearInterval(heartbeat); try { reply.raw.end() } catch {} }
    request.raw.on('close', close)
    setTimeout(close, 5 * 60 * 1000)
  })
}
