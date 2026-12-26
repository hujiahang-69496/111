import type {
  AgentGrant, AuditEvent, CaseRecord, FactRecord, FindingRecord, IdempotencyRecord, JobRecord, Objective, OutboxEvent, Party,
  Representation, RiskRecord, SourceRecord, TaskRecord, UploadSession, User, RefreshSession, LegalReviewRecord, StrategyApprovalRecord, DocumentRecord, ConfirmationTokenRecord, Department, ClientSubmission,
} from './types'
import { id, nowIso } from './utils'

export class MemoryStore {
  readonly users = new Map<string, User>()
  readonly departments = new Map<string, Department>()
  readonly clientSubmissions = new Map<string, ClientSubmission>()
  readonly parties = new Map<string, Party>()
  readonly representations = new Map<string, Representation>()
  readonly objectives = new Map<string, Objective>()
  readonly cases = new Map<string, CaseRecord>()
  readonly sources = new Map<string, SourceRecord>()
  readonly uploads = new Map<string, UploadSession>()
  readonly facts = new Map<string, FactRecord>()
  readonly risks = new Map<string, RiskRecord>()
  readonly tasks = new Map<string, TaskRecord>()
  readonly jobs = new Map<string, JobRecord>()
  readonly issues = new Map<string, import('./types').Issue>()
  readonly findings = new Map<string, FindingRecord>()
  readonly grants = new Map<string, AgentGrant>()
  readonly legalReviews = new Map<string, LegalReviewRecord>()
  readonly strategyApprovals = new Map<string, StrategyApprovalRecord>()
  readonly documents = new Map<string, DocumentRecord>()
  readonly confirmations = new Map<string, ConfirmationTokenRecord>()
  readonly audits: AuditEvent[] = []
  readonly outbox: OutboxEvent[] = []
  readonly idempotency = new Map<string, IdempotencyRecord>()
  readonly notificationsRead = new Set<string>()
  readonly refreshSessions = new Map<string, RefreshSession>()
  readonly loginAttempts = new Map<string, { count: number; windowStartedAt: number }>()

  constructor() {
    this.seed()
  }

