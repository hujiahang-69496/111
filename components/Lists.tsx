'use client'
import { useState, type ReactNode } from 'react'
import { ArrowRight, Bot, BriefcaseBusiness, Building2, Check, ChevronRight, CircleAlert, CircleCheckBig, ClipboardCheck, Clock3, FileCheck2, FileText, Filter, Folder, FolderOpen, History, KeyRound, Landmark, ListFilter, LockKeyhole, Plus, RotateCcw, ScrollText, SearchX, Server, ShieldCheck, Upload, UserRound, UsersRound } from 'lucide-react'
import { activeTask, byDue, caseOf, causes, inCase, lifecycle, match, me, offset, people, readonly, reviewLabels, taskStates, toCase, whenText, type Evidence, type Practice, type Task, type Tone } from '../lib/model'
import { Avatar, Badge, Block, CaseSelect, Dict, Empty, ErrorLine, Head, IconButton, Notice, Query, Segmented, Select, Switch, useDesk, useSessionState } from './ui'
import { AgentGrants } from './AgentGrants'
import { caseAxisApi } from '../lib/api'

export function Status({c}:{c:Practice}){
  return <Badge dot tone={c.state==='ACTIVE'?'green':c.state==='INTAKE'?'blue':c.state==='ON_HOLD'?'gold':'gray'}>{lifecycle[c.state]}</Badge>
}
export function Directory(){
  const {data,navigate,today,route,open}=useDesk()
  const [q,query]=useSessionState('caseaxis.ui.directory.query','')
  const [cause,setCause]=useSessionState('caseaxis.ui.directory.cause','')
  const [state,setState]=useSessionState<'all'|'open'|'closed'|'ON_HOLD'>(`caseaxis.ui.directory.state.${route.filter==='open'?'open':'all'}`,route.filter==='open'?'open':'all')
  const [sort,setSort]=useSessionState('caseaxis.ui.directory.sort','new')
  const matches=data.cases.filter(c=>match(q,c.title,c.serial,c.client,c.opponent,c.cause)&&(cause===''||c.cause===cause))
  const list=matches.filter(c=>state==='all'||(state==='open'&&!readonly(c))||(state==='closed'&&readonly(c))||c.state===state).sort((a,b)=>sort==='new'?b.updated.localeCompare(a.updated):a.title.localeCompare(b.title,'zh-CN'))
  return <div className="stack">
    <Head title="案件管理" sub="查看已授权的案件，进入独立工作空间继续办理。">
      <button className="btn primary" onClick={()=>open({type:'newCase'})}><Plus size={17}/>新建案件</button>
    </Head>
    <Block>
      <div className="toolbar">
        <Segmented options={{all:'全部案件',open:'在办',ON_HOLD:'暂停',closed:'结案与归档'}} value={state} onChange={setState}/>
        <div className="spacer"/>
        <Query value={q} onChange={query} placeholder="搜索案名、案号或当事人"/>
        <Select label="案由" value={cause} onChange={e=>setCause(e.target.value)} include="全部案由" options={causes}/>
        <Select label="排序" value={sort} onChange={e=>setSort(e.target.value)} options={{new:'最近更新',title:'案名排序'}}/>
      </div>
      <div className="records cases-table">
        <div className="record col-header"><span>案件名称 / 案号</span><span>程序阶段</span><span>主办律师</span><span>状态</span><span>未结任务</span><span>最近更新</span><span/></div>
        {list.map(c=><button key={c.id} className="record" onClick={()=>navigate(toCase(c.id))}>
          <span className="record-main"><span className="tile blue"><FolderOpen size={18}/></span><span className="row-text"><strong>{c.title}</strong><span className="secondary">{c.serial}</span></span></span>
          <span>{c.stage}</span><span className="inline"><Avatar name={c.owner} size={26}/>{c.owner}</span><Status c={c}/>
          <span>{inCase(data.tasks,c.id).filter(activeTask).length} 项</span><span className="muted">{whenText(c.updated,today)}</span><ChevronRight size={15}/>
        </button>)}
        {!list.length&&<NoMatch clear={()=>{query('');setState('all');setCause('')}}/>}
      </div>
      <div className="record-foot">共 {list.length} 个案件</div>
    </Block>
  </div>
}
export function NoMatch({clear}:{clear:()=>void}) {
  return <Empty title="没有符合条件的结果" desc="可以调整关键词或清除筛选后重试。" icon={SearchX} action={<button className="btn small" onClick={clear}>清除筛选</button>}/>
}
export function TaskBadge({task:t}:{task:Task}){
  const tone:Tone=t.status==='BLOCKED'?'red':t.status==='COMPLETED'?'green':t.status.startsWith('PENDING')?'gold':t.status==='IN_PROGRESS'?'blue':'gray'
  return <Badge tone={tone} dot>{taskStates[t.status]}</Badge>
}
export function TasksPage({c}:{c?:Practice}){
  const {data,today,now,open,route}=useDesk()
  const [q,query]=useState('')
  const [caseId,setCase]=useState(c?.id||'')
  const [mode,setMode]=useState(route.filter==='mine'?'mine':'all')
  const [owner,setOwner]=useState('')
  const [due,setDue]=useState('')
  const [state,setState]=useState('')
  const tasks=data.tasks.filter(t=>
    (mode==='all'||(mode==='mine'&&activeTask(t)&&t.owner===me&&!t.status.startsWith('PENDING'))||(mode==='review'&&t.status.startsWith('PENDING'))||(mode==='done'&&!activeTask(t)))&&
    (!caseId||t.caseId===caseId)&&(!owner||owner===t.owner)&&(!state||state===t.status)&&
    (!due||activeTask(t)&&(due==='today'&&t.due.startsWith(today)||due==='late'&&t.due<now||due==='week'&&t.due>=today&&t.due<offset(today,7)))&&
    match(q,t.title,t.type,t.reason,caseOf(data,t.caseId)?.title)
  ).sort((a,b)=>Number(activeTask(b))-Number(activeTask(a))||byDue(a,b))
  const [showFilters,setFilters]=useState(false)
  const filterCount=[!c&&caseId,owner,due,state].filter(Boolean).length
  const reset=()=>{setMode('all');query('');setOwner('');setCase(c?.id||'');setDue('');setState('')}
  return <div className="stack">
    {!c&&<Head title="任务中心" sub="跟踪团队分工、交付期限与复查结果。"><button className="btn primary" onClick={()=>open({type:'newTask'})}><Plus size={16}/>新建任务</button></Head>}
    {c&&<MatterSchedule c={c}/>}
    <Block>
      <div className="toolbar">
        <Segmented options={{all:'全部任务',mine:'我的待办',review:'待审核',done:'已结束'}} value={mode} onChange={setMode}/>
        <div className="spacer"/>
        <Query value={q} onChange={query} placeholder="搜索任务或案件"/>
        <button className={'btn '+(showFilters?'soft':'')} aria-expanded={showFilters} onClick={()=>setFilters(!showFilters)}><ListFilter size={16}/>筛选{filterCount?' ('+filterCount+')':''}</button>
      </div>
      {showFilters&&<div className="toolbar refine">
        {!c&&<CaseSelect value={caseId} onChange={setCase} all/>}
        <Select label="负责人" include="全部负责人" value={owner} onChange={e=>setOwner(e.target.value)} options={people.slice(0,5).map(p=>p.name)}/>
        <Select label="期限" include="全部期限" value={due} onChange={e=>setDue(e.target.value)} options={{today:'今日到期',week:'近 7 天',late:'已逾期'}}/>
        <Select label="任务状态" include="全部状态" value={state} onChange={e=>setState(e.target.value)} options={taskStates}/>
        <button className="text-link" onClick={reset}>重置筛选</button>
      </div>}
      <div className="records tasks-table">
        <div className="record col-header"><span>任务 / {c?'关联争点':'案件'}</span><span>任务类型</span><span>负责人</span><span>状态</span><span>截止时间</span><span/></div>
        {tasks.map(t=><button key={t.id} className="record" onClick={()=>open({type:'task',id:t.id})}>
          <span className="row-text">
            <span className="title-line"><strong>{t.title}</strong>{t.urgent&&activeTask(t)&&<Badge tone="red">紧急</Badge>}</span>
            <span className="secondary">{c?t.issue||t.reason:caseOf(data,t.caseId)?.title}</span></span>
          <span>{t.type}</span><span className="inline"><Avatar name={t.owner} size={25}/>{t.owner}</span><TaskBadge task={t}/>
          <span className={activeTask(t)&&t.due<now?'red-text':'muted'}>{activeTask(t)&&t.due<now?'逾期 · ':''}{whenText(t.due,today)}</span><ChevronRight size={15}/>
        </button>)}
        {!tasks.length&&(q||filterCount||mode!=='all'?<NoMatch clear={reset}/>:<Empty title="暂无办案任务" desc="从风险、证据缺口或争点发起新的办案任务。"/>)}
      </div>
      <div className="record-foot">共 {tasks.length} 项任务</div>
    </Block>
  </div>
}
function MatterSchedule({c}:{c:Practice}) {
  const {open,data,today}=useDesk()
  const events=inCase(data.calendar,c.id).sort((a,b)=>b.time.localeCompare(a.time))
  return <Block title="文书与程序" tools={<div className="actions"><button className="btn small" onClick={()=>open({type:'document',caseId:c.id})}><FileText size={15}/>文书草稿</button>{!readonly(c)&&<button className="btn small" onClick={()=>open({type:'newEvent',caseId:c.id,day:today})}><Plus size={15}/>添加日程</button>}</div>}>
    {events.map(a=><button className="list-row" key={a.id} onClick={()=>open({type:'event',id:a.id})}><Badge tone="blue">{a.type}</Badge><span className="row-text"><strong>{a.title}</strong><span className="secondary">{a.where}</span></span><span className="due">{whenText(a.time,today)}</span><ChevronRight size={15}/></button>)}
    {!events.length&&<p className="sub panel-body">暂无程序日程。请根据已核实的通知登记日期和时间。</p>}
  </Block>
}
export function FileBadge({file}:{file:Evidence}){
  return <Badge tone={file.status==='APPROVED'?'green':file.status==='REJECTED'?'red':file.status==='LOCAL'?'gray':'gold'} dot>{reviewLabels[file.status]}</Badge>
}
export function InboxPage({c,initial='evidence'}:{c?:Practice;initial?:string}){
  const {data,today,open}=useDesk()
  const [q,query]=useState('')
  const [caseId,setCase]=useState(c?.id||'')
  const [state,setState]=useState('')
  const [view,setView]=useState(initial)
  const [sort,setSort]=useState('received')
  const list=data.files.filter(f=>(!caseId||f.caseId===caseId)&&(!state||state===f.status)&&match(q,f.name,f.file,f.source,f.category,f.quote,f.correction,f.purpose,caseOf(data,f.caseId)?.title)).sort((a,b)=>b[sort==='received'?'received':'date'].localeCompare(a[sort==='received'?'received':'date']))
  const reset=()=>{setCase(c?.id||'');query('');setState('')}
  const name=(f:Evidence)=>view==='files'?f.file:view==='units'?f.correction||f.quote||'暂无文本':f.name
  const docs=<button className="btn" onClick={()=>open({type:'document',caseId:c!.id})}><FileCheck2 size={16}/>证据目录</button>
  return <div className="stack">
    {!c?<Head title="材料接收" sub="按案核对原始载体、来源和内容。审核通过后才能引用。"><button className="btn primary" onClick={()=>open({type:'upload'})}><Upload size={16}/>上传材料</button></Head>:
      <div className="between wrap"><Segmented options={{evidence:'证据视图',files:'原始文件',units:'内容单元'}} label="材料视图" value={view} onChange={setView}/>{docs}</div>}
    <Block>
      <div className="toolbar">
        <Query value={q} onChange={query} placeholder="查找材料、原文或提供人"/>
        <div className="spacer"/>
        {!c&&<CaseSelect value={caseId} onChange={setCase} all/>}
        <Select label="审核状态" include="全部状态" value={state} onChange={e=>setState(e.target.value)} options={reviewLabels}/>
        <Select label="材料排序" value={sort} onChange={e=>setSort(e.target.value)} options={{received:'按接收时间',date:'按形成日期'}}/>
      </div>
      <div className="records files-table">
        <div className="record col-header"><span>{view==='units'?'内容与定位':view==='files'?'原始文件':'材料名称'}</span><span>分类</span><span>提供人</span><span>信息审核</span><span>{sort==='received'?'接收时间':'形成日期'}</span><span/></div>
        {list.filter(f=>view!=='units'||f.quote).map(f=><button className="record" key={f.id} onClick={()=>open({type:'source',id:f.id})}>
          <span className="record-main"><span className={'file-icon '+(f.file.endsWith('.pdf')?'red':f.file.endsWith('.xlsx')?'green':'blue')}><FileText size={21}/></span>
            <span className="row-text"><strong>{name(f)}</strong><span className="secondary">{!c?caseOf(data,f.caseId)?.title:view==='files'?f.carrier:view==='units'?f.locator:f.file}</span></span>
          </span><span>{f.category}</span><span>{f.source}</span><FileBadge file={f}/><span className="muted">{sort==='received'?whenText(f.received,today):f.date||'待补充'}</span><ChevronRight size={15}/>
        </button>)}
        {!list.some(f=>view!=='units'||!!f.quote)&&(state||q||(!c&&caseId)?<NoMatch clear={reset}/>:<Empty title={view==='units'?'尚无可定位内容':'还没有案件材料'} desc="从上传材料开始，也可切换视图检查原件。"/>)}
      </div>
      <div className="record-foot">共 {list.filter(f=>view!=='units'||f.quote).length} 项<span>内部审核不代表法院采信</span></div>
    </Block>
  </div>
}

