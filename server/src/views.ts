import type { Issue, Objective, Party, Representation, RiskRecord } from './types'

export function partyView(party: Party) {
  return { id: party.id, party_id: party.id, tenant_id: party.tenantId, display_name: party.displayName, party_type: party.partyType, created_at: party.createdAt }
}

export function issueView(issue: Issue) {
  return { issue_id: issue.id, case_id: issue.caseId, title: issue.title, position: issue.position }
}

export function representationView(representation: Representation) {
  return {
    representation_id: representation.id, case_id: representation.caseId, party_id: representation.partyId,
    litigation_role: representation.litigationRole, authorization_scope: representation.authorizationScope,
    effective_from: representation.effectiveFrom, effective_to: representation.effectiveTo,
    confirmed_by: representation.confirmedBy, confirmed_at: representation.confirmedAt, version: representation.version,
  }
}

export function objectiveView(objective: Objective) {
  return {
    objective_id: objective.id, case_id: objective.caseId, goal: objective.goal, goal_type: objective.goalType,
    constraint_type: objective.constraintType, issue_ids: objective.issueIds, version: objective.version,
  }
}

export function riskView(risk: RiskRecord) {
  return {
    risk_id: risk.id, case_id: risk.caseId, title: risk.title, level: risk.level, category: risk.category,
    source_ids: risk.sourceIds, detail: risk.detail, advice: risk.advice, acknowledged: risk.acknowledged, version: risk.version,
  }
}
