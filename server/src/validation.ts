import { z } from 'zod'

export const loginSchema = z.object({ email: z.string().email(), password: z.string().min(1).max(200) })
export const refreshSchema = z.object({ refresh_token: z.string().min(1) })
export const logoutSchema = z.object({ refresh_token: z.string().min(1).optional() }).default({})
export const assignmentSchema = z.object({ owner_id: z.string().min(1), reviewer_id: z.string().min(1).optional() })
export const notificationReadSchema = z.object({ notification_ids: z.array(z.string().min(1)).max(200).default([]) })
export const createCaseSchema = z.object({
  title: z.string().trim().min(1).max(200),
  cause: z.string().trim().min(1).max(100),
  procedure_stage: z.string().trim().min(1).max(50),
  member_ids: z.array(z.string().min(1)).max(50).default([]),
  source: z.string().max(100).optional(),
  external_ref: z.string().max(200).optional(),
})
export const patchCaseSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  cause: z.string().trim().min(1).max(100).optional(),
  procedure_stage: z.string().trim().min(1).max(50).optional(),
  member_ids: z.array(z.string().min(1)).max(50).optional(),
  outcomes: z.string().max(2000).optional(),
  memo: z.string().max(5000).optional(),
  summary: z.string().max(5000).optional(),
}).strict()
export const lifecycleSchema = z.object({
  state: z.enum(['ACTIVE', 'ON_HOLD', 'CLOSED', 'ARCHIVED']),
  reason: z.string().trim().min(1).max(1000),
})
export const partySchema = z.object({
  display_name: z.string().trim().min(1).max(200),
  party_type: z.enum(['PERSON', 'ORGANIZATION']),
})
export const representationSchema = z.object({
  party_id: z.string().min(1),
  litigation_role: z.string().trim().min(1).max(100),
  authorization_scope: z.string().trim().min(1).max(200),
  effective_from: z.string().datetime().optional(),
  effective_to: z.string().datetime().optional(),
})
export const objectiveSchema = z.object({
  goal: z.string().trim().min(1).max(2000),
  goal_type: z.string().trim().min(1).max(100),
  constraint_type: z.string().max(100).optional(),
  issue_titles: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
})
export const issueSchema = z.object({ title: z.string().trim().min(1).max(300) })
export const positionConfirmationSchema = z.object({
  client_party_id: z.string().min(1),
  opponent_party_id: z.string().min(1),
  role: z.string().trim().min(1).max(100),
  authorization_scope: z.string().trim().min(1).max(200),
  goal: z.string().trim().min(1).max(2000),
  goal_type: z.string().trim().min(1).max(100),
  issue_titles: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
})
export const createUploadSchema = z.object({
  filename: z.string().trim().min(1).max(255),
  bytes: z.number().int().positive().max(100 * 1024 * 1024),
  source_type: z.enum(['PDF_TEXT', 'DOCX', 'TXT', 'IMAGE', 'AUDIO', 'VIDEO', 'OTHER']).default('OTHER'),
  category: z.string().max(100).optional(),
  carrier: z.string().max(100).optional(),
  sensitivity: z.enum(['T1', 'T2', 'T3', 'T4']).default('T2'),
  formed_at: z.string().datetime().optional(),
})
export const uploadPartSchema = z.object({
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
})
export const completeUploadSchema = z.object({
  sha256: z.string().regex(/^[a-f0-9]{64}$/i),
  total_bytes: z.number().int().positive(),
})
export const sourceReviewSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'LOCAL', 'REVIEW_REQUIRED']),
  reason: z.string().trim().min(1).max(2000),
})
export const correctionSchema = z.object({
  text: z.string().trim().min(1).max(5000),
  locator: z.string().trim().min(1).max(500),
  reason: z.string().trim().min(1).max(2000),
})
export const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(300),
  type: z.string().trim().min(1).max(100),
  owner_id: z.string().min(1),
  reviewer_id: z.string().min(1).optional(),
  due_at: z.string().datetime().optional(),
  due_basis: z.string().max(100).optional(),
  reason: z.string().trim().min(1).max(2000),
  deliverable_standard: z.string().trim().min(1).max(2000),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
  source_ids: z.array(z.string()).max(50).default([]),
  issue_id: z.string().optional(),
})
export const taskTransitionSchema = z.object({
  to: z.enum(['DRAFT', 'PENDING_APPROVAL', 'READY', 'IN_PROGRESS', 'PENDING_REVIEW', 'COMPLETED', 'BLOCKED', 'CANCELLED']),
  note: z.string().max(2000).optional().default(''),
})
export const createFactSchema = z.object({
  title: z.string().trim().min(1).max(500),
  when: z.string().date().optional(),
  note: z.string().max(2000).optional(),
  source_ids: z.array(z.string()).min(1).max(50),
  contrary_source_ids: z.array(z.string()).max(50).default([]),
})
export const factReviewSchema = z.object({
  decision: z.enum(['LAWYER_ACCEPTED', 'REJECTED', 'RECHECK']),
  support_status: z.enum(['SUPPORTED', 'PARTIALLY_SUPPORTED', 'CONFLICTED', 'UNSUPPORTED', 'NEEDS_MORE_EVIDENCE', 'UNASSESSED']),
  note: z.string().trim().min(1).max(2000),
})
export const riskAcknowledgeSchema = z.object({
  acknowledged: z.boolean(),
  note: z.string().trim().min(1).max(2000),
})
export const createRiskSchema = z.object({
  title: z.string().trim().min(1).max(500),
  level: z.enum(['HIGH', 'MEDIUM', 'LOW']),
  category: z.string().trim().min(1).max(100),
  detail: z.string().trim().min(1).max(3000),
  advice: z.string().max(3000).optional(),
  source_ids: z.array(z.string()).max(50).default([]),
})
export const miningRunSchema = z.object({
  mode: z.enum(['FULL_CASE', 'ISSUE', 'SOURCE_SET']).default('FULL_CASE'),
  purpose: z.string().trim().min(1).max(1000),
  grant_id: z.string().min(1).optional(),
  issue_id: z.string().optional(),
  source_ids: z.array(z.string()).min(1).max(100).optional(),
  budget_policy: z.object({ max_tokens: z.number().int().positive().max(100000).optional(), max_seconds: z.number().int().positive().max(3600).optional() }).optional(),
})
export const agentGrantSchema = z.object({
  agent_id: z.string().trim().min(1).max(100).default('mock-agent'),
  purpose: z.string().trim().min(1).max(1000),
  source_ids: z.array(z.string().min(1)).min(1).max(100),
  allowed_tools: z.array(z.enum(['local-rule-engine', 'mock-agent'])).min(1).max(10).default(['mock-agent']),
  expires_in_seconds: z.number().int().positive().max(1800).default(1800),
  sensitivity_max: z.enum(['T1', 'T2', 'T3', 'T4']).default('T2'),
  budget_policy: z.object({ max_tokens: z.number().int().positive().max(100000).optional(), max_seconds: z.number().int().positive().max(3600).optional() }).optional(),
  tool_policies: z.record(z.string(), z.unknown()).default({}),
})
export const findingDispositionSchema = z.object({
  disposition: z.enum(['ADOPTED', 'DEFERRED', 'NEEDS_MORE_EVIDENCE', 'DISPUTED']),
  note: z.string().trim().min(1).max(2000),
})
export const legalReviewSchema = z.object({
  snapshot_id: z.string().min(1).optional(), rule_package_id: z.string().trim().min(1).max(120),
  source_policy: z.string().trim().min(1).max(2000), reasoning: z.string().trim().min(1).max(10000), note: z.string().trim().max(2000).optional(),
})
export const strategyApprovalSchema = z.object({
  plan_key: z.string().trim().min(1).max(120), snapshot_id: z.string().min(1).optional(), note: z.string().trim().max(2000).optional(),
})
export const documentSchema = z.object({
  kind: z.enum(['EVIDENCE_INDEX', 'LEGAL_MEMO', 'CLIENT_LETTER', 'COURT_SUBMISSION']),
  title: z.string().trim().min(1).max(200), content: z.string().min(1).max(500000), snapshot_id: z.string().min(1).optional(),
})
export const documentPublishSchema = z.object({ confirmation_token: z.string().trim().min(8).max(200), note: z.string().trim().min(1).max(2000) })
export const confirmationSchema = z.object({ action: z.enum(['DOCUMENT_PUBLISH', 'DOCUMENT_REVOKE', 'EXTERNAL_SHARE', 'DELETE', 'PERMISSION_CHANGE']), resource_id: z.string().min(1), expires_in_seconds: z.number().int().positive().max(600).default(300) })
export const departmentSchema = z.object({ name: z.string().trim().min(1).max(120) })
export const departmentMemberSchema = z.object({ user_id: z.string().min(1) })
export const clientSubmissionSchema = z.object({ title: z.string().trim().min(1).max(200), description: z.string().trim().min(1).max(10000) })
export const clientSubmissionReviewSchema = z.object({ status: z.enum(['IN_REVIEW', 'ACCEPTED', 'REJECTED']), note: z.string().trim().min(1).max(2000) })
export const evidencePackagePreviewSchema = z.object({
  purpose: z.enum(['INTERNAL_REVIEW', 'CLIENT_SHARE', 'COURT_SUBMISSION']).default('INTERNAL_REVIEW'),
  source_ids: z.array(z.string().min(1)).max(200).optional(),
  include_originals: z.boolean().default(false),
})
export const sourceExternalShareSchema = z.object({
  external_share_disabled: z.boolean(),
  confirmation_token: z.string().trim().min(8).max(200).optional(),
  reason: z.string().trim().min(1).max(2000),
})

export function parse<T>(schema: z.ZodSchema<T>, value: unknown) {
  const result = schema.safeParse(value)
  if (!result.success) {
    const fieldErrors = result.error.flatten().fieldErrors
    const error = new Error('VALIDATION_ERROR') as Error & { fieldErrors: Record<string, string[]> }
    error.fieldErrors = fieldErrors as Record<string, string[]>
    throw error
  }
  return result.data
}
