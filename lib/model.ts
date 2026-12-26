export const sections = {
  home: '工作台', cases: '案件管理', tasks: '任务中心', inbox: '材料接收', team: '团队管理', settings: '系统设置',
} as const
export const tabs = {
  overview: '案件概览', parties: '当事人与目标', evidence: '证据材料库', facts: '事实与时间线',
  mining: '证据挖掘', legal: '法律分析', opposition: '反方审查', strategy: '诉讼策略',
  tasks: '办案任务', history: '活动记录',
} as const
export type Section = keyof typeof sections
export type Tab = keyof typeof tabs
export type Route = { page: Section; caseId?: string; tab?: Tab; filter?: string }
export type Tone = 'blue' | 'gold' | 'green' | 'red' | 'gray' | 'purple' | 'teal'

export const lifecycle = { INTAKE: '接案中', ACTIVE: '办理中', ON_HOLD: '已暂停', CLOSED: '已结案', ARCHIVED: '已归档' }
export type Lifecycle = keyof typeof lifecycle
export const causes = ['案由待定', '民间借贷纠纷', '买卖合同纠纷', '劳动争议', '建设工程合同纠纷', '侵权责任纠纷', '婚姻家庭纠纷', '租赁合同纠纷', '服务合同纠纷', '其他民事纠纷']
export const stages = ['诉前准备', '一审', '二审', '再审', '执行', '其他']
export const taskTypes = ['证据收集','事实核实','法律研究','文书准备','程序管理']
export const taskStates = { DRAFT:'草稿', PENDING_APPROVAL:'待批准', READY:'待开始', IN_PROGRESS:'进行中', PENDING_REVIEW:'待复查', COMPLETED:'已完成', BLOCKED:'已阻塞', CANCELLED:'已取消' } as const
export type TaskState = keyof typeof taskStates
export const nextStates: Record<TaskState, TaskState[]> = {
  DRAFT:['PENDING_APPROVAL','CANCELLED'], PENDING_APPROVAL:['READY','DRAFT','CANCELLED'],
  READY:['IN_PROGRESS','BLOCKED','CANCELLED'], IN_PROGRESS:['PENDING_REVIEW','BLOCKED','CANCELLED'],
  PENDING_REVIEW:['COMPLETED','IN_PROGRESS'], COMPLETED:['READY'], BLOCKED:['READY','CANCELLED'], CANCELLED:['READY'],
}
export const reviewLabels = { PENDING_REVIEW:'待审核', APPROVED:'已审核', REJECTED:'已退回', LOCAL:'待补录' }
export type Review = keyof typeof reviewLabels
export type Practice = {
  id: string
  title: string
  serial: string
  cause: string
  stage: string
  state: Lifecycle
  client: string
  opponent: string
  clientPartyId?: string
  opponentPartyId?: string
  role: string
  goal: string
  position: boolean
  issues: string[]
  owner: string
  members: string[]
  memberIds?: string[]
  updated: string
  version?: number
  summary: string
  memo: string
  snapshot: number
  loanSample?: boolean
  goalType: string
  analysisAt?: number
  lawReview?: number
  neutralReview?: number
  approvals: { plan: string; at: string; snapshot: number; note: string; by:string }[]
  analysisNote?:string
  agentMode?:string
  analysisScope?:string[]
  analysisIssue?:string
  lawRecord?:{source:string; date:string; note:string}
  neutralNote?:string
  dispositions?:Record<string,string>
  summaryAt?: string
  analysisTime?:string
  sampleVersion?:number
  authorization?:string
  outcomes?: string
  findings?: Array<{ id:string; category:string; title:string; reasoningSummary:string; sourceIds:string[]; factIds:string[]; reviewStatus:string; snapshotId:string }>
}
export type Evidence = {
  id: string
  caseId: string
  name: string
  file: string
  category: string
  source: string
  locator: string
  received: string
  date: string
  quote: string
  before: string
  after: string
  version: number
  status: Review
  purpose: string
  carrier: string
  correction?: string
  reason?: string
  bytes?: number
  local?: boolean
  previous?: { version: number; text: string; reason:string }[]
}
export const supportLabels = { SUPPORTED:'有材料支持', PARTIAL:'部分支持', CONFLICTED:'存在争议', NEEDS_MORE:'需补证', UNASSESSED:'待评估' }
export const factLabels = { PENDING_REVIEW:'待审核', LAWYER_ACCEPTED:'律师已确认', REJECTED:'已驳回', RECHECK:'待重核' }
export type Fact = {
  id:string; caseId:string; when:string; title:string; sources:string[]; contrary:string[]
  support:keyof typeof supportLabels; review:keyof typeof factLabels; note:string; version:number
}
export type Task = {
  id:string; caseId:string; title:string; owner:string; type:string; status:TaskState; due:string; urgent:boolean
  reason:string; standard:string; source?:string; issue?:string; result?:string; history?:string[]; version?:number
}
export type Risk = {
  id:string; caseId:string; title:string; level:'高'|'中'|'低'; type:string; detail:string; advice:string
  source:string; acknowledged:boolean; version?:number
}
export type Appointment = {
  id:string; caseId:string; title:string; time:string; end:string; where:string; type:string
}
export type Activity = {
  id:string; caseId:string; who:string; what:string; at:string; kind:Tab; detail?:string
}
export type Store = {
  schema:number; cases:Practice[]; tasks:Task[]; files:Evidence[]; risks:Risk[]; calendar:Appointment[]
  facts:Fact[]; events:Activity[]; notificationsRead:string[]; recent:string[]; agent:boolean; drafts:boolean
  currentUser?: { id:string; name:string; email:string; role:string; team?:string; tenantId?:string }
}
export type Modal =
 | { type:'newCase' }
 | { type:'search'|'help'|'notifications'|'reset'|'risks'|'reviews' }
 | { type:'newTask';caseId?:string; title?:string; source?:string; reason?:string; issue?:string; draft?:boolean }
 | { type:'newEvent';day:string;caseId?:string }
 | { type:'event'|'task'|'source'|'risk'|'fact'|'member';id:string }
 | { type:'upload';caseId?:string }
 | { type:'position'|'editCase'|'memo'|'lifecycle'|'mining'|'newFact'|'document'|'law'|'opinion';caseId:string }
 | { type:'approve';caseId:string;plan:string;snapshot:number }
 | { type:'finding';caseId:string;index:number }

