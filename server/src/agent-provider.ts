import type { AgentMaterial } from './agent-gateway'
import type { FindingRecord } from './types'

export interface AgentRunInput {
  agentId: string
  purpose: string
  materials: AgentMaterial[]
}

export interface AgentRunResult {
  category: FindingRecord['category']
  title: string
  reasoningSummary: string
}

export interface AgentProvider {
  readonly id: string
  run(input: AgentRunInput): AgentRunResult
}

export const mockAgentProvider: AgentProvider = {
  id: 'mock-agent',
  run(input) {
    return {
      category: 'CONFLICT',
      title: '现有材料存在款项性质相反表述',
      reasoningSummary: `由 ${input.agentId} 基于 ${input.materials.length} 份已授权材料生成的待核线索。${input.purpose}，必须由律师结合来源和反方材料复核。`,
    }
  },
}

const providers = new Map<string, AgentProvider>([[mockAgentProvider.id, mockAgentProvider]])

export function getAgentProvider(agentId: string) {
  return providers.get(agentId)
}
