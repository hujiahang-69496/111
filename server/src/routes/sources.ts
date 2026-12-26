import type { FastifyInstance, FastifyRequest } from 'fastify'
import { id, nowIso } from '../utils'
import { badRequest, conflict, forbidden, notFound, payloadTooLarge } from '../errors'
import { parse, completeUploadSchema, correctionSchema, createUploadSchema, sourceReviewSchema, uploadPartSchema, sourceExternalShareSchema } from '../validation'
import { addAudit, addOutbox, auth, ensureWritable, expectedVersion, getCase, touchCase } from '../context'
import { idempotencyKey, saveIdempotent, sendIdempotencyReplay } from '../idempotency'
import { ensureSourceTransition } from '../state'
import type { JobRecord, SourceRecord, UploadSession } from '../types'
import { MemoryStore } from '../store'
import { enqueueJob, reconcileJob } from '../job-runner'
import { tenantObjectKey } from '../storage-security'
import { objectStorage, storageEncryptionKeyId } from '../s3'
import { createHash } from 'node:crypto'

function sourceView(source: SourceRecord) {
  return {
    source_id: source.id, case_id: source.caseId, original_filename: source.originalFilename, sha256: source.sha256, bytes: source.bytes,
    source_type: source.sourceType, submitter_id: source.submitterId, category: source.category, formed_at: source.formedAt,
    carrier: source.carrier, locator_summary: source.locatorSummary, quote: source.quote, parse_status: source.parseStatus,
    review_status: source.reviewStatus, security_status: source.securityStatus, version: source.version,
    previous_version_id: source.previousVersionId, superseded_by: source.supersededBy, correction_text: source.correctionText,
    correction_locator: source.correctionLocator, review_reason: source.reviewReason, object_key: source.objectKey, encryption_key_id: source.encryptionKeyId, sensitivity: source.sensitivity ?? 'T2', external_share_disabled: source.externalShareDisabled !== false, created_at: source.createdAt, updated_at: source.updatedAt,
  }
}

export function jobView(job: JobRecord) {
  return { job_id: job.id, kind: job.kind, status: job.status, attempts: job.attempts, last_error: job.lastError, created_at: job.createdAt, updated_at: job.updatedAt }
}

export function createJob(store: MemoryStore, tenantId: string, caseId: string, kind: string, payload: Record<string, unknown>): JobRecord {
  const job: JobRecord = { id: id('job'), tenantId, caseId, kind, status: 'PENDING', attempts: 0, maxAttempts: 3, payload, createdAt: nowIso(), updatedAt: nowIso() }
  store.jobs.set(job.id, job)
  store.outbox.push({ id: id('outbox'), tenantId, topic: 'job.requested', aggregateType: 'job', aggregateId: job.id, payload: { tenant_id: tenantId, job_id: job.id, case_id: caseId, kind }, createdAt: nowIso() })
  enqueueJob(store, job.id)
  return job
}

function getUpload(store: MemoryStore, request: FastifyRequest, uploadId: string) {
  const upload = store.uploads.get(uploadId)
  if (!upload) throw notFound()
  const source = store.sources.get(upload.sourceId)
  if (!source) throw notFound()
  if (upload.status === 'OPEN' && Date.parse(upload.expiresAt) <= Date.now()) upload.status = 'EXPIRED'
  getCase(store, request, upload.caseId)
  return { upload, source }
}

