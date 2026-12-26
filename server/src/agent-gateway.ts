import { AgentGrantDenied } from './routes/agent-grants'
import type { AgentGrant, JobRecord, SourceRecord } from './types'
import { MemoryStore } from './store'

const sensitivityRank: Record<NonNullable<SourceRecord['sensitivity']>, number> = { T1: 1, T2: 2, T3: 3, T4: 4 }

export interface AgentMaterial {
  source_id: string
  filename: string
  sensitivity: NonNullable<SourceRecord['sensitivity']>
  sha256?: string
  locator_summary?: string
  quote?: string
}

function redact(value: string | undefined) {
  if (!value) return undefined
  return value.replace(/[\u4e00-\u9fff]{2,4}/g, '[已脱敏]').replace(/\b\d{6,}\b/g, '[已脱敏]')
}

export function buildAgentMaterials(store: MemoryStore, job: JobRecord, grant: AgentGrant): AgentMaterial[] {
  const sourceIds = Array.isArray(job.payload.source_ids) ? job.payload.source_ids.map(String) : []
  return sourceIds.map(sourceId => {
    const source = store.sources.get(sourceId)
    if (!source || source.tenantId !== job.tenantId || source.caseId !== job.caseId) throw new AgentGrantDenied('SOURCE_SCOPE_MISMATCH')
    const sensitivity = source.sensitivity ?? 'T2'
    if (sensitivityRank[sensitivity] > sensitivityRank[grant.sensitivityMax]) throw new AgentGrantDenied('SENSITIVITY_NOT_ALLOWED')
    return {
      source_id: source.id,
      filename: source.originalFilename,
      sensitivity,
      sha256: source.sha256,
      locator_summary: sensitivityRank[sensitivity] >= 3 ? redact(source.locatorSummary) : source.locatorSummary,
      quote: sensitivityRank[sensitivity] >= 3 ? redact(source.quote) : source.quote,
    }
  })
}

export function assertExternalShareAllowed(source: SourceRecord) {
  if (source.externalShareDisabled !== false) throw new AgentGrantDenied('EXTERNAL_SHARE_DISABLED')
}
