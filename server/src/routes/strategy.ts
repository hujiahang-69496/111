import type { FastifyInstance } from 'fastify'
import { id, nowIso } from '../utils'
import { conflict, forbidden, notFound } from '../errors'
import { parse, strategyApprovalSchema } from '../validation'
import { addAudit, addOutbox, auth, ensureWritable, getCase } from '../context'
import { MemoryStore } from '../store'

const view = (r: import('../types').StrategyApprovalRecord) => ({ approval_id: r.id, case_id: r.caseId, plan_key: r.planKey, snapshot_id: r.snapshotId, status: r.status, requested_by: r.requestedBy, approved_by: r.approvedBy, note: r.note, version: r.version, created_at: r.createdAt, updated_at: r.updatedAt })
function canApprove(role: string) { return ['LEAD_LAWYER', 'ORG_ADMIN'].includes(role) }

export function registerStrategyRoutes(app: FastifyInstance, store: MemoryStore) {
  app.get('/v1/cases/:caseId/strategy-approvals', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    return { items: [...store.strategyApprovals.values()].filter(r => r.caseId === caseId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(view) }
  })
  app.post('/v1/cases/:caseId/strategy-approvals', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    if (!canApprove(auth(request).role)) throw forbidden('只有主办律师或组织管理员可以发起策略审批')
    const body = parse(strategyApprovalSchema, request.body)
    const snapshotId = body.snapshot_id ?? record.snapshotId
    if (snapshotId !== record.snapshotId) throw conflict('SNAPSHOT_STALE', '策略审批必须基于当前快照', { current_snapshot_id: record.snapshotId })
    const existing = [...store.strategyApprovals.values()].find(r => r.caseId === caseId && r.planKey === body.plan_key && r.snapshotId === snapshotId)
    if (existing) return reply.send(view(existing))
    const approval: import('../types').StrategyApprovalRecord = { id: id('approval'), tenantId: record.tenantId, caseId, planKey: body.plan_key, snapshotId, status: 'PENDING', requestedBy: auth(request).userId, note: body.note, version: 1, createdAt: nowIso(), updatedAt: nowIso() }
    store.strategyApprovals.set(approval.id, approval)
    addAudit(store, request, 'STRATEGY_APPROVAL_REQUESTED', 'strategy_approval', approval.id, caseId, approval.version, body.note)
    addOutbox(store, 'strategy.approval.requested', 'strategy_approval', approval.id, { tenant_id: record.tenantId, case_id: caseId, approval_id: approval.id, snapshot_id: snapshotId })
    return reply.code(201).send(view(approval))
  })
  app.post('/v1/cases/:caseId/strategy-approvals/:approvalId/approve', async (request, reply) => {
    const { caseId, approvalId } = request.params as { caseId: string; approvalId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    if (!canApprove(auth(request).role)) throw forbidden('只有主办律师或组织管理员可以批准策略')
    const approval = store.strategyApprovals.get(approvalId)
    if (!approval || approval.caseId !== caseId) throw notFound()
    if (approval.snapshotId !== record.snapshotId) throw conflict('SNAPSHOT_STALE', '审批快照已过期', { current_snapshot_id: record.snapshotId })
    const legal = [...store.legalReviews.values()].find(r => r.caseId === caseId && r.snapshotId === record.snapshotId && r.status === 'APPROVED')
    if (!legal) throw conflict('STRATEGY_APPROVAL_BLOCKED', '需要当前快照的法律复核')
    const staleFacts = [...store.facts.values()].some(f => f.caseId === caseId && f.review !== 'LAWYER_ACCEPTED')
    const openRisks = [...store.risks.values()].some(r => r.caseId === caseId && !r.acknowledged)
    if (staleFacts || openRisks) throw conflict('STRATEGY_APPROVAL_BLOCKED', '仍有未确认事实或未复核风险')
    approval.status = 'APPROVED'; approval.approvedBy = auth(request).userId; approval.note = String((request.body as { note?: string } | undefined)?.note ?? approval.note ?? ''); approval.version += 1; approval.updatedAt = nowIso()
    addAudit(store, request, 'STRATEGY_APPROVED', 'strategy_approval', approval.id, caseId, approval.version, approval.note)
    addOutbox(store, 'strategy.approved', 'strategy_approval', approval.id, { tenant_id: record.tenantId, case_id: caseId, approval_id: approval.id, snapshot_id: approval.snapshotId })
    return reply.send(view(approval))
  })
}