  protected seed() {
    const tenantId = 'tenant_demo'
    const users: Array<Omit<User, 'passwordHash'>> = [
      { id: 'u_chen', tenantId, name: '陈予安', email: 'chen@example.local', role: 'LEAD_LAWYER', team: '民商事一部', active: true },
      { id: 'u_lin', tenantId, name: '林知夏', email: 'lin@example.local', role: 'LAWYER', team: '民商事一部', active: true },
      { id: 'u_xu', tenantId, name: '许嘉宁', email: 'xu@example.local', role: 'ASSISTANT', team: '民商事一部', active: true },
      { id: 'u_zhou', tenantId, name: '周衡', email: 'zhou@example.local', role: 'LAWYER', team: '争议解决部', active: true },
      { id: 'u_lu', tenantId, name: '陆青', email: 'lu@example.local', role: 'CASE_ADMIN', team: '业务支持部', active: true },
      { id: 'u_cheng', tenantId, name: '程文', email: 'cheng@example.local', role: 'ORG_ADMIN', team: '综合管理部', active: true },
      { id: 'u_client', tenantId, name: '张明远（客户）', email: 'client@example.local', role: 'CLIENT', team: '客户', clientCaseIds: ['c1'], active: true },
    ]
    for (const user of users) this.users.set(user.id, { ...user, passwordHash: 'demo-password' })
    this.departments.set('dept_civil', { id: 'dept_civil', tenantId, name: '民商事一部', active: true, createdAt: nowIso() })
    this.departments.set('dept_dispute', { id: 'dept_dispute', tenantId, name: '争议解决部', active: true, createdAt: nowIso() })

    const party = (displayName: string, partyType: Party['partyType']): Party => {
      const record = { id: id('party'), tenantId, displayName, partyType, createdAt: nowIso() }
      this.parties.set(record.id, record)
      return record
    }
    const client = party('张明远', 'PERSON')
    const opponent = party('李文博', 'PERSON')
    const buyer = party('星澜科技', 'ORGANIZATION')
    const seller = party('远山实业', 'ORGANIZATION')

    const caseRecord: CaseRecord = {
      id: 'c1', tenantId, serial: 'AX-2026-128', title: '张明远诉李文博民间借贷纠纷', cause: '民间借贷纠纷', procedureStage: '一审',
      state: 'ACTIVE', ownerId: 'u_chen', memberIds: ['u_chen', 'u_lin', 'u_xu'], clientPartyId: client.id, opponentPartyId: opponent.id,
      role: '原告', goal: '核清 50 万元款项的性质及返还情况，保留协商空间。', goalType: '结果目标', authorizationScope: '一般授权',
      issueIds: ['issue_c1_1', 'issue_c1_2', 'issue_c1_3'], version: 1, snapshotId: 'snap_c1_1', snapshotVersion: 1,
      createdAt: nowIso(), updatedAt: nowIso(),
    }
    this.cases.set(caseRecord.id, caseRecord)
    for (const [position, title] of ['款项性质', '转账事实', '返还金额'].entries()) {
      const issueId = `issue_c1_${position + 1}`
      this.issues.set(issueId, { id: issueId, tenantId, caseId: 'c1', title, position })
    }
    const secondCase: CaseRecord = {
      id: 'c2', tenantId, serial: 'AX-2026-125', title: '星澜科技与远山实业买卖合同纠纷', cause: '买卖合同纠纷', procedureStage: '一审',
      state: 'ACTIVE', ownerId: 'u_chen', memberIds: ['u_chen', 'u_zhou'], clientPartyId: buyer.id, opponentPartyId: seller.id,
      role: '原告', goal: '核实交货、验收和付款记录，明确剩余应收款。', goalType: '结果目标', authorizationScope: '一般授权',
      issueIds: ['issue_c2_1'], version: 1, snapshotId: 'snap_c2_1', snapshotVersion: 1,
      createdAt: nowIso(), updatedAt: nowIso(),
    }
    this.cases.set(secondCase.id, secondCase)
    this.issues.set('issue_c2_1', { id: 'issue_c2_1', tenantId, caseId: 'c2', title: '交货与验收是否完成', position: 0 })

    const sources: SourceRecord[] = [
      { id: 'e1', tenantId, caseId: 'c1', originalFilename: '转账回单_0312.pdf', sha256: 'demo-e1', bytes: 42000, sourceType: 'PDF_TEXT', submitterId: 'u_chen', category: '凭证流水', carrier: '电子原件', locatorSummary: '第 1 页 · 交易明细第 1 行', quote: '转账金额 500,000.00 元，收款人李文博。', parseStatus: 'SUCCEEDED', reviewStatus: 'APPROVED', securityStatus: 'PASSED', version: 1, createdAt: nowIso(), updatedAt: nowIso() },
      { id: 'e2', tenantId, caseId: 'c1', originalFilename: '微信对话_0311.png', sha256: 'demo-e2', bytes: 82000, sourceType: 'IMAGE', submitterId: 'u_xu', category: '聊天与函件', carrier: '原机待核', locatorSummary: '截图 01 · 消息 #58', quote: '先借我五十万周转一下，下半年给你。', parseStatus: 'MANUAL_REVIEW', reviewStatus: 'APPROVED', securityStatus: 'PASSED', version: 1, createdAt: nowIso(), updatedAt: nowIso() },
      { id: 'e3', tenantId, caseId: 'c1', originalFilename: '微信对话_0608.png', sha256: 'demo-e3', bytes: 79000, sourceType: 'IMAGE', submitterId: 'u_xu', category: '聊天与函件', carrier: '原机待核', locatorSummary: '截图 02 · 消息 #68', quote: '我一直说这五十万是项目投资款。', parseStatus: 'MANUAL_REVIEW', reviewStatus: 'REVIEW_REQUIRED', securityStatus: 'PASSED', version: 1, createdAt: nowIso(), updatedAt: nowIso() },
      { id: 'e4', tenantId, caseId: 'c1', originalFilename: '微信对话_1020.pdf', sha256: 'demo-e4', bytes: 52000, sourceType: 'PDF_TEXT', submitterId: 'u_xu', category: '聊天与函件', carrier: '截图复印件', locatorSummary: '第 3 页 · 消息 #105', quote: '已还 10 万，剩 40 万年底处理。', parseStatus: 'SUCCEEDED', reviewStatus: 'REVIEW_REQUIRED', securityStatus: 'PASSED', version: 1, createdAt: nowIso(), updatedAt: nowIso() },
    ]
    sources.forEach(source => this.sources.set(source.id, source))

    this.facts.set('f1', { id: 'f1', tenantId, caseId: 'c1', title: '李文博在微信中提出借款周转', when: '2025-03-11', note: '原话涉及借款，需与后续有关项目的对话一并理解。', sourceIds: ['e2'], contrarySourceIds: ['e3'], review: 'LAWYER_ACCEPTED', support: 'PARTIALLY_SUPPORTED', version: 1 })
    this.facts.set('f2', { id: 'f2', tenantId, caseId: 'c1', title: '张明远向李文博账户转入 50 万元', when: '2025-03-12', note: '限于回单记录的转付行为，资金用途另行判断。', sourceIds: ['e1'], contrarySourceIds: [], review: 'LAWYER_ACCEPTED', support: 'SUPPORTED', version: 1 })
    this.facts.set('f3', { id: 'f3', tenantId, caseId: 'c1', title: '李文博将该笔款项表述为项目投资款', when: '2025-06-08', note: '确认存在这条表述，保留与此前聊天不一致的部分。', sourceIds: ['e3'], contrarySourceIds: ['e2'], review: 'RECHECK', support: 'CONFLICTED', version: 1 })

    this.risks.set('r1', { id: 'r1', tenantId, caseId: 'c1', title: '借款性质存在相反表述', level: 'HIGH', category: '证据', sourceIds: ['e2', 'e3'], detail: '现有聊天出现借款与投资款两种表述。', advice: '核查缺失消息及项目往来。', acknowledged: false, version: 1 })
    this.tasks.set('t1', { id: 't1', tenantId, caseId: 'c1', title: '核对 50 万元转账凭证及资金流向', type: '证据收集', ownerId: 'u_chen', dueAt: new Date(Date.now() + 4 * 60 * 60 * 1000).toISOString(), reason: '核实收款账户、交易时间及转账附言。', deliverableStandard: '列出交易编号、收付款人和关联回单。', priority: 'URGENT', status: 'IN_PROGRESS', sourceIds: ['e1'], version: 1, history: [] })
    this.tasks.set('t2', { id: 't2', tenantId, caseId: 'c1', title: '补充缺失的微信聊天记录', type: '证据收集', ownerId: 'u_lin', dueAt: new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString(), reason: '截图 #59 与 #67 之间缺少原始上下文。', deliverableStandard: '补录缺失消息并核实账号主体。', priority: 'HIGH', status: 'READY', sourceIds: ['e2'], version: 1, history: [] })
  }

  getUserByEmail(email: string) { return [...this.users.values()].find(user => user.email.toLowerCase() === email.toLowerCase()) }
  getCase(idValue: string) { return this.cases.get(idValue) }
  getSource(idValue: string) { return this.sources.get(idValue) }
  getJob(idValue: string) { return this.jobs.get(idValue) }
}
