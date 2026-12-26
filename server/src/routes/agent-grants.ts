import type { FastifyInstance } from 'fastify'
import { id, nowIso } from '../utils'
import { badRequest, conflict, forbidden, notFound } from '../errors'
import { parse, agentGrantSchema } from '../validation'
import { addAudit, addOutbox, auth, ensureWritable, getCase } from '../context'
import { MemoryStore } from '../store'
import type { AgentGrant, JobRecord } from '../types'
import { idempotencyKey, saveIdempotent, sendIdempotencyReplay } from '../idempotency'

export class AgentGrantDenied extends Error {
  readonly reason: string
  constructor(reason: string) {
    super(`agent grant denied: ${reason}`)
    this.name = 'AgentGrantDenied'
    this.reason = reason
  }
}

export function grantView(grant: AgentGrant) {
  return {
    grant_id: grant.id, case_id: grant.caseId, agent_id: grant.agentId, status: grant.status,
    granted_by: grant.grantedBy, purpose: grant.purpose, allowed_source_ids: grant.allowedSourceIds,
    allowed_tools: grant.allowedTools, tool_policies: grant.toolPolicies, sensitivity_max: grant.sensitivityMax,
    max_tokens: grant.maxTokens, used_tokens: grant.usedTokens, max_seconds: grant.maxSeconds, run_id: grant.runId,
    expires_at: grant.expiresAt, revoked_at: grant.revokedAt, last_checked_at: grant.lastCheckedAt, created_at: grant.createdAt,
  }
}

function canManageGrant(request: Parameters<typeof auth>[0]) {
  return ['LEAD_LAWYER', 'ORG_ADMIN'].includes(auth(request).role)
}

export function assertGrantUsable(store: MemoryStore, job: JobRecord, tool = 'mock-agent') {
  const grantId = String(job.payload.grant_id ?? '')
  const grant = store.grants.get(grantId)
  if (!grant) throw new AgentGrantDenied('GRANT_NOT_FOUND')
  if (grant.tenantId !== job.tenantId || grant.caseId !== job.caseId) throw new AgentGrantDenied('SCOPE_MISMATCH')
  if (grant.status !== 'ACTIVE' || grant.revokedAt) throw new AgentGrantDenied('GRANT_REVOKED')
  if (Date.parse(grant.expiresAt) <= Date.now()) {
    grant.status = 'EXPIRED'
    throw new AgentGrantDenied('GRANT_EXPIRED')
  }
  if (!grant.allowedTools.includes(tool)) throw new AgentGrantDenied('TOOL_NOT_ALLOWED')
  const sourceIds = Array.isArray(job.payload.source_ids) ? job.payload.source_ids.map(String) : []
  if (sourceIds.some(sourceId => !grant.allowedSourceIds.includes(sourceId))) throw new AgentGrantDenied('SOURCE_NOT_ALLOWED')
  for (const sourceId of sourceIds) {
    const source = store.sources.get(sourceId)
    if (!source || source.tenantId !== job.tenantId || source.caseId !== job.caseId) throw new AgentGrantDenied('SOURCE_SCOPE_MISMATCH')
    const rank: Record<string, number> = { T1: 1, T2: 2, T3: 3, T4: 4 }
    if ((rank[source.sensitivity ?? 'T2'] ?? 2) > (rank[grant.sensitivityMax] ?? 2)) throw new AgentGrantDenied('SENSITIVITY_NOT_ALLOWED')
  }
  const estimate = Math.max(1, Number(job.payload.tokens_estimate ?? 1000))
  if (grant.maxTokens !== undefined && grant.usedTokens + estimate > grant.maxTokens) throw new AgentGrantDenied('TOKEN_BUDGET_EXCEEDED')
  if (!job.payload.tokens_charged) {
    grant.usedTokens += estimate
    job.payload.tokens_charged = true
  }
  if (grant.runId && String(job.payload.run_id ?? '') !== grant.runId) throw new AgentGrantDenied('RUN_MISMATCH')
  grant.lastCheckedAt = nowIso()
  return grant
}

