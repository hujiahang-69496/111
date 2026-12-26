import type { FastifyInstance } from 'fastify'
import { id, nowIso } from '../utils'
import { badRequest } from '../errors'
import { parse, issueSchema, objectiveSchema, partySchema, positionConfirmationSchema, representationSchema } from '../validation'
import { addAudit, addOutbox, auth, ensureWritable, getCase, touchCase } from '../context'
import { MemoryStore } from '../store'
import { viewCase } from './cases'
import { issueView, objectiveView, partyView, representationView } from '../views'
import { idempotencyKey, saveIdempotent, sendIdempotencyReplay } from '../idempotency'

export function registerPartyRoutes(app: FastifyInstance, store: MemoryStore) {
  app.get('/v1/cases/:caseId/issues', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    return { items: [...store.issues.values()].filter(issue => issue.caseId === caseId).sort((a, b) => a.position - b.position).map(issueView) }
  })

  app.post('/v1/cases/:caseId/issues', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const body = parse(issueSchema, request.body)
    const context = auth(request)
    const token = idempotencyKey(request, context, store)
    const replay = sendIdempotencyReplay(reply, token)
    if (replay) return replay
    const issue = { id: id('issue'), tenantId: record.tenantId, caseId, title: body.title, position: [...store.issues.values()].filter(item => item.caseId === caseId).length }
    store.issues.set(issue.id, issue)
    record.issueIds = [...record.issueIds, issue.id]
    touchCase(store, record)
    addAudit(store, request, 'ISSUE_CREATED', 'issue', issue.id, caseId, undefined)
    addOutbox(store, 'issue.created', 'issue', issue.id, { tenant_id: record.tenantId, case_id: caseId, issue_id: issue.id })
    const response = { issue: issueView(issue) }
    saveIdempotent(store, context, request, token, 201, response)
    return reply.code(201).send(response)
  })

  app.get('/v1/cases/:caseId/parties', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    const partyIds = new Set<string>()
    for (const representation of store.representations.values()) if (representation.caseId === caseId) partyIds.add(representation.partyId)
    const current = store.cases.get(caseId)
    if (current?.clientPartyId) partyIds.add(current.clientPartyId)
    if (current?.opponentPartyId) partyIds.add(current.opponentPartyId)
    return { items: [...store.parties.values()].filter(party => partyIds.has(party.id)).map(partyView) }
  })

  app.post('/v1/cases/:caseId/parties', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const body = parse(partySchema, request.body)
    const context = auth(request)
    const token = idempotencyKey(request, context, store)
    const replay = sendIdempotencyReplay(reply, token)
    if (replay) return replay
    const party = { id: id('party'), tenantId: context.tenantId, displayName: body.display_name, partyType: body.party_type, createdAt: nowIso() }
    store.parties.set(party.id, party)
    addAudit(store, request, 'PARTY_CREATED', 'party', party.id, caseId, undefined)
    addOutbox(store, 'party.created', 'party', party.id, { tenant_id: record.tenantId, case_id: caseId, party_id: party.id })
    const response = { party: partyView(party) }
    saveIdempotent(store, context, request, token, 201, response)
    return reply.code(201).send(response)
  })

  app.post('/v1/cases/:caseId/representations', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const body = parse(representationSchema, request.body)
    const context = auth(request)
    const token = idempotencyKey(request, context, store)
    const replay = sendIdempotencyReplay(reply, token)
    if (replay) return replay
    const party = store.parties.get(body.party_id)
    if (!party || party.tenantId !== record.tenantId) throw badRequest('INVALID_PARTY', '当事人不存在或不属于当前租户')
    const representation = {
      id: id('representation'), tenantId: record.tenantId, caseId, partyId: party.id, litigationRole: body.litigation_role,
      authorizationScope: body.authorization_scope, effectiveFrom: body.effective_from ?? nowIso(), effectiveTo: body.effective_to, version: 1,
    }
    store.representations.set(representation.id, representation)
    touchCase(store, record)
    addAudit(store, request, 'REPRESENTATION_CREATED', 'representation', representation.id, caseId, representation.version)
    addOutbox(store, 'representation.created', 'representation', representation.id, { tenant_id: record.tenantId, case_id: caseId })
    const response = { representation: representationView(representation), case: viewCase(store, record) }
    saveIdempotent(store, context, request, token, 201, response)
    return reply.code(201).send(response)
  })

  app.get('/v1/cases/:caseId/objectives', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    return { items: [...store.objectives.values()].filter(objective => objective.caseId === caseId).map(objectiveView) }
  })

  app.post('/v1/cases/:caseId/objectives', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const body = parse(objectiveSchema, request.body)
    const context = auth(request)
    const token = idempotencyKey(request, context, store)
    const replay = sendIdempotencyReplay(reply, token)
    if (replay) return replay
    const issueIds = body.issue_titles.map((title, position) => {
      const issueId = id('issue')
      store.issues.set(issueId, { id: issueId, tenantId: record.tenantId, caseId, title, position })
      return issueId
    })
    const objective = { id: id('objective'), tenantId: record.tenantId, caseId, goal: body.goal, goalType: body.goal_type, constraintType: body.constraint_type, issueIds, version: 1 }
    store.objectives.set(objective.id, objective)
    record.issueIds = issueIds
    touchCase(store, record)
    addAudit(store, request, 'OBJECTIVE_CREATED', 'objective', objective.id, caseId, objective.version)
    addOutbox(store, 'objective.created', 'objective', objective.id, { tenant_id: record.tenantId, case_id: caseId, objective_id: objective.id })
    const response = { objective: objectiveView(objective), issue_ids: issueIds, case: viewCase(store, record) }
    saveIdempotent(store, context, request, token, 201, response)
    return reply.code(201).send(response)
  })

  app.post('/v1/cases/:caseId/position-confirmations', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const body = parse(positionConfirmationSchema, request.body)
    const context = auth(request)
    const token = idempotencyKey(request, context, store)
    const replay = sendIdempotencyReplay(reply, token)
    if (replay) return replay
    for (const partyId of [body.client_party_id, body.opponent_party_id]) {
      const party = store.parties.get(partyId)
      if (!party || party.tenantId !== record.tenantId) throw badRequest('INVALID_PARTY', '代理确认所引用的当事人不存在')
    }
    const previous = { clientPartyId: record.clientPartyId, opponentPartyId: record.opponentPartyId, role: record.role, goal: record.goal, issueIds: record.issueIds }
    const issueIds = body.issue_titles.map((title, position) => {
      const issueId = id('issue')
      store.issues.set(issueId, { id: issueId, tenantId: record.tenantId, caseId, title, position })
      return issueId
    })
    record.clientPartyId = body.client_party_id
    record.opponentPartyId = body.opponent_party_id
    record.role = body.role
    record.authorizationScope = body.authorization_scope
    record.goal = body.goal
    record.goalType = body.goal_type
    record.issueIds = issueIds
    const touched = touchCase(store, record, true)
    const confirmation = { id: id('position'), caseId, tenantId: record.tenantId, confirmedBy: context.userId, confirmedAt: nowIso(), snapshotId: record.snapshotId, snapshotVersion: record.snapshotVersion }
    addAudit(store, request, 'POSITION_CONFIRMED', 'case', caseId, caseId, record.version, undefined, previous, record)
    addOutbox(store, 'case.position.confirmed', 'case', caseId, { tenant_id: record.tenantId, case_id: caseId, snapshot_id: record.snapshotId })
    const response = { confirmation, case: viewCase(store, record), snapshot: touched.after }
    saveIdempotent(store, context, request, token, 201, response)
    return reply.code(201).send(response)
  })
}
