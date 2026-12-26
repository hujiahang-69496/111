import type { FastifyInstance } from 'fastify'
import { id, nowIso } from '../utils'
import { conflict, forbidden, notFound } from '../errors'
import { parse, legalReviewSchema } from '../validation'
import { addAudit, addOutbox, auth, ensureWritable, getCase, touchCase } from '../context'
import { MemoryStore } from '../store'

const view = (r: import('../types').LegalReviewRecord) => ({ legal_review_id: r.id, case_id: r.caseId, reviewer_id: r.reviewerId, snapshot_id: r.snapshotId, status: r.status, rule_package_id: r.rulePackageId, source_policy: r.sourcePolicy, reasoning: r.reasoning, note: r.note, version: r.version, created_at: r.createdAt, updated_at: r.updatedAt })
function canReview(role: string) { return ['LEAD_LAWYER', 'LAWYER', 'ORG_ADMIN'].includes(role) }

export function registerLegalRoutes(app: FastifyInstance, store: MemoryStore) {
  app.get('/v1/cases/:caseId/legal-reviews', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    return { items: [...store.legalReviews.values()].filter(r => r.caseId === caseId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(view) }
  })
  app.post('/v1/cases/:caseId/legal-reviews', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    if (!canReview(auth(request).role)) throw forbidden('只有律师可以登记法律复核')
    const body = parse(legalReviewSchema, request.body)
    const snapshotId = body.snapshot_id ?? record.snapshotId
    if (snapshotId !== record.snapshotId) throw conflict('SNAPSHOT_STALE', '法律复核必须基于当前快照', { current_snapshot_id: record.snapshotId })
    const acceptedFacts = [...store.facts.values()].filter(f => f.caseId === caseId && f.review === 'LAWYER_ACCEPTED')
    if (!acceptedFacts.length) throw conflict('LEGAL_REVIEW_BLOCKED', '至少需要一条律师已确认事实')
    const existing = [...store.legalReviews.values()].find(r => r.caseId === caseId && r.snapshotId === snapshotId && r.status === 'APPROVED')
    if (existing) return reply.send(view(existing))
    const current = [...store.legalReviews.values()].filter(r => r.caseId === caseId).sort((a, b) => b.version - a.version)[0]
    const review: import('../types').LegalReviewRecord = { id: id('legal'), tenantId: record.tenantId, caseId, reviewerId: auth(request).userId, snapshotId, status: 'APPROVED', rulePackageId: body.rule_package_id, sourcePolicy: body.source_policy, reasoning: body.reasoning, note: body.note, version: (current?.version ?? 0) + 1, createdAt: nowIso(), updatedAt: nowIso() }
    store.legalReviews.set(review.id, review)
    touchCase(store, record, false)
    addAudit(store, request, 'LEGAL_REVIEW_APPROVED', 'legal_review', review.id, caseId, review.version, body.note)
    addOutbox(store, 'legal.review.approved', 'legal_review', review.id, { tenant_id: record.tenantId, case_id: caseId, legal_review_id: review.id, snapshot_id: snapshotId })
    return reply.code(201).send(view(review))
  })
  app.post('/v1/cases/:caseId/legal-reviews/:reviewId/reject', async (request, reply) => {
    const { caseId, reviewId } = request.params as { caseId: string; reviewId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    if (!canReview(auth(request).role)) throw forbidden()
    const review = store.legalReviews.get(reviewId)
    if (!review || review.caseId !== caseId) throw notFound()
    review.status = 'REJECTED'; review.version += 1; review.updatedAt = nowIso(); review.note = '复核退回'
    addAudit(store, request, 'LEGAL_REVIEW_REJECTED', 'legal_review', review.id, caseId, review.version, review.note)
    addOutbox(store, 'legal.review.rejected', 'legal_review', review.id, { tenant_id: record.tenantId, case_id: caseId, legal_review_id: review.id })
    return reply.send(view(review))
  })
}