export function registerSourceRoutes(app: FastifyInstance, store: MemoryStore) {
  app.post('/v1/cases/:caseId/uploads', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const body = parse(createUploadSchema, request.body)
    const context = auth(request)
    const tenantBytes = [...store.sources.values()].filter(source => source.tenantId === context.tenantId).reduce((total, source) => total + source.bytes, 0)
    const quotaBytes = 1_000_000_000
    if (tenantBytes + body.bytes > quotaBytes) throw payloadTooLarge('TENANT_STORAGE_QUOTA_EXCEEDED', '当前租户材料存储配额不足', { quota_bytes: quotaBytes, used_bytes: tenantBytes, requested_bytes: body.bytes })
    const token = idempotencyKey(request, context, store)
    const replay = sendIdempotencyReplay(reply, token)
    if (replay) return replay
    const sourceId = id('source')
    const source: SourceRecord = {
      id: sourceId, tenantId: context.tenantId, caseId, originalFilename: body.filename, bytes: body.bytes, sourceType: body.source_type,
      submitterId: context.userId, category: body.category, carrier: body.carrier, formedAt: body.formed_at,
      objectKey: tenantObjectKey(context.tenantId, caseId, sourceId), encryptionKeyId: storageEncryptionKeyId(context.tenantId), sensitivity: body.sensitivity, externalShareDisabled: true,
      parseStatus: 'PENDING', reviewStatus: 'SUBMITTED', securityStatus: 'PENDING', version: 1, createdAt: nowIso(), updatedAt: nowIso(),
    }
    let storageUploadId: string | undefined
    if (objectStorage.enabled) storageUploadId = await objectStorage.createMultipart(source.objectKey!, `${body.source_type.toLowerCase()}/binary`)
    const upload: UploadSession = {
      id: id('upload'), tenantId: context.tenantId, caseId, sourceId: source.id, filename: body.filename, expectedBytes: body.bytes,
      partSize: 5 * 1024 * 1024, status: 'OPEN', parts: new Map(), storageUploadId, expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(), createdAt: nowIso(),
    }
    store.sources.set(source.id, source)
    store.uploads.set(upload.id, upload)
    const response = { upload_id: upload.id, source_id: source.id, part_size: upload.partSize, expires_at: upload.expiresAt, source: sourceView(source) }
    saveIdempotent(store, context, request, token, 201, response)
    addAudit(store, request, 'UPLOAD_CREATED', 'upload', upload.id, caseId, undefined)
    return reply.code(201).send(response)
  })

  app.put('/v1/uploads/:uploadId/parts/:partNo', async (request, reply) => {
    const { uploadId, partNo } = request.params as { uploadId: string; partNo: string }
    const { upload, source } = getUpload(store, request, uploadId)
    if (upload.status !== 'OPEN') throw conflict('UPLOAD_NOT_OPEN', '上传会话已关闭')
    const number = Number(partNo)
    if (!Number.isInteger(number) || number < 1) throw badRequest('INVALID_PART', '分片编号必须从 1 开始')
    const binaryBody = Buffer.isBuffer(request.body) ? request.body : undefined
    if (objectStorage.enabled && !binaryBody) throw badRequest('BINARY_PART_REQUIRED', '已配置对象存储时必须使用 application/octet-stream 上传真实分片')
    const body = binaryBody
      ? { bytes: binaryBody.byteLength, sha256: String(request.headers['x-part-sha256'] ?? '') }
      : parse(uploadPartSchema, request.body)
    if (binaryBody) {
      if (!/^[a-f0-9]{64}$/i.test(body.sha256)) throw badRequest('PART_HASH_REQUIRED', '二进制分片必须提供 x-part-sha256')
      const calculated = createHash('sha256').update(binaryBody).digest('hex')
      if (calculated.toLowerCase() !== body.sha256.toLowerCase()) throw badRequest('PART_HASH_MISMATCH', '分片 SHA-256 校验失败', { expected_sha256: body.sha256, calculated_sha256: calculated })
    }
    const expectedPartCount = Math.ceil(upload.expectedBytes / upload.partSize)
    if (number > expectedPartCount) throw badRequest('INVALID_PART', '分片编号超出文件范围')
    const isLastPart = number === expectedPartCount
    const expectedLastBytes = upload.expectedBytes - upload.partSize * (expectedPartCount - 1)
    const maxBytes = isLastPart ? expectedLastBytes : upload.partSize
    if (body.bytes !== maxBytes) throw badRequest('PART_SIZE_MISMATCH', '分片大小与会话预期不一致', { expected_bytes: maxBytes, received_bytes: body.bytes, part_no: number })
    const previous = upload.parts.get(number)
    if (previous && (previous.bytes !== body.bytes || previous.sha256.toLowerCase() !== body.sha256.toLowerCase())) throw conflict('PART_CONFLICT', '同一分片已登记为不同内容')
    const etag = binaryBody && upload.storageUploadId
      ? await objectStorage.uploadPart(source.objectKey!, upload.storageUploadId, number, binaryBody, body.sha256)
      : undefined
    upload.parts.set(number, { bytes: body.bytes, sha256: body.sha256, etag })
    addAudit(store, request, 'UPLOAD_PART_WRITTEN', 'upload', upload.id, upload.caseId, undefined)
    return reply.send({ upload_id: upload.id, part_no: number, received_bytes: body.bytes, parts: [...upload.parts.keys()].sort((a, b) => a - b) })
  })

  app.post('/v1/uploads/:uploadId/complete', async (request, reply) => {
    const { uploadId } = request.params as { uploadId: string }
    const { upload, source } = getUpload(store, request, uploadId)
    if (upload.status !== 'OPEN') throw conflict('UPLOAD_NOT_OPEN', '上传会话已关闭')
    const body = parse(completeUploadSchema, request.body)
    const expectedPartCount = Math.ceil(upload.expectedBytes / upload.partSize)
    const missingParts = Array.from({ length: expectedPartCount }, (_, index) => index + 1).filter(partNo => !upload.parts.has(partNo))
    if (missingParts.length) throw badRequest('UPLOAD_PARTS_MISSING', '上传仍缺少分片', { missing_parts: missingParts })
    const total = [...upload.parts.values()].reduce((sum, part) => sum + part.bytes, 0)
    if (total !== upload.expectedBytes || body.total_bytes !== upload.expectedBytes) throw badRequest('UPLOAD_SIZE_MISMATCH', '上传文件大小与会话预期不一致', { expected_bytes: upload.expectedBytes, received_bytes: total })
    if (upload.storageUploadId) {
      const parts = [...upload.parts.entries()]
        .map(([partNumber, part]) => ({ partNumber, etag: part.etag }))
        .filter((part): part is { partNumber: number; etag: string } => Boolean(part.etag))
      if (parts.length !== expectedPartCount) throw badRequest('UPLOAD_CONTENT_MISSING', '对象存储中仍缺少真实分片内容')
      await objectStorage.completeMultipart(source.objectKey!, upload.storageUploadId, parts)
    }
    upload.status = 'COMPLETED'
    source.sha256 = body.sha256
    source.reviewStatus = 'SECURITY_CHECK'
    source.securityStatus = 'PENDING'
    source.updatedAt = nowIso()
    const job = createJob(store, upload.tenantId, upload.caseId, 'SOURCE_PROCESSING', { tenant_id: upload.tenantId, case_id: upload.caseId, source_id: source.id })
    addAudit(store, request, 'UPLOAD_COMPLETED', 'upload', upload.id, upload.caseId, undefined)
    return reply.code(202).send({ upload_id: upload.id, source_id: source.id, job_id: job.id, status_url: `/v1/jobs/${job.id}`, source: sourceView(source) })
  })

  app.get('/v1/cases/:caseId/sources', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId)
    return { items: [...store.sources.values()].filter(source => source.caseId === caseId).map(sourceView) }
  })

  app.get('/v1/cases/:caseId/sources/:sourceId', async request => {
    const { caseId, sourceId } = request.params as { caseId: string; sourceId: string }
    getCase(store, request, caseId)
    const source = store.sources.get(sourceId)
    if (!source || source.caseId !== caseId) throw notFound()
    return sourceView(source)
  })

  app.get('/v1/cases/:caseId/sources/:sourceId/download', async request => {
    const { caseId, sourceId } = request.params as { caseId: string; sourceId: string }
    getCase(store, request, caseId)
    const source = store.sources.get(sourceId)
    if (!source || source.caseId !== caseId) throw notFound()
    if (!objectStorage.enabled || !source.objectKey) throw conflict('OBJECT_STORAGE_NOT_CONFIGURED', '当前服务未配置对象存储')
    if (source.securityStatus !== 'PASSED' || source.reviewStatus !== 'APPROVED') throw conflict('SOURCE_NOT_READY', '材料尚未通过安全检查和律师审核，暂不可访问原件')
    if ((source.sensitivity ?? 'T2') === 'T4' && !['LEAD_LAWYER', 'ORG_ADMIN'].includes(auth(request).role)) throw forbidden('T4 材料原件仅限主办律师或组织管理员访问')
    const expiresIn = Math.min(Math.max(Number((request.query as { expires_in_seconds?: string }).expires_in_seconds) || 300, 30), 900)
    return { source_id: source.id, object_key: source.objectKey, download_url: await objectStorage.signedDownload(source.objectKey, expiresIn), expires_in_seconds: expiresIn }
  })

  app.post('/v1/cases/:caseId/sources/:sourceId/review', async (request, reply) => {
    const { caseId, sourceId } = request.params as { caseId: string; sourceId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const source = store.sources.get(sourceId)
    if (!source || source.caseId !== caseId) throw notFound()
    const body = parse(sourceReviewSchema, request.body)
    expectedVersion(request, source.version)
    ensureSourceTransition(source.reviewStatus, body.decision)
    if (body.decision === 'APPROVED' && (!source.securityStatus || source.securityStatus === 'QUARANTINED' || source.parseStatus === 'FAILED')) throw badRequest('SOURCE_NOT_READY', '材料尚未完成安全检查或解析')
    const before = { status: source.reviewStatus, version: source.version }
    source.reviewStatus = body.decision
    source.reviewReason = body.reason
    source.version += 1
    source.updatedAt = nowIso()
    touchCase(store, record)
    const dependents = [...store.facts.values()].filter(fact => fact.caseId === caseId && [...fact.sourceIds, ...fact.contrarySourceIds].includes(source.id) && fact.review === 'LAWYER_ACCEPTED')
    for (const fact of dependents) { fact.review = 'RECHECK'; fact.version += 1 }
    const response = { source: sourceView(source), affected_fact_ids: dependents.map(fact => fact.id), case_version: record.version }
    addAudit(store, request, 'SOURCE_REVIEWED', 'source', source.id, caseId, source.version, body.reason, before, { status: source.reviewStatus, version: source.version })
    addOutbox(store, 'source.reviewed', 'source', source.id, { tenant_id: source.tenantId, case_id: caseId, source_id: source.id, review_status: source.reviewStatus })
    return reply.header('ETag', `"${source.version}"`).send(response)
  })

  app.post('/v1/cases/:caseId/sources/:sourceId/corrections', async (request, reply) => {
    const { caseId, sourceId } = request.params as { caseId: string; sourceId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const source = store.sources.get(sourceId)
    if (!source || source.caseId !== caseId) throw notFound()
    const body = parse(correctionSchema, request.body)
    expectedVersion(request, source.version)
    const revised: SourceRecord = {
      ...source, id: id('source'), version: source.version + 1, previousVersionId: source.id, supersededBy: undefined,
      reviewStatus: 'REVIEW_REQUIRED', correctionText: body.text, correctionLocator: body.locator, reviewReason: body.reason, updatedAt: nowIso(), createdAt: nowIso(),
    }
    source.supersededBy = revised.id
    source.reviewStatus = 'SUPERSEDED'
    source.version += 1
    source.updatedAt = nowIso()
    store.sources.set(revised.id, revised)
    touchCase(store, record)
    const dependents = [...store.facts.values()].filter(fact => fact.caseId === caseId && [...fact.sourceIds, ...fact.contrarySourceIds].includes(source.id))
    for (const fact of dependents) { fact.review = 'RECHECK'; fact.version += 1 }
    addAudit(store, request, 'SOURCE_CORRECTED', 'source', revised.id, caseId, revised.version, body.reason, { previous_source_id: source.id }, revised)
    addOutbox(store, 'source.corrected', 'source', revised.id, { tenant_id: revised.tenantId, case_id: caseId, previous_source_id: source.id })
    return reply.code(201).send({ source: sourceView(revised), superseded_source_id: source.id, affected_fact_ids: dependents.map(fact => fact.id) })
  })

  app.post('/v1/cases/:caseId/sources/:sourceId/external-share', async (request, reply) => {
    const { caseId, sourceId } = request.params as { caseId: string; sourceId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    if (!['LEAD_LAWYER', 'ORG_ADMIN'].includes(auth(request).role)) throw forbidden('只有主办律师或组织管理员可以修改材料外发权限')
    const source = store.sources.get(sourceId)
    if (!source || source.caseId !== caseId) throw notFound()
    const body = parse(sourceExternalShareSchema, request.body)
    expectedVersion(request, source.version)
    if (!body.external_share_disabled) {
      if (source.sensitivity === 'T4') throw conflict('EXTERNAL_SHARE_BLOCKED', 'T4 材料禁止开启外发')
      const confirmation = body.confirmation_token ? store.confirmations.get(body.confirmation_token) : undefined
      if (!confirmation || confirmation.tenantId !== record.tenantId || confirmation.userId !== auth(request).userId || confirmation.caseId !== caseId || confirmation.action !== 'EXTERNAL_SHARE' || confirmation.resourceId !== sourceId || confirmation.usedAt || Date.parse(confirmation.expiresAt) <= Date.now()) throw conflict('CONFIRMATION_REQUIRED', '开启材料外发需要有效的二次确认令牌')
      confirmation.usedAt = nowIso()
    }
    const before = { external_share_disabled: source.externalShareDisabled !== false, version: source.version }
    source.externalShareDisabled = body.external_share_disabled
    source.version += 1
    source.updatedAt = nowIso()
    touchCase(store, record)
    addAudit(store, request, body.external_share_disabled ? 'SOURCE_EXTERNAL_SHARE_DISABLED' : 'SOURCE_EXTERNAL_SHARE_ENABLED', 'source', source.id, caseId, source.version, body.reason, before, { external_share_disabled: source.externalShareDisabled, version: source.version })
    addOutbox(store, 'source.external_share.changed', 'source', source.id, { tenant_id: source.tenantId, case_id: caseId, source_id: source.id, external_share_disabled: source.externalShareDisabled })
    return reply.header('ETag', `"${source.version}"`).send({ source: sourceView(source), case_snapshot_id: record.snapshotId })
  })

  app.get('/v1/jobs/:jobId', async request => {
    const { jobId } = request.params as { jobId: string }
    const job = store.jobs.get(jobId)
    if (!job || job.tenantId !== auth(request).tenantId) throw notFound()
    reconcileJob(job)
    if (job.caseId) getCase(store, request, job.caseId)
    return jobView(job)
  })
}

export { sourceView }
