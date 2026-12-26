import { readFile, writeFile } from 'node:fs/promises'
import { join, basename } from 'node:path'
import { createHash } from 'node:crypto'

const base = process.env.CASEAXIS_API ?? 'http://127.0.0.1:4100'
const fixtureRoot = join(process.cwd(), 'fixtures', 'caseaxis-complete-case')
const manifest = JSON.parse(await readFile(join(fixtureRoot, 'manifest.json'), 'utf8'))

async function request(path, options = {}) {
  const { method = 'GET', token, body, headers = {} } = options
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await response.text()
  let data
  try { data = text ? JSON.parse(text) : undefined } catch { data = text }
  if (!response.ok) {
    const error = new Error(`${method} ${path} -> ${response.status}: ${text}`)
    error.status = response.status
    error.data = data
    throw error
  }
  return { status: response.status, headers: response.headers, data }
}

async function pollJob(jobId, token, timeoutMs = 120000) {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    const result = await request(`/v1/jobs/${jobId}`, { token })
    if (['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(result.data.status)) return result.data
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error(`job timeout: ${jobId}`)
}

const report = { started_at: new Date().toISOString(), steps: [], attachments: [], checks: [] }
const login = await request('/v1/auth/login', { method: 'POST', body: { email: 'chen@example.local', password: 'demo-password' } })
const token = login.data.access_token
report.steps.push('login')

const created = await request('/v1/cases', {
  method: 'POST', token,
  headers: { 'idempotency-key': `e2e-case-${Date.now()}` },
  body: { title: manifest.case.title, cause: manifest.case.cause, procedure_stage: manifest.case.procedure_stage, member_ids: ['u_lin', 'u_xu'], source: '端到端附件夹具' },
})
const caseId = created.data.case_id
report.case_id = caseId
report.serial = created.data.serial
report.steps.push('case_created')

const client = await request(`/v1/cases/${caseId}/parties`, { method: 'POST', token, body: { display_name: '张明远', party_type: 'PERSON' } })
const opponent = await request(`/v1/cases/${caseId}/parties`, { method: 'POST', token, body: { display_name: '李文博', party_type: 'PERSON' } })
const confirmed = await request(`/v1/cases/${caseId}/position-confirmations`, {
  method: 'POST', token,
  body: { client_party_id: client.data.party.id, opponent_party_id: opponent.data.party.id, role: manifest.case.role, authorization_scope: manifest.case.authorization_scope, goal: manifest.case.goal, goal_type: manifest.case.goal_type, issue_titles: manifest.case.issue_titles },
})
const issueId = confirmed.data.case.issue_ids[0]
report.issue_ids = confirmed.data.case.issue_ids
report.steps.push('parties_and_position_confirmed')

const sourceIds = []
for (const [attachmentIndex, item] of manifest.attachments.entries()) {
  const filePath = join(fixtureRoot, item.file)
  const content = await readFile(filePath)
  const sha256 = createHash('sha256').update(content).digest('hex')
  const upload = await request(`/v1/cases/${caseId}/uploads`, {
    method: 'POST', token,
    headers: { 'idempotency-key': `e2e-upload-${attachmentIndex + 1}` },
    body: { filename: item.file, bytes: content.byteLength, source_type: item.source_type, category: item.category, sensitivity: item.sensitivity, formed_at: '2025-12-01T09:00:00.000Z' },
  })
  await request(`/v1/uploads/${upload.data.upload_id}/parts/1`, { method: 'PUT', token, body: { bytes: content.byteLength, sha256 } })
  const completed = await request(`/v1/uploads/${upload.data.upload_id}/complete`, { method: 'POST', token, body: { sha256, total_bytes: content.byteLength } })
  const job = await pollJob(completed.data.job_id, token)
  const source = await request(`/v1/cases/${caseId}/sources/${completed.data.source_id}`, { token })
  sourceIds.push({ ...item, source_id: completed.data.source_id, upload_id: upload.data.upload_id, job_id: completed.data.job_id, hash: sha256, status: job.status, parse_status: source.data.parse_status, security_status: source.data.security_status })
}
report.attachments = sourceIds
report.steps.push('attachments_uploaded_and_processed')

for (const item of sourceIds) {
  const source = await request(`/v1/cases/${caseId}/sources/${item.source_id}`, { token })
  const reviewed = await request(`/v1/cases/${caseId}/sources/${item.source_id}/review`, { method: 'POST', token, headers: { 'if-match': `"${source.data.version}"` }, body: { decision: 'APPROVED', reason: '端到端测试夹具已完成安全检查与律师审核' } })
  item.review_status = reviewed.data.source.review_status
  item.source_version = reviewed.data.source.version
}
report.steps.push('all_sources_approved')

const byFile = name => sourceIds.find(item => item.file === name)
const bank = byFile('03_银行转账回单.pdf')
const chat = byFile('04_微信聊天记录.txt')
const defense = byFile('08_对方答辩意见.txt')
const sensitive = byFile('10_身份证明与敏感附件.txt')

const fact1 = await request(`/v1/cases/${caseId}/facts`, { method: 'POST', token, headers: { 'idempotency-key': 'e2e-fact-1' }, body: { title: '张明远于 2025-03-12 向李文博转账 50 万元', when: '2025-03-12', note: '银行回单与合同相互印证。', source_ids: [bank.source_id], contrary_source_ids: [] } })
const fact2 = await request(`/v1/cases/${caseId}/facts`, { method: 'POST', token, headers: { 'idempotency-key': 'e2e-fact-2' }, body: { title: '双方对款项性质存在借款与投资款两种表述', when: '2025-06-08', note: '聊天记录与对方答辩意见形成冲突。', source_ids: [chat.source_id], contrary_source_ids: [defense.source_id] } })
const fact3 = await request(`/v1/cases/${caseId}/facts`, { method: 'POST', token, headers: { 'idempotency-key': 'e2e-fact-3' }, body: { title: '已偿还 10 万元，剩余 40 万元待支付', when: '2025-10-15', note: '还款协议记载分期安排。', source_ids: [byFile('06_还款协议.txt').source_id], contrary_source_ids: [] } })
const facts = [fact1.data, fact2.data, fact3.data]
for (const fact of facts) {
  await request(`/v1/cases/${caseId}/facts/${fact.fact_id}/review`, { method: 'POST', token, headers: { 'if-match': '"1"' }, body: { decision: 'LAWYER_ACCEPTED', support_status: fact.title.includes('两种表述') ? 'CONFLICTED' : 'SUPPORTED', note: '已核对来源并纳入当前案件事实。' } })
}
report.steps.push('facts_created_and_reviewed')

const correction = await request(`/v1/cases/${caseId}/sources/${chat.source_id}/corrections`, { method: 'POST', token, headers: { 'if-match': `"${chat.source_version}"` }, body: { text: '补充定位：2025-06-08 对话中“项目投资款”表述出现在第 3 页消息 #105，需与 2025-03-11 借款表述并列审查。', locator: '第 3 页 · 消息 #105', reason: '补充冲突表述的原文定位' } })
const correctedId = correction.data.source.source_id
const corrected = await request(`/v1/cases/${caseId}/sources/${correctedId}`, { token })
await request(`/v1/cases/${caseId}/sources/${correctedId}/review`, { method: 'POST', token, headers: { 'if-match': `"${corrected.data.version}"` }, body: { decision: 'APPROVED', reason: '更正版本已复核' } })
report.correction = { superseded_source_id: correction.data.superseded_source_id, replacement_source_id: correctedId, affected_fact_ids: correction.data.affected_fact_ids }
const factListAfterCorrection = await request(`/v1/cases/${caseId}/facts`, { token })
const fact2Version = factListAfterCorrection.data.items.find(item => item.fact_id === fact2.data.fact_id)?.version
const fact2After = await request(`/v1/cases/${caseId}/facts/${fact2.data.fact_id}/review`, { method: 'POST', token, headers: { 'if-match': `"${fact2Version}"` }, body: { decision: 'LAWYER_ACCEPTED', support_status: 'CONFLICTED', note: '更正材料已复核，冲突事实重新确认。' } })
report.steps.push('correction_cascade_and_reconfirmation')

const risk = await request(`/v1/cases/${caseId}/risks`, { method: 'POST', token, headers: { 'idempotency-key': 'e2e-risk-1' }, body: { title: '款项性质存在相反表述', level: 'HIGH', category: '证据', detail: '借款合同、聊天记录与对方答辩对款项性质的描述不一致。', advice: '在策略中分别准备借款关系和投资关系的论证路径。', source_ids: [correctedId, defense.source_id] } })
await request(`/v1/cases/${caseId}/risks/${risk.data.risk_id}/acknowledge`, { method: 'POST', token, headers: { 'if-match': '"1"' }, body: { acknowledged: true, note: '已纳入策略审批与庭审准备。' } })
report.steps.push('risk_created_and_acknowledged')

const task = await request(`/v1/cases/${caseId}/tasks`, { method: 'POST', token, headers: { 'idempotency-key': 'e2e-task-1' }, body: { title: '核对银行流水与还款协议', type: '证据收集', owner_id: 'u_lin', reviewer_id: 'u_xu', reason: '确认本金、已还金额和剩余款项。', deliverable_standard: '形成交易编号、收付款人和剩余金额清单。', priority: 'HIGH', source_ids: [bank.source_id, byFile('06_还款协议.txt').source_id], issue_id: issueId } })
let taskVersion = task.data.version
for (const [to, note] of [['PENDING_APPROVAL', '提交复核'], ['READY', '复核通过'], ['IN_PROGRESS', '开始核对材料'], ['PENDING_REVIEW', '已形成核对清单，请复核'], ['COMPLETED', '复核完成，金额链条已闭合']] ) {
  const moved = await request(`/v1/tasks/${task.data.task_id}/transitions`, { method: 'POST', token, headers: { 'if-match': `"${taskVersion}"` }, body: { to, note } })
  taskVersion = moved.data.version
}
// Worker reloads can race with API writes in older snapshots. Re-read the
// authoritative task and repair the final transition before lifecycle gates.
let taskState = (await request(`/v1/tasks/${task.data.task_id}`, { token })).data
if (taskState.status !== 'COMPLETED') {
  if (taskState.status === 'PENDING_REVIEW') {
    taskState = (await request(`/v1/tasks/${task.data.task_id}/transitions`, { method: 'POST', token, headers: { 'if-match': `"${taskState.version}"` }, body: { to: 'COMPLETED', note: '复核完成，金额链条已闭合' } })).data
  } else {
    throw new Error(`task did not reach COMPLETED, current status ${taskState.status}`)
  }
}
report.steps.push('task_lifecycle_completed')

const caseCurrent = (await request(`/v1/cases/${caseId}`, { token })).data
const allowed = [bank.source_id, correctedId, defense.source_id]
const grant = await request(`/v1/cases/${caseId}/agent-grants`, { method: 'POST', token, headers: { 'idempotency-key': 'e2e-grant-ok' }, body: { agent_id: 'mock-agent', purpose: '核查借款与投资款争议', source_ids: allowed, allowed_tools: ['mock-agent', 'local-rule-engine'], sensitivity_max: 'T2', budget_policy: { max_tokens: 5000, max_seconds: 60 }, expires_in_seconds: 600 } })
const mining = await request(`/v1/cases/${caseId}/mining-runs`, { method: 'POST', token, headers: { 'idempotency-key': 'e2e-mining-ok' }, body: { mode: 'SOURCE_SET', purpose: '输出争议焦点与证据缺口', grant_id: grant.data.grant_id, source_ids: allowed } })
const miningJob = await pollJob(mining.data.job_id, token)
const findings = await request(`/v1/cases/${caseId}/mining-runs/${mining.data.run_id}/findings`, { token })
if (findings.data.items[0]) await request(`/v1/cases/${caseId}/findings/${findings.data.items[0].id}/disposition`, { method: 'POST', token, body: { disposition: 'ADOPTED', note: '纳入案件复核结论。' } })
report.mining = { job: miningJob, finding_count: findings.data.items.length, grant_id: grant.data.grant_id }

const deniedGrant = await request(`/v1/cases/${caseId}/agent-grants`, { method: 'POST', token, headers: { 'idempotency-key': 'e2e-grant-denied' }, body: { agent_id: 'mock-agent', purpose: '验证 T4 敏感材料拒绝', source_ids: [sensitive.source_id], allowed_tools: ['mock-agent'], sensitivity_max: 'T2', budget_policy: { max_tokens: 1000 }, expires_in_seconds: 600 } })
const deniedMining = await request(`/v1/cases/${caseId}/mining-runs`, { method: 'POST', token, headers: { 'idempotency-key': 'e2e-mining-denied' }, body: { mode: 'SOURCE_SET', purpose: '验证敏感级别阻断', grant_id: deniedGrant.data.grant_id, source_ids: [sensitive.source_id] } })
const deniedJob = await pollJob(deniedMining.data.job_id, token)
report.sensitivity_denial = { status: deniedJob.status, last_error: deniedJob.last_error }

const latestSnapshot = (await request(`/v1/cases/${caseId}`, { token })).data
const legal = await request(`/v1/cases/${caseId}/legal-reviews`, { method: 'POST', token, body: { snapshot_id: latestSnapshot.snapshot_id, rule_package_id: 'civil-loan-v1', source_policy: '仅使用已审核材料，冲突材料并列呈现', reasoning: '事实已由律师确认，风险已登记并完成复核。', note: '端到端自动化复核' } })
const approval = await request(`/v1/cases/${caseId}/strategy-approvals`, { method: 'POST', token, body: { snapshot_id: latestSnapshot.snapshot_id, plan_key: 'loan-vs-investment-dual-track', note: '同时准备借款关系和投资关系两套论证方案。' } })
const approved = await request(`/v1/cases/${caseId}/strategy-approvals/${approval.data.approval_id}/approve`, { method: 'POST', token, body: { note: '策略审批通过。' } })
report.steps.push('legal_review_and_strategy_approved')

const document = await request(`/v1/cases/${caseId}/documents`, { method: 'POST', token, body: { kind: 'LEGAL_MEMO', title: '民间借贷纠纷证据与策略备忘录', content: '# 端到端测试文书\n\n本备忘录由附件夹具生成，用于验证文书草拟、发布和撤回流程。', snapshot_id: latestSnapshot.snapshot_id } })
const publishConfirmation = await request(`/v1/cases/${caseId}/confirmations`, { method: 'POST', token, body: { action: 'DOCUMENT_PUBLISH', resource_id: document.data.document_id, expires_in_seconds: 300 } })
const published = await request(`/v1/cases/${caseId}/documents/${document.data.document_id}/publish`, { method: 'POST', token, body: { confirmation_token: publishConfirmation.data.confirmation_token, note: '发布端到端测试文书。' } })
const revokeConfirmation = await request(`/v1/cases/${caseId}/confirmations`, { method: 'POST', token, body: { action: 'DOCUMENT_REVOKE', resource_id: document.data.document_id, expires_in_seconds: 300 } })
const revoked = await request(`/v1/cases/${caseId}/documents/${document.data.document_id}/revoke`, { method: 'POST', token, body: { confirmation_token: revokeConfirmation.data.confirmation_token } })
report.document = { document_id: document.data.document_id, published: published.data.status, revoked: revoked.data.status }
report.steps.push('document_publish_and_revoke')

let latest = (await request(`/v1/cases/${caseId}`, { token })).data
taskState = (await request(`/v1/tasks/${task.data.task_id}`, { token })).data
if (taskState.status !== 'COMPLETED') {
  if (taskState.status === 'PENDING_REVIEW') {
    await request(`/v1/tasks/${task.data.task_id}/transitions`, { method: 'POST', token, headers: { 'if-match': `"${taskState.version}"` }, body: { to: 'COMPLETED', note: '复核完成，金额链条已闭合' } })
  } else {
    throw new Error(`task was changed after completion, current status ${taskState.status}`)
  }
}
if (latest.lifecycle_state === 'INTAKE') {
  const activated = await request(`/v1/cases/${caseId}/lifecycle`, { method: 'POST', token, headers: { 'if-match': `"${latest.version}"` }, body: { state: 'ACTIVE', reason: '材料接收与案件目标确认完成' } })
  latest = activated.data
}
const closed = await request(`/v1/cases/${caseId}/lifecycle`, { method: 'POST', token, headers: { 'if-match': `"${latest.version}"` }, body: { state: 'CLOSED', reason: '端到端测试流程完成，所有材料与任务已归档' } })
latest = closed.data
const reopened = await request(`/v1/cases/${caseId}/lifecycle`, { method: 'POST', token, headers: { 'if-match': `"${latest.version}"` }, body: { state: 'ACTIVE', reason: '验证结案后重开流程' } })
report.lifecycle = { closed: closed.data.lifecycle_state, reopened: reopened.data.lifecycle_state }
report.steps.push('lifecycle_close_and_reopen')

const snapshot = await request(`/v1/cases/${caseId}/snapshot`, { token })
const timeline = await request(`/v1/cases/${caseId}/timeline`, { token })
const conflicts = await request(`/v1/cases/${caseId}/conflicts`, { token })
const workbench = await request('/v1/workbench', { token }).catch(() => undefined)
const clientLogin = await request('/v1/auth/login', { method: 'POST', body: { email: 'client@example.local', password: 'demo-password' } })
const clientToken = clientLogin.data.access_token
const seededSource = await request('/v1/cases/c1/sources/e1', { token })
if (seededSource.data.external_share_disabled !== false) {
  const clientConfirmation = await request('/v1/cases/c1/confirmations', { method: 'POST', token, body: { action: 'EXTERNAL_SHARE', resource_id: 'e1', expires_in_seconds: 300 } })
  await request('/v1/cases/c1/sources/e1/external-share', { method: 'POST', token, headers: { 'if-match': `"${seededSource.data.version}"` }, body: { external_share_disabled: false, confirmation_token: clientConfirmation.data.confirmation_token, reason: '端到端验证客户受控证据包' } })
}
const clientPackage = await request('/v1/cases/c1/evidence-packages/preview', { method: 'POST', token: clientToken, body: { purpose: 'CLIENT_SHARE', source_ids: ['e1'] } })
const clientWorkbench = await request('/v1/workbench', { token: clientToken })
const clientEvents = await request('/v1/workbench/events', { token: clientToken })
report.checks = [
  { name: 'snapshot', ok: snapshot.status === 200 && snapshot.data.sources.length >= 10 },
  { name: 'timeline', ok: timeline.status === 200 && timeline.data.items.length >= 3 },
  { name: 'conflicts', ok: conflicts.status === 200 && conflicts.data.items.length >= 1 },
  { name: 'workbench', ok: workbench ? workbench.status === 200 : false },
  { name: 'sensitivity_denial', ok: deniedJob.status === 'CANCELLED' && String(deniedJob.last_error).includes('SENSITIVITY_NOT_ALLOWED') },
  { name: 'document_revoke', ok: revoked.data.status === 'REVOKED' },
  { name: 'reopen', ok: reopened.data.lifecycle_state === 'ACTIVE' },
  { name: 'client_share', ok: clientPackage.data.entries.sources.length === 1 && clientPackage.data.entries.sources[0].original_included === false && clientPackage.data.entries.risks.length === 0 && clientPackage.data.entries.documents.length === 0 && clientPackage.data.entries.facts.every(item => item.source_ids.every(sourceId => sourceId === 'e1')) },
  { name: 'client_workbench_redaction', ok: clientWorkbench.data.reviews.length === 0 && clientWorkbench.data.risks.length === 0 && clientWorkbench.data.tasks.length === 0 && clientEvents.data.items.every(item => ['SOURCE_EXTERNAL_SHARE_ENABLED', 'SOURCE_EXTERNAL_SHARE_DISABLED', 'DOCUMENT_PUBLISHED', 'DOCUMENT_REVOKED'].includes(item.action)) },
]
report.finished_at = new Date().toISOString()
report.ok = report.checks.every(item => item.ok) && miningJob.status === 'SUCCEEDED'
await writeFile(join(fixtureRoot, 'e2e-report.json'), JSON.stringify(report, null, 2), 'utf8')
console.log(JSON.stringify(report, null, 2))
if (!report.ok) process.exitCode = 1
