import { caseAxisApi, type CaseAxisApi } from './api'
import type { Activity, Appointment, Evidence, Fact, Practice, Risk, Store, Task, Tab } from './model'

type Obj = Record<string, unknown>
const arr = (value: unknown): Obj[] => Array.isArray(value) ? value.filter((x): x is Obj => !!x && typeof x === 'object') : []
const obj = (value: unknown): Obj => value && typeof value === 'object' && !Array.isArray(value) ? value as Obj : {}
const str = (value: unknown) => value === null || value === undefined ? '' : String(value)
const opt = (value: unknown) => value === null || value === undefined ? undefined : String(value)
const num = (value: unknown, fallback = 0) => typeof value === 'number' ? value : Number(value) || fallback

const reviewOf = (status: string): Evidence['status'] => {
  if (status === 'APPROVED' || status === 'LOCAL') return status
  if (status === 'REJECTED') return 'REJECTED'
  return 'PENDING_REVIEW'
}
const levelOf = (level: string): Risk['level'] => level === 'HIGH' ? '高' : level === 'MEDIUM' ? '中' : '低'
const supportOf = (status: string): Fact['support'] => {
  if (status === 'SUPPORTED') return 'SUPPORTED'
  if (status === 'PARTIALLY_SUPPORTED') return 'PARTIAL'
  if (status === 'CONFLICTED') return 'CONFLICTED'
  if (status === 'NEEDS_MORE_EVIDENCE') return 'NEEDS_MORE'
  return 'UNASSESSED'
}
const factReviewOf = (review: string): Fact['review'] => {
  if (review === 'LAWYER_ACCEPTED' || review === 'REJECTED' || review === 'RECHECK') return review
  return 'PENDING_REVIEW'
}

function toPractice(raw: Obj, issues: string[], sourceName: string, analysis?: Obj): Practice {
  const analysisSucceeded = str(analysis?.status) === 'SUCCEEDED'
  return {
    id: str(raw.case_id), title: str(raw.title), serial: str(raw.serial), cause: str(raw.cause),
    stage: str(raw.procedure_stage), state: str(raw.lifecycle_state) as Practice['state'],
    client: str(obj(raw.client).display_name ?? raw.client), opponent: str(obj(raw.opponent).display_name ?? raw.opponent),
    clientPartyId: opt(raw.client_party_id), opponentPartyId: opt(raw.opponent_party_id),
    role: str(raw.role), goal: str(raw.goal), position: !!(raw.client && raw.role && raw.goal),
    issues, owner: str(raw.owner_name ?? raw.owner_id), members: arr(raw.members).map(x => str(x)), memberIds: arr(raw.member_ids).map(x => str(x)),
    updated: str(raw.updated_at).slice(0, 16).replace('T', ' '), summary: str(raw.summary), memo: str(raw.memo),
    snapshot: num(raw.snapshot_version, 1), version: num(raw.version, 1), goalType: str(raw.goal_type), authorization: str(raw.authorization_scope),
    outcomes: opt(raw.outcomes), approvals: [], analysisAt: analysisSucceeded ? num(analysis?.snapshot_version, num(raw.snapshot_version, 1)) : undefined,
    analysisTime: analysisSucceeded ? str(analysis?.updated_at ?? analysis?.created_at) : undefined,
    analysisNote: analysisSucceeded ? '后端 Worker 已完成当前快照的确定性挖掘任务，请进入线索与事实模块继续人工复核。' : undefined,
    sampleVersion: 1,
  }
}

function activityKind(action: string): Tab {
  if (/SOURCE|UPLOAD|FACT|CORRECTION/.test(action)) return 'evidence'
  if (/TASK/.test(action)) return 'tasks'
  if (/MINING|AGENT|FINDING/.test(action)) return 'mining'
  if (/PARTY|REPRESENTATION|OBJECTIVE|POSITION/.test(action)) return 'parties'
  if (/CASE|LIFECYCLE|RISK/.test(action)) return 'overview'
  return 'history'
}

function toTask(raw: Obj): Task {
  return {
    id: str(raw.task_id), caseId: str(raw.case_id), title: str(raw.title), owner: str(raw.owner_id),
    type: str(raw.type), status: str(raw.status) as Task['status'], version: num(raw.version, 1), due: str(raw.due_at ?? raw.created_at).slice(0, 16).replace('T', ' '),
    urgent: str(raw.priority) === 'URGENT', reason: str(raw.reason), standard: str(raw.deliverable_standard),
    source: opt(raw.source_id), issue: opt(raw.issue_id), result: opt(raw.result), history: [],
  }
}

