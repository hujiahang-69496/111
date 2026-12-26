import type { FastifyInstance } from 'fastify'
import { id } from '../utils'
import { badRequest, notFound, conflict } from '../errors'
import { parse, createFactSchema, createRiskSchema, factReviewSchema, riskAcknowledgeSchema } from '../validation'
import { addAudit, addOutbox, auth, ensureWritable, expectedVersion, getCase, touchCase } from '../context'
import { MemoryStore } from '../store'
import type { FactRecord } from '../types'
import { riskView } from '../views'
import { idempotencyKey, saveIdempotent, sendIdempotencyReplay } from '../idempotency'

export function factView(fact: FactRecord) {
  return {
    fact_id: fact.id, case_id: fact.caseId, title: fact.title, event_time: fact.when, note: fact.note,
    source_ids: fact.sourceIds, contrary_source_ids: fact.contrarySourceIds, review: fact.review, support: fact.support, version: fact.version,
  }
}

export function registerFactRoutes(app: FastifyInstance, store: MemoryStore) {
  app.get('/v1/cases/:caseId/facts', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    return { items: [...store.facts.values()].filter(fact => fact.caseId === caseId).map(factView) }
  })

  app.post('/v1/cases/:caseId/facts', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const body = parse(createFactSchema, request.body)
    const context = auth(request)
    const token = idempotencyKey(request, context, store)
    const replay = sendIdempotencyReplay(reply, token)
    if (replay) return replay
    const sourceIds = [...body.source_ids, ...body.contrary_source_ids]
    for (const sourceId of sourceIds) {
      const source = store.sources.get(sourceId)
      if (!source || source.caseId !== caseId) throw badRequest('INVALID_SOURCE_REFERENCE', '事实引用了不存在或不属于当前案件的材料', { source_id: sourceId })
    }
    const fact = { id: id('fact'), tenantId: record.tenantId, caseId, title: body.title, when: body.when, note: body.note, sourceIds: body.source_ids, contrarySourceIds: body.contrary_source_ids, review: 'PENDING_REVIEW' as const, support: 'UNASSESSED' as const, version: 1 }
    store.facts.set(fact.id, fact)
    touchCase(store, record)
    addAudit(store, request, 'FACT_CREATED', 'fact', fact.id, caseId, fact.version)
    addOutbox(store, 'fact.created', 'fact', fact.id, { tenant_id: record.tenantId, case_id: caseId, fact_id: fact.id })
    const response = factView(fact)
    saveIdempotent(store, context, request, token, 201, response)
    return reply.code(201).send(response)
  })

  app.post('/v1/cases/:caseId/facts/:factId/review', async (request, reply) => {
    const { caseId, factId } = request.params as { caseId: string; factId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const fact = store.facts.get(factId)
    if (!fact || fact.caseId !== caseId) throw notFound()
    const body = parse(factReviewSchema, request.body)
    expectedVersion(request, fact.version)
    const before = { review: fact.review, support: fact.support, version: fact.version }
    fact.review = body.decision
    fact.support = body.support_status
    fact.note = body.note
    fact.version += 1
    touchCase(store, record, false)
    addAudit(store, request, 'FACT_REVIEWED', 'fact', fact.id, caseId, fact.version, body.note, before, { review: fact.review, support: fact.support, version: fact.version })
    addOutbox(store, 'fact.reviewed', 'fact', fact.id, { tenant_id: record.tenantId, case_id: caseId, fact_id: fact.id, review: fact.review })
    return reply.header('ETag', `"${fact.version}"`).send(factView(fact))
  })

  app.get('/v1/cases/:caseId/timeline', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    const facts = [...store.facts.values()].filter(fact => fact.caseId === caseId).sort((a, b) => (a.when ?? '').localeCompare(b.when ?? ''))
    return { items: facts.map(fact => ({ event_time: fact.when, time_precision: fact.when ? 'DAY' : 'UNKNOWN', fact_id: fact.id, title: fact.title, source_ids: fact.sourceIds })) }
  })

  app.get('/v1/cases/:caseId/conflicts', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    const facts = [...store.facts.values()].filter(fact => fact.caseId === caseId && fact.contrarySourceIds.length)
    return { items: facts.map(fact => ({ conflict_id: `conflict_${fact.id}`, fact_id: fact.id, source_ids: fact.sourceIds, contrary_source_ids: fact.contrarySourceIds, status: fact.review === 'RECHECK' ? 'RECHECK' : 'OPEN' })) }
  })

  app.get('/v1/cases/:caseId/risks', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    return { items: [...store.risks.values()].filter(risk => risk.caseId === caseId).map(riskView) }
  })

  app.post('/v1/cases/:caseId/risks', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const body = parse(createRiskSchema, request.body)
    const context = auth(request)
    const token = idempotencyKey(request, context, store)
    const replay = sendIdempotencyReplay(reply, token)
    if (replay) return replay
    for (const sourceId of body.source_ids) {
      const source = store.sources.get(sourceId)
      if (!source || source.caseId !== caseId) throw badRequest('INVALID_SOURCE_REFERENCE', '风险引用了不存在或不属于当前案件的材料', { source_id: sourceId })
    }
    const risk = { id: id('risk'), tenantId: record.tenantId, caseId, title: body.title, level: body.level, category: body.category, sourceIds: body.source_ids, detail: body.detail, advice: body.advice, acknowledged: false, version: 1 }
    store.risks.set(risk.id, risk)
    touchCase(store, record, false)
    addAudit(store, request, 'RISK_CREATED', 'risk', risk.id, caseId, risk.version)
    addOutbox(store, 'risk.created', 'risk', risk.id, { tenant_id: record.tenantId, case_id: caseId, risk_id: risk.id })
    const response = riskView(risk)
    saveIdempotent(store, context, request, token, 201, response)
    return reply.code(201).send(response)
  })

  app.post('/v1/cases/:caseId/risks/:riskId/acknowledge', async (request, reply) => {
    const { caseId, riskId } = request.params as { caseId: string; riskId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const risk = store.risks.get(riskId)
    if (!risk || risk.caseId !== caseId) throw notFound()
    const body = parse(riskAcknowledgeSchema, request.body)
    expectedVersion(request, risk.version)
    risk.acknowledged = body.acknowledged
    risk.version += 1
    touchCase(store, record, false)
    addAudit(store, request, 'RISK_ACKNOWLEDGED', 'risk', risk.id, caseId, risk.version, body.note)
    addOutbox(store, 'risk.acknowledged', 'risk', risk.id, { tenant_id: record.tenantId, case_id: caseId, risk_id: risk.id, acknowledged: risk.acknowledged })
    return reply.header('ETag', `"${risk.version}"`).send(risk)
  })
}
