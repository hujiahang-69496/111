import type { FastifyInstance } from 'fastify'
import { id, nowIso, sha256 } from '../utils'
import { conflict, forbidden, notFound } from '../errors'
import { parse, confirmationSchema, documentPublishSchema, documentSchema } from '../validation'
import { addAudit, addOutbox, auth, ensureWritable, getCase } from '../context'
import { MemoryStore } from '../store'

const view = (d: import('../types').DocumentRecord) => ({ document_id: d.id, case_id: d.caseId, kind: d.kind, title: d.title, status: d.status, snapshot_id: d.snapshotId, content: d.content, content_hash: d.contentHash, created_by: d.createdBy, published_at: d.publishedAt, version: d.version, created_at: d.createdAt, updated_at: d.updatedAt })
function canWrite(role: string) { return ['LEAD_LAWYER', 'LAWYER', 'CASE_ADMIN', 'ORG_ADMIN'].includes(role) }
export function registerDocumentRoutes(app: FastifyInstance, store: MemoryStore) {
  app.post('/v1/cases/:caseId/confirmations', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    const body = parse(confirmationSchema, request.body)
    const token = id('confirm')
    const confirmation: import('../types').ConfirmationTokenRecord = { token, tenantId: record.tenantId, caseId, userId: auth(request).userId, action: body.action, resourceId: body.resource_id, expiresAt: new Date(Date.now() + body.expires_in_seconds * 1000).toISOString(), createdAt: nowIso() }
    store.confirmations.set(token, confirmation)
    addAudit(store, request, 'CONFIRMATION_ISSUED', 'confirmation', token, caseId, undefined, body.action)
    return reply.code(201).send({ confirmation_token: token, action: body.action, resource_id: body.resource_id, expires_at: confirmation.expiresAt })
  })
  app.get('/v1/cases/:caseId/documents', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    return { items: [...store.documents.values()].filter(d => d.caseId === caseId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(view) }
  })
  app.post('/v1/cases/:caseId/documents', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    if (!canWrite(auth(request).role)) throw forbidden()
    const body = parse(documentSchema, request.body)
    const snapshotId = body.snapshot_id ?? record.snapshotId
    if (snapshotId !== record.snapshotId) throw conflict('SNAPSHOT_STALE', '文书必须基于当前快照')
    const doc: import('../types').DocumentRecord = { id: id('doc'), tenantId: record.tenantId, caseId, kind: body.kind, title: body.title, status: 'DRAFT', snapshotId, content: body.content, contentHash: sha256(body.content), createdBy: auth(request).userId, version: 1, createdAt: nowIso(), updatedAt: nowIso() }
    store.documents.set(doc.id, doc)
    addAudit(store, request, 'DOCUMENT_CREATED', 'document', doc.id, caseId, doc.version, doc.title)
    addOutbox(store, 'document.created', 'document', doc.id, { tenant_id: record.tenantId, case_id: caseId, document_id: doc.id, snapshot_id: snapshotId })
    return reply.code(201).send(view(doc))
  })
  app.post('/v1/cases/:caseId/documents/:documentId/publish', async (request, reply) => {
    const { caseId, documentId } = request.params as { caseId: string; documentId: string }
    const record = getCase(store, request, caseId)
    if (!canWrite(auth(request).role)) throw forbidden()
    const doc = store.documents.get(documentId)
    if (!doc || doc.caseId !== caseId) throw notFound()
    const body = parse(documentPublishSchema, request.body)
    const confirmation = store.confirmations.get(body.confirmation_token)
    if (!confirmation || confirmation.tenantId !== record.tenantId || confirmation.userId !== auth(request).userId || confirmation.caseId !== caseId || confirmation.action !== 'DOCUMENT_PUBLISH' || confirmation.resourceId !== documentId || confirmation.usedAt || Date.parse(confirmation.expiresAt) <= Date.now()) throw conflict('CONFIRMATION_REQUIRED', '需要有效且未使用的文书发布二次确认令牌')
    if (doc.snapshotId !== record.snapshotId) throw conflict('SNAPSHOT_STALE', '文书快照已过期')
    if (doc.status === 'PUBLISHED') return reply.send(view(doc))
    const approval = [...store.strategyApprovals.values()].find(a => a.caseId === caseId && a.snapshotId === record.snapshotId && a.status === 'APPROVED')
    if (!approval) throw conflict('DOCUMENT_PUBLISH_BLOCKED', '正式发布前需要当前快照的策略审批')
    confirmation.usedAt = nowIso()
    doc.status = 'PUBLISHED'; doc.publishedAt = nowIso(); doc.version += 1; doc.updatedAt = nowIso()
    addAudit(store, request, 'DOCUMENT_PUBLISHED', 'document', doc.id, caseId, doc.version, body.note)
    addOutbox(store, 'document.published', 'document', doc.id, { tenant_id: record.tenantId, case_id: caseId, document_id: doc.id, content_hash: doc.contentHash })
    return reply.send(view(doc))
  })
  app.post('/v1/cases/:caseId/documents/:documentId/revoke', async (request, reply) => {
    const { caseId, documentId } = request.params as { caseId: string; documentId: string }
    const record = getCase(store, request, caseId)
    if (!canWrite(auth(request).role)) throw forbidden()
    const doc = store.documents.get(documentId)
    if (!doc || doc.caseId !== caseId) throw notFound()
    if (doc.status !== 'PUBLISHED') return reply.send(view(doc))
    const confirmation = store.confirmations.get(String((request.body as { confirmation_token?: string } | undefined)?.confirmation_token ?? ''))
    if (!confirmation || confirmation.tenantId !== record.tenantId || confirmation.userId !== auth(request).userId || confirmation.caseId !== caseId || confirmation.action !== 'DOCUMENT_REVOKE' || confirmation.resourceId !== documentId || confirmation.usedAt || Date.parse(confirmation.expiresAt) <= Date.now()) throw conflict('CONFIRMATION_REQUIRED', '需要有效的文书撤回二次确认令牌')
    confirmation.usedAt = nowIso()
    doc.status = 'REVOKED'; doc.version += 1; doc.updatedAt = nowIso()
    addAudit(store, request, 'DOCUMENT_REVOKED', 'document', doc.id, caseId, doc.version, '撤回发布文书')
    addOutbox(store, 'document.revoked', 'document', doc.id, { tenant_id: record.tenantId, case_id: caseId, document_id: doc.id })
    return reply.send(view(doc))
  })
}