export const me = '陈予安'
export const people = [
  { name:me, role:'主办律师', team:'民商事一部', tone:'blue', duty:'管理本案、审核关键事实、制定策略和分配任务。对外发布需独立授权。' },
  { name:'林知夏', role:'协办律师', team:'民商事一部', tone:'teal', duty:'在分配的案件内核对来源、整理事实并撰写论证草案。策略批准需单独授权。' },
  { name:'许嘉宁', role:'律师助理', team:'民商事一部', tone:'purple', duty:'接收材料、标注和校对，跟进补证。不能签认关键事实、查看内部反方报告或批准策略。' },
  { name:'周衡', role:'协办律师', team:'争议解决部', tone:'gold', duty:'在指定范围内协作并提出抗辩。深度挖掘及审批需要专门授权。' },
  { name:'陆青', role:'案件管理员', team:'业务支持部', tone:'blue', duty:'在授权范围内维护案号、日程与归档。不能代替律师签批。' },
  { name:'程文', role:'律所管理员', team:'综合管理部', tone:'gray', duty:'维护组织、配额和安全配置。管理身份不自动授予案卷内容访问权。' },
] as const

export function uid(prefix='id') {
  return prefix+'-'+(globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36)+Math.random().toString(36).slice(2))
}
export const pad = (n:number)=> String(n).padStart(2,'0')
export function dayOf(d=new Date()) {
  return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())
}
export const stamp = (d=new Date())=>dayOf(d)+'T'+pad(d.getHours())+':'+pad(d.getMinutes())
export function offset(day:string,n:number) {
  const d = new Date(day.slice(0,10)+'T12:00')
  d.setDate(d.getDate()+n)
  return dayOf(d)
}
export const dayName = (day:string)=>'日一二三四五六'[new Date(day.slice(0,10)+'T12:00').getDay()]
export const fullDate = (day:string)=>day.slice(0,4)+'年'+Number(day.slice(5,7))+'月'+Number(day.slice(8,10))+'日'
export const md = (day:string)=>Number(day.slice(5,7))+'月'+Number(day.slice(8,10))+'日'
export function whenText(time:string, today:string) {
  const day=time.slice(0,10)
  return (day===today?'今天':day===offset(today,1)?'明天':day===offset(today,-1)?'昨天':day.slice(0,4)===today.slice(0,4)?md(day):fullDate(day))+' '+time.slice(11,16)
}
export const activeTask = (t:Task)=>!['COMPLETED','CANCELLED'].includes(t.status)
export const readonly = (c:Practice)=>c.state==='CLOSED'||c.state==='ARCHIVED'
export const match = (q:string,...values:(string|undefined)[])=>!q.trim() || values.some(x=>x?.toLowerCase().includes(q.trim().toLowerCase()))
export const byDue = (a:Task,b:Task)=>a.due.localeCompare(b.due)||Number(b.urgent)-Number(a.urgent)
export const myWork = (s:Store)=>s.tasks.filter(t=>activeTask(t)&&t.owner===me&&t.status!=='PENDING_REVIEW'&&t.status!=='PENDING_APPROVAL').sort(byDue)
export const riskList = (s:Store)=>s.risks.filter(r=>!r.acknowledged)
export const inCase = <T extends {caseId:string}>(list:T[],id:string)=>list.filter(t=>t.caseId===id)
export const caseOf = (s:Store,id:string)=>s.cases.find(c=>c.id===id)
export const reviews = (s:Store)=>[
  ...s.files.filter(f=>f.status==='PENDING_REVIEW').map(f=>({type:'source' as const,id:f.id,title:f.name,caseId:f.caseId,kind:'材料审核',date:f.received})),
  ...s.facts.filter(f=>f.review==='PENDING_REVIEW'||f.review==='RECHECK').map(f=>({type:'fact' as const,id:f.id,title:f.title,caseId:f.caseId,kind:f.review==='RECHECK'?'事实重核':'事实审核',date:f.when})),
  ...s.tasks.filter(t=>t.status==='PENDING_REVIEW'||t.status==='PENDING_APPROVAL').map(t=>({type:'task' as const,id:t.id,title:t.title,caseId:t.caseId,kind:t.status==='PENDING_REVIEW'?'任务复查':'任务审批',date:t.due})),
]
export function parseHash(hash:string): Route {
  const [a,b,d]=hash.replace(/^#\/?/,'').split('/')
  if(a==='case' && b) return {page:'cases',caseId:b,tab:Object.hasOwn(tabs,d)?d as Tab:'overview',filter:hash.split('/').at(4)}
  return {page:Object.hasOwn(sections,a)?a as Section:'home',filter:b||undefined}
}
export const toCase = (id:string, tab:Tab='overview')=>'case/'+id+'/'+tab
export const dataStatus = (c:Practice)=>c.analysisAt===undefined?'未开始':c.analysisAt!==c.snapshot?'待重评':'已完成'
export const caseFiles = (s:Store,c:Practice)=>inCase(s.files,c.id).filter(f=>f.status==='APPROVED')
export function miningBlock(s:Store,c:Practice) {
  if(c.state==='ON_HOLD'||readonly(c)) return '案件已暂停或结束，不能发起分析。'
  if(!s.agent) return '系统设置已停用智能体。'
  if(!c.position || !c.client || !c.role || !c.goal) return '请先确认我方当事人、代理身份和分析目标。'
  if(!caseFiles(s,c).length) return '至少需要一份已审核且可定位的材料。'
  return ''
}
export function strategyBlocks(s:Store,c:Practice) {
  const facts=inCase(s.facts,c.id)
  return [
    (!c.position||!c.goal)&&'代理立场及目标待确认',
    (c.state!=='ACTIVE')&&'案件未处于办理状态',
    c.analysisAt!==c.snapshot&&'挖掘结果需基于当前版本重评',
    (!facts.some(f=>f.review==='LAWYER_ACCEPTED')||facts.some(f=>f.review==='RECHECK'))&&'缺少已核事实或有事实待重核',
    c.lawReview!==c.snapshot&&'法律分析待律师审查',
    c.neutralReview!==c.snapshot&&'反方与中立意见待复核',
    inCase(s.risks,c.id).some(r=>!r.acknowledged&&r.level==='高')&&'高风险尚未复核',
  ].filter((x):x is string=>!!x)
}
export function closeBlocks(s:Store,c:Practice) {
  return [
    inCase(s.tasks,c.id).some(activeTask)&&'办案任务尚未结束',
    reviews(s).some(r=>r.caseId===c.id)&&'仍有待审核事项',
    inCase(s.files,c.id).some(f=>f.status==='LOCAL')&&'暂存材料待处理',
    inCase(s.risks,c.id).some(r=>!r.acknowledged)&&'风险尚未复核',
    inCase(s.calendar,c.id).some(e=>e.end>stamp())&&'仍有未来日程，请核实期限并处理',
  ].filter((x):x is string=>!!x)
}
export function addEvent(s:Store,c:Practice,kind:Tab,what:string,detail?:string,change=false) {
  const at=stamp()
  c.updated=at
  if(change)c.snapshot++
  s.events.unshift({id:uid('event'),caseId:c.id,at,who:me,kind,what,detail})
}
export function canUseSource(s:Store,caseId:string,id:string) {
  return s.files.some(f=>f.caseId===caseId&&f.id===id&&f.status==='APPROVED'&&f.locator&&f.quote)
}
export function changeSource(s:Store, file:Evidence, status:Review, reason:string, correction:string) {
  const c=caseOf(s,file.caseId)
  if(!c || readonly(c)) return false
  const revised=correction!==(file.correction??file.quote)
  if(revised||status!==file.status){
    file.previous??=[]
    file.previous.push({version:file.version,text:file.correction??file.quote,reason})
    if(revised)file.correction=correction
    file.version++
    file.reason=reason
    file.status=status
    const dependents=inCase(s.facts,c.id).filter(f=>[...f.sources,...f.contrary].includes(file.id)&&f.review==='LAWYER_ACCEPTED')
    dependents.forEach(f=>{f.review='RECHECK';f.version++})
    addEvent(s,c,'evidence',(revised?'校正识别结果':status==='REJECTED'?'退回材料':'审核通过材料')+' · '+file.name, [reason,dependents.length?'关联 '+dependents.length+' 项事实需重核':''].filter(Boolean).join(' · '),true)
    return true
  }
  return false
}
export function advanceTask(t:Task,target:TaskState,note:string) {
  if(!nextStates[t.status].includes(target)) return false
  if(['BLOCKED','CANCELLED','PENDING_REVIEW','DRAFT'].includes(target)&&!note.trim())return false
  if(t.status==='PENDING_REVIEW'&&target==='IN_PROGRESS'&&!note.trim())return false
  if(target==='PENDING_REVIEW') t.result=note
  t.history??=[]
  t.history.unshift(stamp().replace('T',' ')+' · '+taskStates[target]+(note?' · '+note:''))
  t.status=target
  return true
}

