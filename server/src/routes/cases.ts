import type { FastifyInstance } from 'fastify'
import { id, nowIso, cursorPage } from '../utils'
import { AppError, badRequest, conflict, notFound } from '../errors'
import { parse, createCaseSchema, lifecycleSchema, patchCaseSchema } from '../validation'
import { addAudit, addOutbox, auth, canAccessCase, ensureWritable, expectedVersion, getCase, touchCase } from '../context'
import { idempotencyKey, saveIdempotent, sendIdempotencyReplay } from '../idempotency'
import { ensureLifecycleTransition, closeBlockers } from '../state'
import type { CaseRecord } from '../types'
import { MemoryStore } from '../store'
import { issueView, partyView, riskView } from '../views'
import { sourceView } from './sources'
import { taskView } from './tasks'
import { factView } from './facts'

function viewCase(store: MemoryStore, record: CaseRecord, clientView = false) {
  const client = record.clientPartyId ? store.parties.get(record.clientPartyId) : undefined
  const opponent = record.opponentPartyId ? store.parties.get(record.opponentPartyId) : undefined
  return {
    case_id: record.id, serial: record.serial, title: record.title, cause: record.cause, procedure_stage: record.procedureStage,
    lifecycle_state: record.state, ...(clientView ? {} : { owner_id: record.ownerId, owner_name: store.users.get(record.ownerId)?.name, source: record.source, external_ref: record.externalRef }),
    ...(clientView ? {} : { member_ids: record.memberIds, members: record.memberIds.map(idValue => store.users.get(idValue)?.name).filter(Boolean) }),
    client_party_id: record.clientPartyId,
    opponent_party_id: record.opponentPartyId,
    client: client ? { party_id: client.id, display_name: client.displayName, party_type: client.partyType } : undefined,
    opponent: opponent ? { party_id: opponent.id, display_name: opponent.displayName, party_type: opponent.partyType } : undefined,
    ...(clientView ? {} : { role: record.role, goal: record.goal, goal_type: record.goalType, authorization_scope: record.authorizationScope, issue_ids: record.issueIds }),
    permissions: { can_edit: !clientView && record.state !== 'CLOSED' && record.state !== 'ARCHIVED', can_close: !clientView && (record.state === 'ACTIVE' || record.state === 'ON_HOLD') }, version: record.version, snapshot_id: clientView ? undefined : record.snapshotId, snapshot_version: clientView ? undefined : record.snapshotVersion,
    created_at: record.createdAt, updated_at: record.updatedAt, closed_at: clientView ? undefined : record.closedAt, outcomes: clientView ? undefined : record.outcomes, memo: clientView ? undefined : record.memo, summary: clientView ? undefined : record.summary,
  }
}

function serial(store: MemoryStore) {
  const currentYear = new Date().getUTCFullYear()
  return `AX-${currentYear}-${String(128 + store.cases.size).padStart(3, '0')}`
}