export function registerAgentGrantRoutes(app: FastifyInstance, store: MemoryStore) {
  app.post('/v1/cases/:caseId/agent-grants', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    if (!canManageGrant(request)) throw forbidden('只有主办律师或组织管理员可以创建 Agent 授权')
    const body = parse(agentGrantSchema, request.body)
    for (const sourceId of body.source_ids) {
      const source = store.sources.get(sourceId)
      if (!source || source.tenantId !== record.tenantId || source.caseId !== caseId) throw badRequest('INVALID_GRANT_SOURCE', '授权材料不属于当前案件', { source_id: sourceId })
      if (source.reviewStatus !== 'APPROVED' || source.securityStatus !== 'PASSED') throw conflict('SOURCE_NOT_READY', '授权材料必须已审核且安全检查通过', { source_id: sourceId })
    }
    const context = auth(request)
    const token = idempotencyKey(request, context, store)
    const replay = sendIdempotencyReplay(reply, token)
    if (replay) return replay
    const grant: AgentGrant = {
      id: id('grant'), tenantId: record.tenantId, caseId, agentId: body.agent_id, status: 'ACTIVE', grantedBy: context.userId,
      purpose: body.purpose, allowedSourceIds: body.source_ids, allowedTools: body.allowed_tools, toolPolicies: body.tool_policies,
      sensitivityMax: body.sensitivity_max, maxTokens: body.budget_policy?.max_tokens, maxSeconds: body.budget_policy?.max_seconds,
      expiresAt: new Date(Date.now() + body.expires_in_seconds * 1000).toISOString(), usedTokens: 0, createdAt: nowIso(),
    }
    store.grants.set(grant.id, grant)
    const response = grantView(grant)
    saveIdempotent(store, context, request, token, 201, response)
    addAudit(store, request, 'AGENT_GRANT_CREATED', 'agent_grant', grant.id, caseId, undefined, body.purpose)
    addOutbox(store, 'agent.grant.created', 'agent_grant', grant.id, { tenant_id: record.tenantId, case_id: caseId, grant_id: grant.id, agent_id: grant.agentId })
    return reply.code(201).send(response)
  })

  app.get('/v1/cases/:caseId/agent-grants', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    const items = [...store.grants.values()].filter(grant => grant.caseId === caseId).map(grant => {
      if (grant.status === 'ACTIVE' && Date.parse(grant.expiresAt) <= Date.now()) grant.status = 'EXPIRED'
      return grantView(grant)
    })
    return { items }
  })

  app.post('/v1/cases/:caseId/agent-grants/:grantId/revoke', async (request, reply) => {
    const { caseId, grantId } = request.params as { caseId: string; grantId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    if (!canManageGrant(request)) throw forbidden('只有主办律师或组织管理员可以撤销 Agent 授权')
    const grant = store.grants.get(grantId)
    if (!grant || grant.caseId !== caseId || grant.tenantId !== record.tenantId) throw notFound()
    if (grant.revokedAt || grant.status === 'REVOKED') return reply.send(grantView(grant))
    grant.revokedAt = nowIso()
    grant.status = 'REVOKED'
    addAudit(store, request, 'AGENT_GRANT_REVOKED', 'agent_grant', grant.id, caseId, undefined, '手动撤销')
    addOutbox(store, 'agent.grant.revoked', 'agent_grant', grant.id, { tenant_id: record.tenantId, case_id: caseId, grant_id: grant.id })
    for (const job of store.jobs.values()) {
      if (job.tenantId === record.tenantId && job.caseId === caseId && String(job.payload.grant_id ?? '') === grant.id && ['PENDING', 'PREFLIGHT', 'RUNNING'].includes(job.status)) {
        job.status = 'CANCELLED'
        job.lastError = 'agent grant revoked'
        job.updatedAt = nowIso()
        addAudit(store, request, 'AGENT_DENIED', 'agent_grant', grant.id, caseId, undefined, 'GRANT_REVOKED', { job_id: job.id }, { job_id: job.id, status: job.status })
        addOutbox(store, 'agent.denied', 'job', job.id, { tenant_id: record.tenantId, case_id: caseId, job_id: job.id, grant_id: grant.id, reason: 'GRANT_REVOKED' })
      }
    }
    return reply.send(grantView(grant))
  })
}
