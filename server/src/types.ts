export type Role = 'LEAD_LAWYER' | 'LAWYER' | 'ASSISTANT' | 'CASE_ADMIN' | 'ORG_ADMIN' | 'CLIENT'

export type Lifecycle = 'INTAKE' | 'ACTIVE' | 'ON_HOLD' | 'CLOSED' | 'ARCHIVED'
export type SourceStatus = 'SUBMITTED' | 'SECURITY_CHECK' | 'QUARANTINED' | 'ACCEPTED' | 'PARSING' | 'REVIEW_REQUIRED' | 'APPROVED' | 'REJECTED' | 'FAILED' | 'LOCAL' | 'SUPERSEDED'
export type FactReview = 'AI_PROPOSED' | 'PENDING_REVIEW' | 'LAWYER_ACCEPTED' | 'REJECTED' | 'SUPERSEDED' | 'RECHECK'
export type SupportStatus = 'UNASSESSED' | 'SUPPORTED' | 'PARTIALLY_SUPPORTED' | 'CONFLICTED' | 'UNSUPPORTED' | 'NEEDS_MORE_EVIDENCE'
export type TaskStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'READY' | 'IN_PROGRESS' | 'PENDING_REVIEW' | 'COMPLETED' | 'BLOCKED' | 'CANCELLED'
export type JobStatus = 'PENDING' | 'PREFLIGHT' | 'RUNNING' | 'SUCCEEDED' | 'PARTIAL_SUCCESS' | 'FAILED' | 'CANCELLED'
export type AgentGrantStatus = 'ACTIVE' | 'REVOKED' | 'EXPIRED' | 'EXHAUSTED'

export interface User {
  id: string
  tenantId: string
  name: string
  email: string
  passwordHash: string
  role: Role
  team: string
  departmentId?: string
  clientCaseIds?: string[]
  active: boolean
}

export interface Department {
  id: string
  tenantId: string
  name: string
  active: boolean
  createdAt: string
}

export interface ClientSubmission {
  id: string
  tenantId: string
  caseId: string
  submittedBy: string
  title: string
  description: string
  status: 'RECEIVED' | 'IN_REVIEW' | 'ACCEPTED' | 'REJECTED'
  createdAt: string
  updatedAt: string
}

export interface Party {
  id: string
  tenantId: string
  displayName: string
  partyType: 'PERSON' | 'ORGANIZATION'
  createdAt: string
}

export interface Representation {
  id: string
  tenantId: string
  caseId: string
  partyId: string
  litigationRole: string
  authorizationScope: string
  effectiveFrom: string
  effectiveTo?: string
  confirmedBy?: string
  confirmedAt?: string
  version: number
}

export interface Objective {
  id: string
  tenantId: string
  caseId: string
  goal: string
  goalType: string
  constraintType?: string
  issueIds: string[]
  version: number
}

export interface Issue {
  id: string
  tenantId: string
  caseId: string
  title: string
  position: number
}

export interface CaseRecord {
  id: string
  tenantId: string
  serial: string
  title: string
  cause: string
  procedureStage: string
  source?: string
  externalRef?: string
  state: Lifecycle
  ownerId: string
  memberIds: string[]
  clientPartyId?: string
  opponentPartyId?: string
  role?: string
  goal?: string
  goalType?: string
  authorizationScope?: string
  issueIds: string[]
  version: number
  snapshotId: string
  snapshotVersion: number
  createdAt: string
  updatedAt: string
  closedAt?: string
  outcomes?: string
  memo?: string
  summary?: string
}

export interface SourceRecord {
  id: string
  tenantId: string
  caseId: string
  originalFilename: string
  sha256?: string
  bytes: number
  sourceType: 'TXT' | 'PDF_TEXT' | 'DOCX' | 'IMAGE' | 'AUDIO' | 'VIDEO' | 'OTHER'
  submitterId: string
  category?: string
  formedAt?: string
  carrier?: string
  locatorSummary?: string
  quote?: string
  parseStatus: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'MANUAL_REVIEW'
  reviewStatus: SourceStatus
  securityStatus: 'PENDING' | 'PASSED' | 'QUARANTINED' | 'FAILED'
  version: number
  previousVersionId?: string
  supersededBy?: string
  correctionText?: string
  correctionLocator?: string
  reviewReason?: string
  objectKey?: string
  encryptionKeyId?: string
  sensitivity?: 'T1' | 'T2' | 'T3' | 'T4'
  externalShareDisabled?: boolean
  createdAt: string
  updatedAt: string
}

export interface UploadSession {
  id: string
  tenantId: string
  caseId: string
  sourceId: string
  filename: string
  expectedBytes: number
  partSize: number
  status: 'OPEN' | 'COMPLETED' | 'ABORTED' | 'EXPIRED'
  parts: Map<number, { bytes: number; sha256: string; etag?: string }>
  storageUploadId?: string
  expiresAt: string
  createdAt: string
}