export function registerCaseRoutes(app: FastifyInstance, store: MemoryStore) {
  app.get('/v1/cases', async request => {
    const query = request.query as { cursor?: string; limit?: string; q?: string; state?: string; cause?: string }
    const context = auth(request)
    const all = [...store.cases.values()]
      .filter(record => record.tenantId === context.tenantId)
      .filter(record => canAccessCase(store, request, record))
      .filter(record => !query.q || `${record.title} ${record.serial}`.toLowerCase().includes(query.q.toLowerCase()))
      .filter(record => !query.state || record.state === query.state)
      .filter(record => !query.cause || record.cause === query.cause)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    const page = cursorPage(all, query.cursor, Number(query.limit))
    return { items: page.items.map(record => viewCase(store, record, context.role === 'CLIENT')), next_cursor: page.nextCursor, as_of: nowIso() }
  })

  app.post('/v1/cases', async (request, reply) => {
    const body = parse(createCaseSchema, request.body)
    const context = auth(request)
    const token = idempotencyKey(request, context, store)
    const replay = sendIdempotencyReplay(reply, token)
    if (replay) return replay
    for (const memberId of body.member_ids) {
      const member = store.users.get(memberId)
      if (!member || member.tenantId !== context.tenantId) throw badRequest('INVALID_MEMBER', '案件成员不存在或不属于当前租户', { member_id: memberId })
    }
    const record: CaseRecord = {
      id: id('case'), tenantId: context.tenantId, serial: serial(store), title: body.title, cause: body.cause, procedureStage: body.procedure_stage,
      state: 'INTAKE', ownerId: context.userId, memberIds: [...new Set([context.userId, ...body.member_ids])], issueIds: [], source: body.source, externalRef: body.external_ref,
      version: 1, snapshotId: '', snapshotVersion: 1, createdAt: nowIso(), updatedAt: nowIso(),
    }
    record.snapshotId = `snap_${record.id}_1`
    store.cases.set(record.id, record)
    const response = viewCase(store, record)
    saveIdempotent(store, context, request, token, 201, response)
    addAudit(store, request, 'CASE_CREATED', 'case', record.id, record.id, record.version)
    addOutbox(store, 'case.created', 'case', record.id, { tenant_id: context.tenantId, case_id: record.id })
    return reply.code(201).send(response)
  })

  app.get('/v1/cases/:caseId', async request => {
    const { caseId } = request.params as { caseId: string }
    const current = auth(request)
    return viewCase(store, getCase(store, request, caseId, { allowClient: true }), current.role === 'CLIENT')
  })

  app.patch('/v1/cases/:caseId', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    expectedVersion(request, record.version)
    const body = parse(patchCaseSchema, request.body)
    const before = { ...record }
    if (body.member_ids) {
      for (const memberId of body.member_ids) {
        const member = store.users.get(memberId)
        if (!member || member.tenantId !== record.tenantId) throw badRequest('INVALID_MEMBER', '案件成员不存在或不属于当前租户', { member_id: memberId })
      }
      record.memberIds = [...new Set([record.ownerId, ...body.member_ids])]
    }
    if (body.title !== undefined) record.title = body.title
    if (body.cause !== undefined) record.cause = body.cause
    if (body.procedure_stage !== undefined) record.procedureStage = body.procedure_stage
    if (body.outcomes !== undefined) record.outcomes = body.outcomes
    if (body.memo !== undefined) record.memo = body.memo
    if (body.summary !== undefined) record.summary = body.summary
    const touched = touchCase(store, record)
    const response = viewCase(store, record)
    addAudit(store, request, 'CASE_UPDATED', 'case', record.id, record.id, record.version, undefined, before, record)
    addOutbox(store, 'case.updated', 'case', record.id, { tenant_id: record.tenantId, case_id: record.id, version: record.version })
    return reply.header('ETag', `"${record.version}"`).send({ ...response, version_transition: touched })
  })

  app.post('/v1/cases/:caseId/lifecycle', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    const body = parse(lifecycleSchema, request.body)
    expectedVersion(request, record.version)
    ensureLifecycleTransition(record.state, body.state)
    const blockers = body.state === 'CLOSED' ? closeBlockers(store, caseId) : []
    if (blockers.length) throw conflict('LIFECYCLE_BLOCKED', '案件暂不能结案', { blocking_items: blockers })
    const before = { state: record.state, version: record.version }
    record.state = body.state
    if (body.state === 'CLOSED') record.closedAt = nowIso()
    if (body.state === 'ACTIVE') record.closedAt = undefined
    touchCase(store, record)
    const response = viewCase(store, record)
    addAudit(store, request, 'CASE_LIFECYCLE_CHANGED', 'case', record.id, record.id, record.version, body.reason, before, { state: record.state, version: record.version })
    addOutbox(store, 'case.lifecycle.changed', 'case', record.id, { tenant_id: record.tenantId, case_id: record.id, state: record.state })
    return reply.header('ETag', `"${record.version}"`).send({ ...response, blocking_items: [] })
  })

  app.get('/v1/cases/:caseId/snapshot', async request => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    return {
      snapshot_id: record.snapshotId,
      snapshot_version: record.snapshotVersion,
      case: viewCase(store, record),
      parties: [...store.parties.values()].filter(party => [record.clientPartyId, record.opponentPartyId].includes(party.id)).map(partyView),
      issues: [...store.issues.values()].filter(issue => issue.caseId === caseId).sort((a, b) => a.position - b.position).map(issueView),
      sources: [...store.sources.values()].filter(source => source.caseId === caseId).map(sourceView),
      facts: [...store.facts.values()].filter(fact => fact.caseId === caseId).map(factView),
      risks: [...store.risks.values()].filter(risk => risk.caseId === caseId).map(riskView),
      tasks: [...store.tasks.values()].filter(task => task.caseId === caseId).map(task => taskView(store, task)),
      strategies: [...store.strategyApprovals.values()].filter(item => item.caseId === caseId).map(item => ({ approval_id: item.id, plan_key: item.planKey, status: item.status, snapshot_id: item.snapshotId, version: item.version })),
      generated_at: nowIso(),
    }
  })
}

export { viewCase }
