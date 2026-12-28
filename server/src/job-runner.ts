import { id, nowIso } from './utils'
import type { FindingRecord, JobRecord } from './types'
import { MemoryStore } from './store'
import { PgStore } from './pg-store'
import { AgentGrantDenied, assertGrantUsable } from './routes/agent-grants'
import { appendAudit } from './context'
import { buildAgentMaterials } from './agent-gateway'
import { getAgentProvider } from './agent-provider'

export type JobScheduler = (store: MemoryStore, jobId: string, delayMs: number) => void

let scheduler: JobScheduler = (store, jobId, delayMs) => {
  setTimeout(() => {
    if (store instanceof PgStore) {
      store.withTransaction(() => runJob(store, jobId)).catch(() => {})
    } else {
      runJob(store, jobId)
    }
  }, delayMs)
}

export function setJobScheduler(next: JobScheduler) {
  scheduler = next
}

export function enqueueJob(store: MemoryStore, jobId: string, delayMs = 10) {
  scheduler(store, jobId, delayMs)
}

export function reconcileJob(job: JobRecord) {
  if (job.status === 'RUNNING' && job.leaseUntil && Date.parse(job.leaseUntil) <= Date.now()) {
    job.status = job.attempts < job.maxAttempts ? 'PENDING' : 'FAILED'
    job.lastError ??= 'worker lease expired'
    job.leaseUntil = undefined
    job.updatedAt = nowIso()
  }
}

export function claimNextJob(store: MemoryStore): JobRecord | undefined {
  const now = Date.now()
  for (const job of store.jobs.values()) {
    reconcileJob(job)
    if (job.status === 'PENDING' && (!job.leaseUntil || Date.parse(job.leaseUntil) <= now)) {
      job.status = 'RUNNING'
      job.attempts += 1
      job.leaseUntil = new Date(now + 30_000).toISOString()
      job.updatedAt = nowIso()
      return job
    }
  }
  return undefined
}

export function runJob(store: MemoryStore, jobId: string) {
  const job = store.jobs.get(jobId)
  if (!job || ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(job.status)) return
  const startedAt = Date.now()
  job.payload.started_at = new Date(startedAt).toISOString()
  job.attempts += 1
  job.status = 'RUNNING'
  job.leaseUntil = new Date(Date.now() + 30_000).toISOString()
  job.updatedAt = nowIso()
  try {
    if (job.kind === 'SOURCE_PROCESSING') {
      const source = store.sources.get(String(job.payload.source_id))
      if (!source || source.tenantId !== job.tenantId || source.caseId !== job.caseId) throw new Error('source scope mismatch')
      // 当前服务只对已经是纯文本载荷的 TXT/PDF_TEXT 做确定性解析。
      // DOCX、图片、音视频和未知格式没有接入真实解析引擎时必须进入人工复核，
      // 不能把“未解析”伪装成 SUCCEEDED 继续流入挖掘链路。
      const manualReview = !['TXT', 'PDF_TEXT'].includes(source.sourceType)
      source.securityStatus = 'PASSED'
      source.reviewStatus = 'REVIEW_REQUIRED'
      source.parseStatus = manualReview ? 'MANUAL_REVIEW' : 'SUCCEEDED'
      source.locatorSummary ??= manualReview ? `${source.sourceType} 材料待人工解析与定位` : '正文待律师复核'
      source.quote ??= manualReview ? undefined : '文本已解析，等待律师确认引用。'
      source.updatedAt = nowIso()
    }
    if (job.kind === 'MINING_RUN') {
      const caseRecord = job.caseId ? store.cases.get(job.caseId) : undefined
      if (!caseRecord || caseRecord.tenantId !== job.tenantId) throw new Error('case scope mismatch')
      if (String(job.payload.snapshot_id ?? '') !== caseRecord.snapshotId) throw new AgentGrantDenied('SNAPSHOT_STALE')
      const grant = assertGrantUsable(store, job, 'mock-agent')
      const materials = buildAgentMaterials(store, job, grant)
      const provider = getAgentProvider(grant.agentId)
      if (!provider) throw new AgentGrantDenied('AGENT_PROVIDER_NOT_FOUND')
      const result = provider.run({ agentId: grant.agentId, purpose: String(job.payload.purpose ?? ''), materials })
      job.payload.provider_id = provider.id
      job.payload.tokens_used = Math.max(1, Number(job.payload.tokens_estimate ?? 1000))
      const sourceIds = materials.map(material => material.source_id)
      const finding: FindingRecord = {
        id: id('finding'), tenantId: job.tenantId, caseId: caseRecord.id, runId: String(job.payload.run_id), category: result.category,
        title: result.title, reasoningSummary: result.reasoningSummary,
        sourceIds, factIds: [...store.facts.values()].filter(fact => fact.caseId === caseRecord.id).map(fact => fact.id), reviewStatus: 'UNREVIEWED', snapshotId: caseRecord.snapshotId, createdAt: nowIso(),
      }
      store.findings.set(finding.id, finding)
      caseRecord.updatedAt = nowIso()
      grant.lastCheckedAt = nowIso()
    }
    job.status = 'SUCCEEDED'
    job.payload.completed_at = nowIso()
    job.payload.duration_ms = Date.now() - startedAt
    job.leaseUntil = undefined
    job.updatedAt = nowIso()
    store.outbox.push({
      id: id('outbox'), tenantId: job.tenantId, topic: 'job.succeeded', aggregateType: 'job', aggregateId: job.id,
      payload: { tenant_id: job.tenantId, job_id: job.id, kind: job.kind }, createdAt: nowIso(),
    })
  } catch (error) {
    job.lastError = error instanceof Error ? error.message : 'job failed'
    job.payload.completed_at = nowIso()
    job.payload.duration_ms = Date.now() - startedAt
    const denied = error instanceof AgentGrantDenied
    job.status = denied ? 'CANCELLED' : (job.attempts < job.maxAttempts ? 'PENDING' : 'FAILED')
    job.leaseUntil = undefined
    job.updatedAt = nowIso()
    store.outbox.push({
      id: id('outbox'), tenantId: job.tenantId, topic: denied ? 'agent.denied' : 'job.failed', aggregateType: 'job', aggregateId: job.id,
      payload: { tenant_id: job.tenantId, job_id: job.id, kind: job.kind, error: job.lastError, grant_id: job.payload.grant_id, reason: denied && error instanceof AgentGrantDenied ? error.reason : undefined }, createdAt: nowIso(),
    })
    if (denied) {
      const grant = store.grants.get(String(job.payload.grant_id ?? ''))
      if (grant) appendAudit(store, {
        id: id('audit'), tenantId: job.tenantId, actorId: grant.grantedBy, caseId: job.caseId,
        resourceType: 'agent_grant', resourceId: grant.id, action: 'AGENT_DENIED', reason: error instanceof AgentGrantDenied ? error.reason : undefined,
        requestId: String(job.payload.request_id ?? `job_${job.id}`), traceId: String(job.payload.trace_id ?? `job_${job.id}`), occurredAt: nowIso(),
      })
    }
    if (job.status === 'PENDING') enqueueJob(store, job.id, Math.min(1000 * 2 ** (job.attempts - 1), 10_000))
  }
}
