import type { FastifyRequest } from 'fastify'
import type { CaseRecord, AuthContext, User } from './types'
import { notFound, forbidden, preconditionFailed } from './errors'
import { MemoryStore } from './store'
import { id, nowIso, sha256, parseIfMatch } from './utils'

export function auth(request: FastifyRequest): AuthContext {
  return request.user
}

export function user(store: MemoryStore, request: FastifyRequest): User {
  const current = store.users.get(auth(request).userId)
  if (!current || !current.active) throw forbidden('用户已停用')
  return current
}

export function getCase(store: MemoryStore, request: FastifyRequest, caseId: string, options: { allowClient?: boolean } = {}): CaseRecord {
  const record = store.cases.get(caseId)
  if (!record || record.tenantId !== auth(request).tenantId) throw notFound()
  const allowed = canAccessCase(store, request, record, options.allowClient === true)
  if (!allowed) throw notFound()
  return record
}

export function canAccessCase(store: MemoryStore, request: FastifyRequest, record: CaseRecord, includeClient = true) {
  const current = store.users.get(auth(request).userId)
  return record.tenantId === auth(request).tenantId && (record.ownerId === auth(request).userId || record.memberIds.includes(auth(request).userId) || auth(request).role === 'ORG_ADMIN' || (includeClient && auth(request).role === 'CLIENT' && Boolean(current?.clientCaseIds?.includes(record.id))))
}

export function ensureWritable(record: CaseRecord) {
  if (record.state === 'CLOSED' || record.state === 'ARCHIVED') throw forbidden('案件当前只读')
}

export function expectedVersion(request: FastifyRequest, actual: number) {
  const raw = request.headers['if-match']
  const value = Array.isArray(raw) ? raw[0] : raw
  const expected = parseIfMatch(value)
  if (expected === undefined || expected !== actual) throw preconditionFailed('对象已被更新，请刷新后重试', { current_version: actual })
  return expected
}

export function touchCase(store: MemoryStore, record: CaseRecord, snapshotChanged = true) {
  const before = { version: record.version, snapshotVersion: record.snapshotVersion }
  record.version += 1
  record.updatedAt = nowIso()
  if (snapshotChanged) {
    record.snapshotVersion += 1
    record.snapshotId = `snap_${record.id}_${record.snapshotVersion}`
  }
  return { before, after: { version: record.version, snapshotVersion: record.snapshotVersion } }
}

export function addAudit(store: MemoryStore, request: FastifyRequest, action: string, resourceType: string, resourceId: string | undefined, caseId: string | undefined, resourceVersion: number | undefined, reason?: string, before?: unknown, after?: unknown) {
  const requestId = String(request.headers['x-request-id'] || `req_${id('local')}`)
  const trace = String(request.headers['x-trace-id'] || `trace_${id('local')}`)
  appendAudit(store, {
    id: id('audit'), tenantId: auth(request).tenantId, actorId: auth(request).userId, caseId, resourceType, resourceId,
    resourceVersion, action, reason, requestId, traceId: trace, occurredAt: nowIso(),
    beforeHash: before === undefined ? undefined : sha256(before), afterHash: after === undefined ? undefined : sha256(after),
  })
}

export function appendAudit(store: MemoryStore, event: import('./types').AuditEvent) {
  const previous = [...store.audits].reverse().find(item => item.tenantId === event.tenantId)
  const chained = { ...event, previousHash: previous?.chainHash }
  const complete = { ...chained, chainHash: sha256(chained) }
  store.audits.push(complete)
  return complete
}

export function addOutbox(store: MemoryStore, topic: string, aggregateType: string, aggregateId: string, payload: Record<string, unknown>) {
  const event = { id: id('outbox'), tenantId: payload.tenant_id as string, topic, aggregateType, aggregateId, payload, createdAt: nowIso() }
  store.outbox.push(event)
  return event
}

export function validateTenantId(request: FastifyRequest, value: string) {
  if (value !== auth(request).tenantId) throw notFound()
}