function toEvidence(raw: Obj): Evidence {
  const status = str(raw.review_status)
  return {
    id: str(raw.source_id), caseId: str(raw.case_id), name: str(raw.original_filename), file: str(raw.original_filename),
    category: str(raw.category), source: str(raw.submitter_id), locator: str(raw.locator_summary),
    received: str(raw.created_at).slice(0, 16).replace('T', ' '), date: str(raw.formed_at ?? raw.created_at).slice(0, 10),
    quote: str(raw.quote), before: '', after: '', version: num(raw.version, 1), status: reviewOf(status),
    purpose: '', carrier: str(raw.carrier), correction: opt(raw.correction_text), reason: opt(raw.review_reason),
    bytes: num(raw.bytes), previous: [],
  }
}

function toFact(raw: Obj): Fact {
  return {
    id: str(raw.fact_id), caseId: str(raw.case_id), when: str(raw.when), title: str(raw.title),
    sources: arr(raw.source_ids).map(x => str(x)), contrary: arr(raw.contrary_source_ids).map(x => str(x)),
    support: supportOf(str(raw.support_status)), review: factReviewOf(str(raw.review_status)),
    note: str(raw.note), version: num(raw.version, 1),
  }
}

function toRisk(raw: Obj): Risk {
  return {
    id: str(raw.risk_id), caseId: str(raw.case_id), title: str(raw.title), level: levelOf(str(raw.level)),
    type: str(raw.category), detail: str(raw.detail), advice: str(raw.advice),
    source: str(arr(raw.source_ids)[0]), acknowledged: Boolean(raw.acknowledged), version: num(raw.version, 1),
  }
}

function toActivity(raw: Obj): Activity {
  return {
    id: str(raw.id), caseId: str(raw.case_id), who: str(raw.actor_id), what: str(raw.action),
    at: str(raw.occurred_at).slice(0, 16).replace('T', ' '), kind: activityKind(str(raw.action)), detail: opt(raw.reason),
  }
}

function toAppointment(raw: Obj): Appointment {
  return { id: str(raw.calendar_id ?? raw.id), caseId: str(raw.case_id), title: str(raw.title), time: str(raw.start_at ?? raw.time), end: str(raw.end_at ?? raw.start_at ?? raw.time), where: str(raw.where ?? ''), type: str(raw.kind ?? raw.type ?? 'TASK') }
}