export function TeamPage(){
  const {data,open,live}=useDesk()
  const [q,query]=useState('')
  const [team,pick]=useState('')
  const members=people.filter(p=>(!team||p.team===team)&&match(q,p.name,p.role,p.team))
  return <div className="stack">
    <Head title="团队管理" sub={`${data.currentUser?.team ?? (live?'当前组织':'明川律师事务所')} · 查看团队成员及已授权的案件分工。`}><Badge tone="blue">{data.currentUser?.role === 'ORG_ADMIN' ? '律所管理员' : '主办律师视角'}</Badge></Head>
    <Block>
      <div className="toolbar"><Query placeholder="搜索姓名、职务" value={q} onChange={query}/><Select label="部门" include="全部部门" value={team} onChange={e=>pick(e.target.value)} options={[...new Set(people.map(p=>p.team))]}/></div>
      <div className="records members-table">
        <div className="record col-header"><span>成员</span><span>部门</span><span>角色</span><span>共同案件</span><span>未结任务</span><span/></div>
        {members.map(p=><button key={p.name} className="record" onClick={()=>open({type:'member',id:p.name})}><span className="record-main"><Avatar name={p.name}/><strong>{p.name}{p.name===me?'（我）':''}</strong></span><span>{p.team}</span><span>{p.role}</span><span>{data.cases.filter(c=>c.members.includes(p.name)&&!readonly(c)).length} 件</span><span>{data.tasks.filter(t=>t.owner===p.name&&activeTask(t)).length} 项</span><ChevronRight size={15}/></button>)}
        {!members.length&&<NoMatch clear={()=>{query('');pick('')}}/>}
      </div>
    </Block>
    <Notice>律师可在任务详情中转交工作。组织成员与访问权限由获授权的管理员维护。统计仅覆盖你有权查看的案件。</Notice>
  </div>
}
const controls=[
  [Building2,'租户隔离','律所、检索索引、文件、队列和缓存采用同一租户范围。私有部署独立验收。'],
  [UsersRound,'组织与案件权限','角色、部门、案件成员、操作、资源分级和有效期逐层核对，无授权时拒绝访问。'],
  [LockKeyhole,'数据安全','原件不可覆盖。身份和财务数据默认脱敏，密钥按租户管理。保全对象不能自动销毁。'],
  [Bot,'Agent 权限','按一次任务授权，仅可使用限定工具和来源。不得确认案件事实、修改代理立场、删除或外发。'],
  [History,'审计与监控','记录主体、时间、动作、资源版本与结果。异常访问需要预警，日志不存案卷正文。'],
  [Server,'生产可靠性','分别验证 SaaS 与私有化的备份恢复、升级回退、并发、运行质量、预算和稳定性。'],
] as const
export function SettingsPage(){
  const {data,update,open,navigate,route,live}=useDesk()
  const mode=route.filter==='agent'?'agent':route.filter==='record'?'record':'security'
  return <div className="stack">
    <Head title="系统设置" sub={live?'查看组织安全要求、授权状态与操作记录。':'查看律所安全要求及本地演示权限。'}><button className="btn" onClick={()=>open({type:'reset'})}><RotateCcw size={15}/>{live?'重新加载服务端数据':'还原演示数据'}</button></Head>
    <Segmented options={{security:'安全与权限',agent:'Agent 权限',record:'操作记录'}} value={mode} onChange={m=>navigate('settings/'+m)}/>
    {mode==='security'?<>
      <Notice tone={live?'blue':'gold'}>{live?'当前连接到服务端工作空间。以下内容展示当前账号可见的安全控制与审计入口。':'当前为浏览器内的演示空间。以下为生产环境的控制要求，尚未接入服务端，也未经安全验收。'}</Notice>
      <div className="cards-grid">{controls.map(([Icon,name,text],i)=><Block key={name} className="panel-body flow">
        <div className="row"><span className="tile blue"><Icon size={19}/></span><h3>{name}</h3></div>
        <p className="sub">{text}</p>
        {i===3&&<button className="text-link fit" onClick={()=>navigate('settings/agent')}>{live?'查看当前 Agent 授权':'查看本地授权范围'}<ChevronRight size={14}/></button>}
        {i===4&&<button className="text-link fit" onClick={()=>navigate('settings/record')}>{live?'查看服务端操作记录':'查看演示记录'}<ChevronRight size={14}/></button>}
      </Block>)}</div>
      <div className="cards-grid status-grid" aria-label="当前运行状态">
        <Block title="当前工作空间" className="panel-body flow"><Dict rows={[["连接模式",live?'服务端 live API':'浏览器 demo 模式'],['当前账号',data.currentUser?.name ?? '陈予安'],['可见案件',String(data.cases.length)],['数据保存',live?'服务端持久化':'当前标签页会话存储']]}/></Block>
        <Block title="运行与审计" className="panel-body flow"><Dict rows={[["工作台事件",live?'SSE 连接与游标补偿':'本地活动流'],['审计校验',live?'可在操作记录页发起校验':'仅展示本地活动'],['最近活动',String(data.events.length)],['提示',live?'变更会按账号权限写入服务端':'演示数据仅用于本地操作练习']]}/></Block>
      </div>
    </>:mode==='agent'?<AgentGrants/>
    :<div className="stack">
      <AuditVerification/>
      <Block title={live?'服务端操作记录':'本地业务操作记录'}>
        <div className="panel-body"><Notice>{live?'以下为当前账号可见的案件活动。审计记录由服务端追加保存，上方校验会调用审计哈希链验证接口。':'这里只展示当前会话的案件活动，正式审计由服务端追加保存。上方校验会调用后端审计哈希链验证接口。'}</Notice></div>
        {data.events.map(e=><button className="list-row" key={e.id} onClick={()=>navigate(toCase(e.caseId,'history'))}><Avatar name={e.who}/><span className="row-text"><strong>{e.who} · {e.what}</strong><span className="secondary">{caseOf(data,e.caseId)?.serial}</span></span><span className="due">{e.at.replace('T',' ')}</span><ChevronRight size={15}/></button>)}
      </Block>
    </div>}
  </div>
}
function AuditVerification(){
  const {data}=useDesk()
  const [caseId,setCaseId]=useState(data.cases[0]?.id??'')
  const [result,setResult]=useState<{valid:boolean;checked:number;invalid_event?:{event_id:string;reason:string}}>()
  const [error,setError]=useState('')
  const verify=async()=>{
    if(!caseId||!caseAxisApi.isLive()) return setError('请在 live API 模式下选择案件进行校验。')
    try { setResult(await caseAxisApi.verifyAuditChain(caseId)); setError('') }
    catch(e){setError(e instanceof Error?e.message:'审计链校验失败')}
  }
  return <Block title="审计哈希链校验" tools={<Badge tone={result?.valid?'green':'gold'}>{result?result.valid?'有效':'发现异常':'未校验'}</Badge>}>
    <div className="panel-body flow"><div className="toolbar"><CaseSelect value={caseId} onChange={setCaseId}/><button className="btn" type="button" onClick={()=>void verify()}><ShieldCheck size={15}/>校验当前案件</button></div>{result&&<Dict rows={[['检查事件',String(result.checked)],['结果',result.valid?'连续且未改写':'存在不一致'],['异常事件',result.invalid_event?`${result.invalid_event.event_id} · ${result.invalid_event.reason}`:'无'] ]}/>}<ErrorLine>{error}</ErrorLine></div>
  </Block>
}
/* legacy local settings view retained below for demo mode compatibility */
/*
    </>:mode==='agent'?<div className="case-grid">
      <Block title="智能体可执行的操作">
        <div className="flow panel-body">
          <Notice>开关仅约束当前标签页的演示功能。不会调用模型、读取本机文件或更改真实系统权限。</Notice>
          <SwitchRow title="启用案件挖掘演示" text="允许对已审核的材料进行本地检索和线索整理。" enabled={data.agent} change={v=>update(s=>{s.agent=v})}/>
          <SwitchRow title="允许生成补证任务草稿" text="草稿必须由律师复核后派发，禁用时仅能手动建任务。" enabled={data.drafts&&data.agent} change={v=>update(s=>{s.drafts=v})} disabled={!data.agent}/>
          <Dict rows={[['T1 · 读取','限本案已授权、已审核的内容单元'],['T2 · 分析','限本次选定的快照和分析目的'],['T3 · 写入',data.drafts&&data.agent?'仅限任务草稿':'禁止'],['T4 · 高风险','禁止删除原件、外发、改权限或代签']]}/>
        </div>
      </Block>
      <Block title="模型访问边界"><div className="flow panel-body"><Dict rows={[['原始案卷','禁止外发'],['身份 / 财务','仅授权本地处理'],['策略 / 内部意见','默认不进入上下文'],['运行权限','单次任务，使用时重验'],['调用预算','演示不调用模型']]}/></div></Block>
    </div>:<Block title="本地业务操作记录">
      <div className="panel-body"><Notice>这里只展示当前会话的案件活动，正式审计应另行授权并由服务端追加保存。</Notice></div>
      {data.events.map(e=><button className="list-row" key={e.id} onClick={()=>navigate(toCase(e.caseId,'history'))}><Avatar name={e.who}/><span className="row-text"><strong>{e.who} · {e.what}</strong><span className="secondary">{caseOf(data,e.caseId)?.serial}</span></span><span className="due">{e.at.replace('T',' ')}</span><ChevronRight size={15}/></button>)}
    </Block>}
  </div>
}
*/
function SwitchRow({title,text,enabled,change,disabled}:{title:string;text:string;enabled:boolean;change:(b:boolean)=>void;disabled?:boolean}){
  return <div className="between switch-row"><div><h3>{title}</h3><p className="sub">{text}</p></div><Switch label={title} value={enabled} onChange={change} disabled={disabled}/></div>
}

