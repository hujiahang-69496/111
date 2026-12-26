import type { CaseRecord, Lifecycle, SourceStatus, TaskStatus } from './types'
import { conflict, preconditionFailed } from './errors'

export const lifecycleTransitions: Record<Lifecycle, Lifecycle[]> = {
  INTAKE: ['ACTIVE', 'ON_HOLD'],
  ACTIVE: ['ON_HOLD', 'CLOSED'],
  ON_HOLD: ['ACTIVE', 'CLOSED'],
  CLOSED: ['ACTIVE', 'ARCHIVED'],
  ARCHIVED: [],
}

export const taskTransitions: Record<TaskStatus, TaskStatus[]> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['READY', 'DRAFT', 'CANCELLED'],
  READY: ['IN_PROGRESS', 'BLOCKED', 'CANCELLED'],
  IN_PROGRESS: ['PENDING_REVIEW', 'BLOCKED', 'CANCELLED'],
  PENDING_REVIEW: ['COMPLETED', 'IN_PROGRESS'],
  COMPLETED: ['READY'],
  BLOCKED: ['READY', 'CANCELLED'],
  CANCELLED: ['READY'],
}

export const sourceReviewTransitions: Record<SourceStatus, SourceStatus[]> = {
  SUBMITTED: ['SECURITY_CHECK', 'QUARANTINED', 'FAILED'],
  SECURITY_CHECK: ['ACCEPTED', 'QUARANTINED', 'FAILED'],
  QUARANTINED: ['SECURITY_CHECK', 'REJECTED'],
  ACCEPTED: ['PARSING', 'REVIEW_REQUIRED', 'FAILED'],
  PARSING: ['REVIEW_REQUIRED', 'APPROVED', 'FAILED'],
  REVIEW_REQUIRED: ['APPROVED', 'REJECTED', 'LOCAL'],
  APPROVED: ['REVIEW_REQUIRED', 'REJECTED'],
  REJECTED: ['REVIEW_REQUIRED'],
  FAILED: ['SECURITY_CHECK', 'PARSING'],
  LOCAL: ['REVIEW_REQUIRED', 'APPROVED', 'REJECTED'],
  SUPERSEDED: [],
}

export function ensureLifecycleTransition(from: Lifecycle, to: Lifecycle) {
  if (from === to) throw conflict('INVALID_STATE_TRANSITION', '案件已经处于目标状态')
  if (!lifecycleTransitions[from].includes(to)) throw conflict('INVALID_STATE_TRANSITION', `案件不能从 ${from} 转为 ${to}`)
}

export function ensureTaskTransition(from: TaskStatus, to: TaskStatus) {
  if (from === to) throw conflict('INVALID_STATE_TRANSITION', '任务已经处于目标状态')
  if (!taskTransitions[from].includes(to)) throw conflict('INVALID_STATE_TRANSITION', `任务不能从 ${from} 转为 ${to}`)
}

export function ensureSourceTransition(from: SourceStatus, to: SourceStatus) {
  if (from === to) throw conflict('INVALID_STATE_TRANSITION', '材料已经处于目标状态')
  if (!sourceReviewTransitions[from].includes(to)) throw conflict('INVALID_STATE_TRANSITION', `材料不能从 ${from} 转为 ${to}`)
}

export function requireVersion(actual: number, expected: number | undefined) {
  if (expected === undefined) throw preconditionFailed('缺少 If-Match 版本条件', { current_version: actual })
  if (actual !== expected) throw preconditionFailed('对象已被更新，请刷新后重试', { current_version: actual })
}

export function closeBlockers(store: { tasks: Map<string, { caseId: string; status: TaskStatus }>; sources: Map<string, { caseId: string; reviewStatus: SourceStatus }>; risks: Map<string, { caseId: string; acknowledged: boolean }> }, caseId: string) {
  const blockers: string[] = []
  if ([...store.tasks.values()].some(task => task.caseId === caseId && !['COMPLETED', 'CANCELLED'].includes(task.status))) blockers.push('办案任务尚未结束')
  if ([...store.sources.values()].some(source => source.caseId === caseId && ['SUBMITTED', 'SECURITY_CHECK', 'QUARANTINED', 'PARSING', 'REVIEW_REQUIRED', 'LOCAL'].includes(source.reviewStatus))) blockers.push('仍有待审核材料')
  if ([...store.risks.values()].some(risk => risk.caseId === caseId && !risk.acknowledged)) blockers.push('风险尚未复核')
  return blockers
}

export function writableCase(c: CaseRecord) {
  return c.state !== 'ARCHIVED' && c.state !== 'CLOSED'
}
