import type { FastifyInstance } from 'fastify'
import { conflict, forbidden, notFound } from '../errors'
import { addAudit, auth, getCase } from '../context'
import { parse, evidencePackagePreviewSchema } from '../validation'
import { id, nowIso, sha256 } from '../utils'
import { MemoryStore } from '../store'
import { assertExternalShareAllowed } from '../agent-gateway'

type PackagePurpose = 'INTERNAL_REVIEW' | 'CLIENT_SHARE' | 'COURT_SUBMISSION'

function isExternalPurpose(purpose: PackagePurpose) {
  return purpose === 'CLIENT_SHARE' || purpose === 'COURT_SUBMISSION'
}

const sensitivityRank: Record<string, number> = { T1: 1, T2: 2, T3: 3, T4: 4 }
function redactExternal(value: string | undefined, sensitivity: string | undefined) {
  if (!value || (sensitivityRank[sensitivity ?? 'T2'] ?? 2) <= 1) return value
  return value.replace(/[\u4e00-\u9fff]{2,4}/g, '[已脱敏]').replace(/\b\d{6,}\b/g, '[已脱敏]')
}

export function registerEvidencePackageRoutes(app: FastifyInstance, store: MemoryStore) {
  app.post('/v1/cases/:caseId/evidence-packages/preview', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId, { allowClient: true })
    const body = parse(evidencePackagePreviewSchema, request.body)
    const isClient = auth(request).role === 'CLIENT'
    if (isClient && body.purpose !== 'CLIENT_SHARE') throw forbidden('客户账号只能生成受控客户证据包')
    const requestedIds = body.source_ids ?? [...store.sources.values()].filter(source => source.caseId === caseId).map(source => source.id)
    const requestedSources = requestedIds.map(sourceId => {
      const source = store.sources.get(sourceId)
      if (!source || source.caseId !== caseId || source.tenantId !== auth(request).tenantId) throw notFound()
      return source
    })
    if (!requestedSources.length) throw conflict('EVIDENCE_PACKAGE_BLOCKED', '证据包至少需要一份材料')
    const sources = isClient
      ? requestedSources.filter(source => source.externalShareDisabled === false && source.sensitivity !== 'T4')
      : requestedSources
    if (isClient && !sources.length) throw conflict('EVIDENCE_PACKAGE_BLOCKED', '当前案件没有允许客户查看的材料')
    if (isExternalPurpose(body.purpose)) {
      for (const source of sources) {
        if (source.externalShareDisabled !== false) throw conflict('EXTERNAL_SHARE_BLOCKED', '证据包包含尚未允许外发的材料', { source_id: source.id })
        if (source.sensitivity === 'T4') throw conflict('EXTERNAL_SHARE_BLOCKED', 'T4 材料禁止外发', { source_id: source.id })
        assertExternalShareAllowed(source)
      }
    }
    const visibleSourceIds = new Set(sources.map(source => source.id))
    const notReady = sources.filter(source => {
      const parsed = source.parseStatus === 'SUCCEEDED' || (source.parseStatus === 'MANUAL_REVIEW' && source.reviewStatus === 'APPROVED')
      return source.reviewStatus !== 'APPROVED' || source.securityStatus !== 'PASSED' || !parsed
    })
    if (notReady.length) throw conflict('EVIDENCE_PACKAGE_BLOCKED', '仍有材料未完成安全检查、解析或律师审核', { source_ids: notReady.map(source => source.id) })

    if (isExternalPurpose(body.purpose) && body.include_originals) {
      const blocked = sources.filter(source => source.externalShareDisabled !== false || source.sensitivity === 'T4')
      if (blocked.length && !['LEAD_LAWYER', 'ORG_ADMIN'].includes(auth(request).role)) throw forbidden('当前身份不能将受限材料原件加入外发证据包')
      if (blocked.length) throw conflict('EVIDENCE_PACKAGE_BLOCKED', '证据包包含禁止外发的材料原件', { source_ids: blocked.map(source => source.id) })
    }

    const facts = [...store.facts.values()].filter(fact => fact.caseId === caseId && (!isClient || (
      fact.review === 'LAWYER_ACCEPTED' &&
      [...fact.sourceIds, ...fact.contrarySourceIds].length > 0 &&
      [...fact.sourceIds, ...fact.contrarySourceIds].every(sourceId => visibleSourceIds.has(sourceId))
    )))
    const risks = isClient ? [] : [...store.risks.values()].filter(risk => risk.caseId === caseId)
    const findings = isClient ? [] : [...store.findings.values()].filter(finding => finding.caseId === caseId)
    const legalReviews = isClient ? [] : [...store.legalReviews.values()].filter(review => review.caseId === caseId)
    const strategies = isClient ? [] : [...store.strategyApprovals.values()].filter(strategy => strategy.caseId === caseId)
    const documents = isClient
      ? [...store.documents.values()].filter(document => document.caseId === caseId && document.kind === 'CLIENT_LETTER' && document.status === 'PUBLISHED')
      : [...store.documents.values()].filter(document => document.caseId === caseId)
    const packageId = id('pkg')
    const manifest = {
      package_id: packageId,
      case_id: caseId,
      snapshot_id: record.snapshotId,
      snapshot_version: record.snapshotVersion,
      purpose: body.purpose,
      created_at: nowIso(),
      generated_by: auth(request).userId,
      source_versions: sources.map(source => ({ source_id: source.id, version: source.version, sha256: source.sha256, filename: source.originalFilename, sensitivity: source.sensitivity ?? 'T2' })),
      redaction_policy: isExternalPurpose(body.purpose) ? 'EXTERNAL_V1_T2_PLUS_RULE_REDACTION' : 'INTERNAL_DEFAULT',
      hash_algorithm: 'SHA-256',
    }
    const entries = {
      case: { case_id: record.id, serial: record.serial, title: record.title, cause: record.cause, procedure_stage: record.procedureStage, state: record.state, ...(isClient ? {} : { goal: record.goal, authorization_scope: record.authorizationScope }) },
      issues: isClient ? [] : [...store.issues.values()].filter(issue => issue.caseId === caseId),
      facts: isClient ? facts.map(fact => ({ id: fact.id, case_id: fact.caseId, title: fact.title, when: fact.when, support: fact.support, review: fact.review, source_ids: fact.sourceIds })) : facts,
      risks,
      findings,
      legal_reviews: legalReviews,
      strategies,
      documents: documents.map(document => ({ document_id: document.id, kind: document.kind, title: document.title, status: document.status, snapshot_id: document.snapshotId, content_hash: document.contentHash })),
      sources: sources.map(source => ({ source_id: source.id, filename: source.originalFilename, version: source.version, sha256: source.sha256, locator_summary: isExternalPurpose(body.purpose) ? redactExternal(source.locatorSummary, source.sensitivity) : source.locatorSummary, quote: isExternalPurpose(body.purpose) ? redactExternal(source.quote, source.sensitivity) : source.quote, original_included: body.include_originals && !isClient && !source.externalShareDisabled && source.sensitivity !== 'T4' })),
    }
    const checksums = Object.fromEntries(Object.entries(entries).map(([name, value]) => [`${name}.json`, sha256(value)]))
    const packageHash = sha256({ manifest, checksums })
    addAudit(store, request, 'EVIDENCE_PACKAGE_PREVIEWED', 'evidence_package', packageId, caseId, record.version, body.purpose, undefined, { package_id: packageId, package_hash: packageHash, source_count: sources.length })
    return reply.send({ package_id: packageId, manifest, entries, checksums, package_hash: packageHash, status: 'PREVIEW_ONLY', warnings: isClient && body.include_originals ? ['客户受控证据包始终不包含原件'] : [] })
  })
}
