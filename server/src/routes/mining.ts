import type { FastifyInstance } from 'fastify'
import { id, nowIso } from '../utils'
import { badRequest, conflict, notFound } from '../errors'
import { parse, findingDispositionSchema, miningRunSchema } from '../validation'
import { addAudit, addOutbox, auth, ensureWritable, getCase, touchCase } from '../context'
import { createJob, jobView } from './sources'
import { MemoryStore } from '../store'
import type { AgentGrant } from '../types'
import { idempotencyKey, saveIdempotent, sendIdempotencyReplay } from '../idempotency'

export function registerMiningRoutes(app: FastifyInstance, store: MemoryStore) {
  app.post('/v1/cases/:caseId/mining-runs', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const body = parse(miningRunSchema, request.body)
    const context = auth(request)
    const token = idempotencyKey(request, context, store)
    const replay = sendIdempotencyReplay(reply, token)
    if (replay) return replay
    if (!record.clientPartyId || !record.role || !record.goal) throw conflict('PREFLIGHT_BLOCKED', '请先确认当事人、代理身份和分析目标')
    const available = [...store.sources.values()].filter(source => source.caseId === caseId && source.reviewStatus === 'APPROVED' && source.securityStatus === 'PASSED')
    const sourceIds = body.source_ids ?? available.map(source => source.id)
    if (!sourceIds.length) throw conflict('PREFLIGHT_BLOCKED', '至少需要一份已审核且可定位的材料')
    if (sourceIds.some(sourceId => !available.some(source => source.id === sourceId))) throw badRequest('INVALID_MINING_SCOPE', '挖掘范围包含未通过审核的材料')
    const runId = id('run')
    let grant: AgentGrant
    if (body.grant_id) {
      const existing = store.grants.get(body.grant_id)
      if (!existing || existing.tenantId !== record.tenantId || existing.caseId !== caseId) throw notFound()
      if (existing.status !== 'ACTIVE' || existing.revokedAt || Date.parse(existing.expiresAt) <= Date.now()) throw conflict('GRANT_NOT_USABLE', '指定的 Agent 授权已撤销或过期')
      if (existing.runId) throw conflict('GRANT_ALREADY_BOUND', '该 Agent 授权已绑定挖掘任务，请创建新的授权后再运行')
      if (sourceIds.some(sourceId => !existing.allowedSourceIds.includes(sourceId))) throw badRequest('INVALID_MINING_SCOPE', '挖掘范围超出指定授权的材料范围')
      existing.runId = runId
      grant = existing
    } else {
      grant = { id: id('grant'), tenantId: record.tenantId, caseId, agentId: 'mock-agent', status: 'ACTIVE', grantedBy: context.userId, purpose: body.purpose, allowedSourceIds: sourceIds, allowedTools: ['local-rule-engine', 'mock-agent'], toolPolicies: {}, sensitivityMax: 'T2', maxTokens: body.budget_policy?.max_tokens, usedTokens: 0, maxSeconds: body.budget_policy?.max_seconds, runId, expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(), createdAt: nowIso() }
      store.grants.set(grant.id, grant)
    }
    const job = createJob(store, record.tenantId, caseId, 'MINING_RUN', { tenant_id: record.tenantId, case_id: caseId, run_id: runId, source_ids: sourceIds, snapshot_id: record.snapshotId, grant_id: grant.id, purpose: body.purpose, tokens_estimate: 1000, request_id: request.headers['x-request-id'] ?? undefined, trace_id: request.headers['x-trace-id'] ?? undefined })
    addAudit(store, request, 'AGENT_GRANT_CREATED', 'agent_grant', grant.id, caseId, undefined, body.purpose)
    addOutbox(store, 'agent.grant.created', 'agent_grant', grant.id, { tenant_id: record.tenantId, case_id: caseId, grant_id: grant.id, agent_id: grant.agentId })
    addAudit(store, request, 'MINING_RUN_CREATED', 'mining_run', runId, caseId, record.version, body.purpose)
    addOutbox(store, 'mining.run.created', 'mining_run', runId, { tenant_id: record.tenantId, case_id: caseId, run_id: runId, snapshot_id: record.snapshotId })
    const response = { run_id: runId, job_id: job.id, status_url: `/v1/jobs/${job.id}`, snapshot_id: record.snapshotId, grant_id: grant.id, status: jobView(job) }
    saveIdempotent(store, context, request, token, 202, response)
    return reply.code(202).send(response)
  })

  app.get('/v1/cases/:caseId/mining-runs/:runId/findings', async request => {
    const { caseId, runId } = request.params as { caseId: string; runId: string }
    getCase(store, request, caseId)
    const items = [...store.findings.values()].filter(finding => finding.caseId === caseId && finding.runId === runId)
    return { items }
  })

  app.get('/v1/cases/:caseId/mining-runs/latest', async request => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    const job = [...store.jobs.values()]
      .filter(item => item.caseId === caseId && item.tenantId === record.tenantId && item.kind === 'MINING_RUN')
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
    if (!job) return { item: undefined }
    return { item: { ...jobView(job), run_id: job.payload.run_id, snapshot_id: job.payload.snapshot_id, grant_id: job.payload.grant_id, source_ids: job.payload.source_ids } }
  })

  app.post('/v1/cases/:caseId/findings/:findingId/disposition', async (request, reply) => {
    const { caseId, findingId } = request.params as { caseId: string; findingId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const finding = store.findings.get(findingId)
    if (!finding || finding.caseId !== caseId) throw notFound()
    const body = parse(findingDispositionSchema, request.body)
    finding.reviewStatus = body.disposition
    addAudit(store, request, 'FINDING_DISPOSITIONED', 'finding', finding.id, caseId, undefined, body.note)
    addOutbox(store, 'finding.dispositioned', 'finding', finding.id, { tenant_id: record.tenantId, case_id: caseId, finding_id: finding.id, disposition: body.disposition })
    touchCase(store, record, false)
    return reply.send(finding)
  })
}