export interface FactRecord {
  id: string
  tenantId: string
  caseId: string
  title: string
  when?: string
  note?: string
  sourceIds: string[]
  contrarySourceIds: string[]
  review: FactReview
  support: SupportStatus
  version: number
}

export interface RiskRecord {
  id: string
  tenantId: string
  caseId: string
  title: string
  level: 'HIGH' | 'MEDIUM' | 'LOW'
  category: string
  sourceIds: string[]
  detail: string
  advice?: string
  acknowledged: boolean
  version: number
}

export interface TaskRecord {
  id: string
  tenantId: string
  caseId: string
  title: string
  type: string
  ownerId: string
  reviewerId?: string
  dueAt?: string
  dueBasis?: string
  reason: string
  deliverableStandard: string
  priority: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT'
  status: TaskStatus
  sourceIds: string[]
  issueId?: string
  result?: string
  version: number
  history: Array<{ at: string; by: string; from: TaskStatus; to: TaskStatus; note?: string }>
}

export interface JobRecord {
  id: string
  tenantId: string
  caseId?: string
  kind: string
  status: JobStatus
  attempts: number
  maxAttempts: number
  leaseUntil?: string
  lastError?: string
  payload: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export interface FindingRecord {
  id: string
  tenantId: string
  caseId: string
  runId: string
  category: 'FAVORABLE' | 'UNFAVORABLE' | 'CONFLICT' | 'ASSOCIATION' | 'GAP'
  title: string
  reasoningSummary: string
  sourceIds: string[]
  factIds: string[]
  reviewStatus: 'UNREVIEWED' | 'ADOPTED' | 'DEFERRED' | 'NEEDS_MORE_EVIDENCE' | 'DISPUTED'
  snapshotId: string
  createdAt: string
}

export interface AgentGrant {
  id: string
  tenantId: string
  caseId: string
  agentId: string
  status: AgentGrantStatus
  grantedBy: string
  purpose: string
  allowedSourceIds: string[]
  allowedTools: string[]
  toolPolicies: Record<string, unknown>
  sensitivityMax: 'T1' | 'T2' | 'T3' | 'T4'
  maxTokens?: number
  usedTokens: number
  maxSeconds?: number
  runId?: string
  expiresAt: string
  revokedAt?: string
  lastCheckedAt?: string
  createdAt: string
}

export type LegalReviewStatus = 'DRAFT' | 'APPROVED' | 'REJECTED'
export interface LegalReviewRecord {
  id: string; tenantId: string; caseId: string; reviewerId: string; snapshotId: string; status: LegalReviewStatus
  rulePackageId: string; sourcePolicy: string; reasoning: string; note?: string; version: number; createdAt: string; updatedAt: string
}
export type StrategyApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED'
export interface StrategyApprovalRecord {
  id: string; tenantId: string; caseId: string; planKey: string; snapshotId: string; status: StrategyApprovalStatus
  requestedBy: string; approvedBy?: string; note?: string; version: number; createdAt: string; updatedAt: string
}
export type DocumentStatus = 'DRAFT' | 'FINAL' | 'PUBLISHED' | 'REVOKED'
export interface DocumentRecord {
  id: string; tenantId: string; caseId: string; kind: 'EVIDENCE_INDEX' | 'LEGAL_MEMO' | 'CLIENT_LETTER' | 'COURT_SUBMISSION'
  title: string; status: DocumentStatus; snapshotId: string; content: string; contentHash: string; createdBy: string
  publishedAt?: string; version: number; createdAt: string; updatedAt: string
}
export interface ConfirmationTokenRecord {
  token: string; tenantId: string; caseId: string; userId: string; action: string; resourceId: string; expiresAt: string; usedAt?: string; createdAt: string
}

export interface AuditEvent {
  id: string
  tenantId: string
  actorId: string
  caseId?: string
  resourceType: string
  resourceId?: string
  resourceVersion?: number
  action: string
  reason?: string
  requestId: string
  traceId: string
  occurredAt: string
  beforeHash?: string
  afterHash?: string
  previousHash?: string
  chainHash?: string
}

export interface OutboxEvent {
  id: string
  tenantId: string
  topic: string
  aggregateType: string
  aggregateId: string
  payload: Record<string, unknown>
  createdAt: string
  publishedAt?: string
}

export interface IdempotencyRecord {
  key: string
  tenantId: string
  userId: string
  route: string
  requestHash: string
  statusCode: number
  response: unknown
  expiresAt: number
}

export interface AuthContext {
  userId: string
  tenantId: string
  role: Role
  name: string
  email: string
  type?: 'refresh'
  nonce?: string
}

export interface RefreshSession {
  tokenHash: string
  userId: string
  tenantId: string
  expiresAt: number
  used: boolean
  createdAt: string
}