/** 从后端 /v1 接口读取并组装前端 Store 视图模型，不触碰演示数据与 sessionStorage。 */
export async function fetchLiveStore(api: CaseAxisApi = caseAxisApi): Promise<Store> {
  const optional = async <T>(path: string, fallback: T) => {
    try { return await api.request<T>(path) } catch { return fallback }
  }
  const [meResponse, casePage, workbench, events, calendarPage, notifications] = await Promise.all([
    optional<{ user: Obj }>('/v1/auth/me', { user: {} }),
    api.request<Obj>('/v1/cases?limit=200'),
    api.request<Obj>('/v1/workbench'),
    api.request<{ items: Obj[] }>('/v1/workbench/events?limit=200'),
    optional<{ items: Obj[] }>('/v1/workbench/calendar?limit=500', { items: [] }),
    optional<{ notification_ids: string[] }>('/v1/notifications/read', { notification_ids: [] }),
  ])

  const rawCases = arr(casePage.items)
  const cases: Practice[] = []
  const tasks: Task[] = []
  const files: Evidence[] = []
  const facts: Fact[] = []
  const risks: Risk[] = []
  const calendar: Appointment[] = arr(calendarPage.items).map(toAppointment)
  const eventsList: Activity[] = arr(events.items).map(toActivity)

  for (const raw of rawCases) {
    const caseId = str(raw.case_id)
    const [detail, sources, caseFacts, caseRisks, caseTasks, issues, caseEvents, latestMining, legalReviews, strategyApprovals] = await Promise.all([
      api.request<Obj>(`/v1/cases/${caseId}`),
      api.request<{ items: Obj[] }>(`/v1/cases/${caseId}/sources?limit=200`),
      api.request<{ items: Obj[] }>(`/v1/cases/${caseId}/facts?limit=200`),
      api.request<{ items: Obj[] }>(`/v1/cases/${caseId}/risks?limit=200`),
      api.request<{ items: Obj[] }>(`/v1/tasks?case_id=${encodeURIComponent(caseId)}&limit=200`),
      api.request<{ items: Obj[] }>(`/v1/cases/${caseId}/issues`),
      api.request<{ items: Obj[] }>(`/v1/cases/${caseId}/audit-events?limit=100`),
      api.request<{ item?: Obj }>(`/v1/cases/${caseId}/mining-runs/latest`),
      optional<{ items: Obj[] }>(`/v1/cases/${caseId}/legal-reviews`, { items: [] }),
      optional<{ items: Obj[] }>(`/v1/cases/${caseId}/strategy-approvals`, { items: [] }),
    ])
    const practice = toPractice(detail, arr(issues.items).map(x => str(x.title)), str(detail.serial), obj(latestMining.item))
    const latestLegal = arr(legalReviews.items).find(item => str(item.status) === 'APPROVED')
    if (latestLegal) {
      practice.lawReview = num(latestLegal.snapshot_id === detail.snapshot_id ? detail.snapshot_version : 0)
      practice.lawRecord = { source: str(latestLegal.rule_package_id), date: str(latestLegal.updated_at).slice(0, 10), note: str(latestLegal.reasoning) }
    }
    practice.approvals = arr(strategyApprovals.items).filter(item => str(item.status) === 'APPROVED').map(item => ({ plan: str(item.plan_key), at: str(item.updated_at), snapshot: num(detail.snapshot_version), note: str(item.note), by: str(item.approved_by) }))
    const sourceItems = arr(sources.items)
    const sourceById = new Map(sourceItems.map(item => [str(item.source_id), item]))
    files.push(...sourceItems.map(item => {
      const evidence = toEvidence(item)
      const previous: Evidence['previous'] = []
      let parent = opt(item.previous_version_id)
      while (parent) {
        const previousItem = sourceById.get(parent)
        if (!previousItem) break
        previous.push({ version: num(previousItem.version, 1), text: str(previousItem.correction_text ?? previousItem.quote), reason: str(previousItem.review_reason) })
        parent = opt(previousItem.previous_version_id)
      }
      evidence.previous = previous
      return evidence
    }))
    facts.push(...arr(caseFacts.items).map(toFact))
    risks.push(...arr(caseRisks.items).map(toRisk))
    const caseTaskItems = arr(caseTasks.items)
    tasks.push(...caseTaskItems.map(toTask))
    eventsList.unshift(...arr(caseEvents.items).map(toActivity))
    const historyResponses = await Promise.all(caseTaskItems.map(async item => [str(item.task_id), await optional<{ items: Obj[] }>(`/v1/tasks/${encodeURIComponent(str(item.task_id))}/history`, { items: [] })] as const))
    const historyMap = new Map(historyResponses)
    for (const task of tasks.filter(item => item.caseId === caseId)) {
      task.history = arr(historyMap.get(task.id)?.items).map(item => [str(item.from), str(item.to), str(item.note)].filter(Boolean).join(' → '))
    }
    const runId = opt(latestMining.item?.run_id)
    if (runId) {
      const findingResponse = await optional<{ items: Obj[] }>(`/v1/cases/${caseId}/mining-runs/${encodeURIComponent(runId)}/findings`, { items: [] })
      practice.findings = arr(findingResponse.items).map(item => ({
        id: str(item.id), category: str(item.category), title: str(item.title), reasoningSummary: str(item.reasoning_summary),
        sourceIds: arr(item.source_ids).map(x => str(x)), factIds: arr(item.fact_ids).map(x => str(x)),
        reviewStatus: str(item.review_status), snapshotId: str(item.snapshot_id),
      }))
    }
    cases.push(practice)
  }

  for (const item of arr(workbench.tasks)) {
    if (!tasks.some(t => t.id === str(item.task_id))) tasks.push(toTask(item))
  }
  for (const item of arr(workbench.risks)) {
    if (!risks.some(r => r.id === str(item.risk_id))) risks.push(toRisk(item))
  }
  for (const item of arr(workbench.reviews)) {
    if (!files.some(f => f.id === str(item.id)) && str(item.type) === 'source') {
      files.push({ id: str(item.id), caseId: str(item.case_id), name: str(item.title), file: str(item.title), category: '', source: '', locator: '', received: '', date: '', quote: '', before: '', after: '', version: 1, status: 'PENDING_REVIEW', purpose: '', carrier: '' })
    }
  }

  return {
    schema: 2, cases, tasks, files, risks, calendar, facts,
    events: eventsList, notificationsRead: arr(notifications.notification_ids).map(x => str(x)), recent: cases.slice(0, 4).map(c => c.id),
    agent: true, drafts: true,
    currentUser: {
      id: str(meResponse.user.userId ?? meResponse.user.id), name: str(meResponse.user.name), email: str(meResponse.user.email),
      role: str(meResponse.user.role), team: opt(meResponse.user.team), tenantId: opt(meResponse.user.tenantId),
    },
  }
}
