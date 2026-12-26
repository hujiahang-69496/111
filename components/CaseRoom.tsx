'use client'
import { useState } from 'react'
import { AlertTriangle, ArrowRight, CalendarDays, Check, CheckCircle2, ChevronRight, Circle, CircleCheck, Clock3, ClipboardCheck, FileCheck2, FileSearch, FileStack, FileText, FolderOpen, GitCompare, History, Info, Landmark, ListChecks, ListTree, MessagesSquare, MoreHorizontal, PencilLine, Plus, ScanSearch, Scale, ScrollText, ShieldAlert, Sparkles, Target, Upload, UserRound, Users } from 'lucide-react'
import { activeTask, byDue, caseFiles, dataStatus, factLabels, fullDate, inCase, match, miningBlock, readonly, reviews, strategyBlocks, supportLabels, tabs, toCase, whenText, type Fact, type Practice, type Tab, type Tone } from '../lib/model'
import { categories, categoryTones, elements, findings, loanSources, plans, sampleIntact } from '../lib/analysis'
import { Avatar, Badge, Block, Dict, Empty, Head, More, Notice, Query, Ref, Segmented, Select, useDesk } from './ui'
import { ActivityFeed, RiskRow, TaskRow } from './Dashboard'
import { InboxPage, NoMatch, Status, TasksPage } from './Lists'

export function CaseRoom(){
  const {data,current:c,navigate,route,open}=useDesk()
  const tab=route.tab||'overview'
  if(!c)return <Block><Empty title="案件不可用" desc="请从你的案件列表中重新选择。" action={<button className="btn" onClick={()=>navigate('cases')}>返回案件管理</button>}/></Block>
  const jump=(v:string)=>navigate(toCase(c.id,'evidence')+'/'+v)
  const locked=readonly(c)
  const body=()=>{
    switch(tab){
      case 'parties':return <Parties c={c}/>
      case 'evidence':return <InboxPage c={c} initial={['evidence','files','units'].includes(route.filter||'')?route.filter:'evidence'}/>
      case 'facts':return <Facts c={c}/>
      case 'mining':return <Mining c={c}/>
      case 'legal':return <Legal c={c}/>
      case 'opposition':return <Opposition c={c}/>
      case 'strategy':return <Strategy c={c}/>
      case 'tasks':return <TasksPage c={c}/>
      case 'history':return <ActivityFeed caseId={c.id}/>
      default:return <Overview c={c} jump={jump}/>
    }
  }
  return <div className="stack">
    <header className="case-head panel">
      <div className="case-head-main">
        <div className="row"><span className="serial">{c.serial}</span><Status c={c}/>{c.loanSample&&<Badge tone="blue">借贷样案</Badge>}</div>
        <h1>{c.title}</h1>
        <div className="case-meta"><span>{c.cause}</span><i/><span>{c.stage}</span><i/><span>主办律师　{c.owner}</span><i/><span>快照 S{c.snapshot}</span></div>
      </div>
      <div className="actions">
        {!locked&&<><button className="btn primary" onClick={()=>open({type:'upload',caseId:c.id})}><Upload size={16}/>上传材料</button><button className="btn" onClick={()=>open({type:'newTask',caseId:c.id})}><Plus size={16}/>新建任务</button></>}
        <button className="btn" onClick={()=>open({type:'lifecycle',caseId:c.id})}><MoreHorizontal size={17}/>案件管理</button>
      </div>
      <div className="compact-nav">
        <Select label="案件模块" options={tabs} value={tab} onChange={e=>navigate(toCase(c.id,e.target.value as Tab))}/>
        <button className="text-link" onClick={()=>navigate('cases')}>全部案件<ChevronRight size={15}/></button>
      </div>
    </header>
    {locked&&<Notice tone="gray">案件已{c.state==='ARCHIVED'?'归档':'结案'}，内容只读。{c.outcomes&&' 结案记录为“'+c.outcomes+'”。'}</Notice>}
    {c.state==='ON_HOLD'&&<Notice tone="gold">案件已暂停，保留程序日程和未结任务提醒。恢复办理后可启动新分析。</Notice>}
    {c.analysisAt!==undefined&&c.analysisAt!==c.snapshot&&<Notice tone="gold">材料或办案信息已变化。S{c.analysisAt} 结果已过期，当前为 S{c.snapshot}。旧签认可在策略历史中查阅。 {tab!=='mining'&&<button className="text-link" onClick={()=>navigate(toCase(c.id,'mining'))}>查看重评范围<ChevronRight size={14}/></button>}</Notice>}
    {body()}
  </div>
}
function Overview({c,jump}:{c:Practice;jump:(key:string)=>void}){
  const {data,open,navigate,today}=useDesk()
  const files=inCase(data.files,c.id)
  const approved=caseFiles(data,c)
  const risks=inCase(data.risks,c.id)
  const tasks=inCase(data.tasks,c.id).filter(activeTask).sort(byDue)
  const pending=reviews(data).filter(r=>r.caseId===c.id)
  const [edit,setEdit]=useState(false)
  const stats=[['原始文件',files.length,'files'],['已审证据',approved.length,'evidence'],['内容单元',files.filter(f=>f.quote).length,'units']] as const
  const steps=[
    ['完善案件信息',c.cause!=='案由待定',()=>open({type:'editCase',caseId:c.id})],
    ['添加当事人',!!c.client,()=>open({type:'position',caseId:c.id})],
    ['确认客户目标',c.position&&!!c.goal,()=>open({type:'position',caseId:c.id})],
    ['上传首批材料',files.length>0,()=>open({type:'upload',caseId:c.id})],
    ['核对并挖掘',!!c.analysisAt,()=>navigate(toCase(c.id,approved.length?'mining':'evidence'))],
  ] as const
  const stale=c.analysisAt!==undefined&&c.analysisAt!==c.snapshot
  const refs=loanSources(data,c)
  return <>
    {(!files.length||!c.position)&&!readonly(c)&&<Block title="办案准备" className="onboarding">
      <div className="steps">{steps.map(([name,done,go],i)=><button key={name} onClick={go} className={done?'done':''}><span>{done?<Check size={14}/>:i+1}</span>{name}<ChevronRight size={14}/></button>)}</div>
    </Block>}
    <div className="case-grid">
      <div className="stack">
        <Block title={<><Sparkles size={19} className="blue-text"/>案件摘要</>} tools={<Segmented label="摘要来源" options={{ai:'AI 摘要',lawyer:'律师记录'}} value={edit?'lawyer':'ai'} onChange={x=>setEdit(x==='lawyer')}/>}>
          <div className="panel-body flow">
            {edit?<><p className="prose">{c.memo||'尚未填写律师记录。'}</p>{!readonly(c)&&<button className="text-link fit" onClick={()=>open({type:'memo',caseId:c.id})}><PencilLine size={15}/>编辑律师记录</button>}</>:<>
              {c.summary&&c.loanSample?<><div className="row"><Badge tone={c.sampleVersion!==c.snapshot?'gold':'blue'}>{c.sampleVersion!==c.snapshot?'历史样例 · 待重核':'候选 · 待律师复核'}</Badge><small className="muted">{c.summaryAt?.replace('T',' ')} · S{c.sampleVersion} · 覆盖 4 份材料</small></div><p className="prose">{c.summary}</p>
                <div className="row refs">{refs.map((id,i)=>id?<Ref key={id} id={id} caseId={c.id} short/>:<Badge key={i} tone="gold">历史引用待核</Badge>)}</div>
              </>:<div><p className="prose">{c.analysisNote||'尚无分析摘要。确认代理立场及目标、完成材料审核后，可在证据挖掘页检查材料线索。'}</p>{c.analysisNote&&<p className="muted">本地材料清单 · S{c.analysisAt} · {c.analysisTime?.replace('T',' ')}</p>}</div>}
            </>}
          </div>
          <div className="stat-links">{stats.map(([label,value,key])=><button key={key} onClick={()=>jump(key)}>{label}<strong>{value}</strong><ChevronRight size={14}/></button>)}</div>
        </Block>
        <Block title="争议焦点" count={c.issues.length} tools={<More label="当事人与目标" onClick={()=>navigate(toCase(c.id,'parties'))}/>}>
          {c.issues.length?c.issues.map((item,i)=><div className="issue" key={i}><span className="ordinal">0{i+1}</span><p>{item}</p>
            {!readonly(c)&&<button className="text-link" onClick={()=>open({type:'newTask',caseId:c.id,title:'核实'+item.replace(/？$/,''),issue:item,reason:'围绕争议焦点核实材料并说明差异。'})}>建任务<Plus size={14}/></button>}</div>):<Empty title="尚未整理争议焦点" desc="可在当事人与目标中补充。"/>}
        </Block>
        <Block title="案件风险" tools={<Badge tone="gray">证据 · 法律 · 程序 · 执行</Badge>}>
          {risks.length?risks.map(r=><RiskRow risk={r} key={r.id}/>):<Empty title="暂无已登记的风险" desc="尚未排查的内容不能据此判断安全。"/>}
        </Block>
      </div>
      <div className="stack">
        <Block title="办案进度">
          <div className="panel-body flow">
            <Dict rows={[['代理立场',c.position?c.client+' · '+c.role:'待确认'],['材料审核',approved.length+' / '+files.length+' 份通过'],['证据挖掘',<Badge key="status" tone={stale?'gold':c.analysisAt?'green':'gray'}>{dataStatus(c)}</Badge>],['待审事项',pending.length+' 项'],['策略版本',c.approvals.length?'V'+c.approvals.length+(c.approvals[0].snapshot!==c.snapshot?' · 待重评':' · 已审核'):'待制定']]}/>
            <button className="btn soft" onClick={()=>navigate(toCase(c.id,'mining'))}><ScanSearch size={16}/>进入证据挖掘</button>
            <button className="btn" onClick={()=>open({type:'document',caseId:c.id})}><FileText size={16}/>文书与证据目录</button>
          </div>
        </Block>
        <Block title="办案任务" count={tasks.length} tools={<More onClick={()=>navigate(toCase(c.id,'tasks'))}/>}>
          {tasks.slice(0,4).map(t=><button className="list-row" key={t.id} onClick={()=>open({type:'task',id:t.id})}><span className="row-text"><strong>{t.title}</strong><span className="secondary">{t.owner} · {whenText(t.due,today)}</span></span><ChevronRight size={14}/></button>)}{!tasks.length&&<Empty title="暂无未结任务"/>}
        </Block>
        <Block title="最近变更" tools={<More onClick={()=>navigate(toCase(c.id,'history'))}/>}>
          {inCase(data.events,c.id).slice(0,3).map(e=><button key={e.id} className="list-row" onClick={()=>navigate(toCase(c.id,e.kind))}><span className="row-text"><strong>{e.what}</strong><span className="secondary">{e.who} · {whenText(e.at,today)}</span></span></button>)}
          {!inCase(data.events,c.id).length&&<Empty title="暂无变更"/>}
        </Block>
      </div>
    </div>
  </>
}
function Parties({c}:{c:Practice}){
  const {open}=useDesk()
  const edit=()=>open({type:'position',caseId:c.id})
  return <div className="case-grid">
    <div className="stack">
      <Block title="当事人与代理关系" tools={!readonly(c)&&<button className="btn small" onClick={edit}><PencilLine size={14}/>编辑立场</button>}>
        <div className="panel-body flow"><div className="pair">
          <div><Badge tone="blue">我方 · {c.role||'身份待定'}</Badge><h2>{c.client||'尚未登记委托人'}</h2></div>
          <span>与</span><div><Badge tone="gray">对方</Badge><h2>{c.opponent||'尚未登记对方'}</h2></div>
        </div>
        <Dict rows={[['主办律师',c.owner],['代理阶段',c.stage],['授权范围',c.authorization],['立场状态',<Badge key="position" tone={c.position?'green':'gold'}>{c.position?'律师已确认':'待确认'}</Badge>]]}/>
        {!c.position&&<Notice tone="gold">允许先整理材料。确认代理对象、诉讼身份和目标后，才能发起方向性挖掘。</Notice>}
        </div>
      </Block>
      <Block title="客户目标与争点" tools={<Badge tone="blue">{c.goalType}</Badge>}>
        <div className="panel-body flow"><p className="prose">{c.goal||'客户目标待登记'}</p>
          {c.issues.map((item,i)=><div key={i} className="row"><span className="ordinal">0{i+1}</span>{item}</div>)}
          <p className="sub">未明确记录的和解意愿、金额底线及费用预算均留空。</p>
        </div>
      </Block>
    </div>
    <Block title="案件成员">{c.members.map(name=><button className="list-row" key={name} onClick={()=>open({type:'member',id:name})}><Avatar name={name}/><span className="row-text"><strong>{name}</strong><span className="secondary">{c.owner===name?'主办律师':'项目成员'}</span></span><ChevronRight size={14}/></button>)}</Block>
  </div>
}
export function FactBadge({f}:{f:Fact}) {
  return <Badge tone={f.review==='LAWYER_ACCEPTED'?'green':f.review==='REJECTED'?'red':'gold'}>{factLabels[f.review]}</Badge>
}
export function Support({f}:{f:Fact}){
  return <Badge tone={f.support==='CONFLICTED'?'red':f.support==='SUPPORTED'?'blue':'gold'}>{supportLabels[f.support]}</Badge>
}
function Facts({c}:{c:Practice}){
  const {open,data}=useDesk()
  const [q,query]=useState('')
  const [filter,pick]=useState('')
  const [direction,sort]=useState('asc')
  const facts=inCase(data.facts,c.id)
  const list=facts.filter(f=>(!filter||filter===f.review)&&match(q,f.title,f.note)).sort((a,b)=>(direction==='asc'?1:-1)*a.when.localeCompare(b.when))
  return <Block>
    <div className="toolbar"><Query placeholder="搜索事实或说明" value={q} onChange={query}/><Select label="审核状态" include="全部审核状态" value={filter} options={factLabels} onChange={e=>pick(e.target.value)}/><Select label="时间排序" value={direction} options={{asc:'正序时间线',desc:'倒序时间线'}} onChange={e=>sort(e.target.value)}/><div className="spacer"/>{!readonly(c)&&<button className="btn primary" onClick={()=>open({type:'newFact',caseId:c.id})}><Plus size={16}/>添加事实</button>}</div>
    <div className="panel-body flow">
      <Notice>按事件发生时间排列。律师审核与证据支持分别显示，可从每条命题查看原话及相反材料。</Notice>
      <div className="timeline">{list.map(f=><div className="timeline-row" key={f.id}>
        <span className="serial">{f.when}</span><i/><div className="timeline-card">
          <div className="between wrap"><h3>{f.title}</h3><div className="row"><FactBadge f={f}/><Support f={f}/></div></div>
          <p className="sub">{f.note}</p><div className="between wrap"><div className="row refs">{[...f.sources,...f.contrary].map(id=><Ref id={id} key={id} caseId={c.id} short/>)}</div>
          <More label={readonly(c)?'查看事实':'查看与复核'} onClick={()=>open({type:'fact',id:f.id})}/></div>
        </div>
      </div>)}</div>
      {!list.length&&(facts.length?<NoMatch clear={()=>{pick('');query('')}}/>:<Empty title="尚无可核事实" desc="先审核材料，再引用已定位的原文建立事实命题。"/>)}
    </div>
  </Block>
}
function Mining({c}:{c:Practice}){
  const {data,open,navigate}=useDesk()
  const [filter,pick]=useState('全部')
  const all=findings(data,c)
  const blocked=miningBlock(data,c)
  const sample=sampleIntact(data,c)
  const list=all.map((f,i)=>({...f,i})).filter(f=>filter==='全部'||filter===f.category)
  const stale=c.analysisAt!==c.snapshot
  const ready=caseFiles(data,c)
  const ignored=inCase(data.files,c.id).filter(f=>f.status!=='APPROVED'||!c.analysisScope?.includes(f.id))
  return <div className="stack">
    <Block title={<><ScanSearch size={19} className="blue-text"/>挖掘范围</>} tools={<Badge tone={stale?'gold':'green'}>{dataStatus(c)}</Badge>}>
      <div className="panel-body flow">
        <div className="between wrap">
          <div className="flow compact-flow"><strong>{c.position?c.client+' · '+c.role:'代理立场待确认'}</strong><p className="sub">{c.goal||'分析目标待补充'}</p></div>
          {!readonly(c)&&<button className="btn primary" onClick={()=>open({type:'mining',caseId:c.id})} disabled={!!blocked}><Sparkles size={16}/>{c.analysisAt?'重新挖掘':'启动挖掘'}</button>}
        </div>
        {blocked?<Notice tone="gold">{blocked} {!readonly(c)&&<button className="text-link" onClick={()=>!data.agent?navigate('settings/agent'):!c.position?open({type:'position',caseId:c.id}):navigate(toCase(c.id,'evidence'))}>去处理<ChevronRight size={14}/></button>}</Notice>:<p className="sub">{c.analysisAt?c.agentMode+' · S'+c.analysisAt+' · '+c.analysisTime?.replace('T',' ')+' · 已选 '+(c.analysisScope?.length??0)+' 份 · ':''}当前可用 {ready.length} 份 · {sample?'借贷样案预置线索':'本地关键词与关联检查'}，未调用真实 AI。</p>}
        {ignored.length>0&&<details><summary>查看未纳入的材料（{ignored.length}）</summary><div className="flow compact-flow">{ignored.map(f=><div key={f.id}><Ref id={f.id} caseId={c.id} short/> <span className="sub">{f.status==='APPROVED'?'未在本轮范围内':'未通过材料审核'}</span></div>)}</div></details>}
      </div>
    </Block>
    <Block>
      <div className="toolbar"><Segmented options={Object.fromEntries(['全部',...categories].map(k=>[k,k+' '+(k==='全部'?all.length:all.filter(f=>f.category===k).length)]))} value={filter} onChange={pick}/></div>
      {list.map(f=><div key={f.i} className="finding">
        <div className="row"><Badge tone={categoryTones[f.category]}>{f.category}</Badge><h3>{f.title}</h3>{c.dispositions?.[f.title]&&<Badge tone="gray">{c.dispositions[f.title]}</Badge>}</div>
        <p className="sub">{f.reason}</p>
        <div className="between wrap"><div className="row refs">{f.refs.map(id=><Ref id={id} key={id} caseId={c.id} short/>)}</div><button className="text-link" onClick={()=>open({type:'finding',caseId:c.id,index:f.i})}>核查线索<ChevronRight size={15}/></button></div>
      </div>)}
      {!list.length&&<Empty icon={FileSearch} title={stale?'当前快照尚无有效结果':'未找到这类线索'} desc={stale?'请检查范围并启动挖掘。':'本地样例未覆盖的内容仍需人工核对。'}/>}
    </Block>
  </div>
}


function Legal({c}:{c:Practice}){
  const {data,open,navigate}=useDesk()
  const rows=elements(data,c)
  const sample=sampleIntact(data,c)
  const signed=c.lawReview===c.snapshot
  return <div className="stack">
    <Block title="请求与要件核对" tools={<Badge tone={signed?'green':'gold'}>{signed?'已内部复核':'待律师审查'}</Badge>}>
      <div className="panel-body flow">
        <div><h3>{c.goal||'分析目标待明确'}</h3><p className="sub">{c.cause} · {sample?'借贷样案的核查问题':'通用事实映射，专项规则包未开放'}</p></div>
        {!signed&&<Notice tone="gold">当前没有已核验的法律依据。以下为核对问题，责任分配、适用法域与版本须由律师复核。</Notice>}
        {rows.map((r,i)=><div key={i} className="law-row"><div><h3>{r.title}</h3><p>{r.what}</p><span className="sub">{r.burden}</span></div>
          <div className="row refs">{r.refs.map(id=><Ref key={id} short id={id} caseId={c.id}/>)}</div><Badge tone={r.support==='有材料支持'?'green':'gold'}>{r.support}</Badge></div>)}
        {!rows.length&&<Empty title="尚无已核事实" desc="先定位原文并核实事实命题。" action={<button className="btn" onClick={()=>navigate(toCase(c.id,'facts'))}>查看事实</button>}/>}
      </div>
    </Block>
    <Block title="我方论证与依据" tools={c.lawRecord&&<Badge>记录于 S{c.lawReview}</Badge>}>
      <div className="flow panel-body">
        {sample&&<p className="prose">我方可以将转账前的借款请求与收款记录一并核查。回单附言为“往来款”，需要回应投资的另一种解释。实际返还金额仍需另查。</p>}
        {c.lawRecord&&<Dict rows={[['登记依据',c.lawRecord.source],['适用时点',c.lawRecord.date],['复核意见',c.lawRecord.note]]}/>}
        <div className="actions">{!readonly(c)&&<button className="btn primary" disabled={!rows.length||!c.position||c.analysisAt!==c.snapshot} onClick={()=>open({type:'law',caseId:c.id})}><ClipboardCheck size={15}/>登记法律复核</button>}
          <button className="btn" onClick={()=>navigate(toCase(c.id,'opposition'))}>查看反方审查<ArrowRight size={15}/></button>
          {!readonly(c)&&<button className="text-link" onClick={()=>open({type:'newTask',caseId:c.id,title:'核验法源、版本与适用时点',reason:'核对本案请求所涉及的规则版本及适用日期。'})}>创建研究任务</button>}
        </div>
        {(!c.position||c.analysisAt!==c.snapshot)&&<p className="sub">请先确认代理立场并完成当前快照的挖掘。</p>}
      </div>
    </Block>
  </div>
}
function Opposition({c}:{c:Practice}) {
  const {data,open,navigate}=useDesk()
  const sample=sampleIntact(data,c)
  const [bank,borrow,investment,repaid]=loanSources(data,c)
  const items=sample?[
    ['已见表述','对方将款项称为“项目投资款”','对照原话、项目文件以及是否存在收益分配，保留两种解释。',[investment,borrow]],
    ['模拟抗辩','可能对付款用途提出异议','回单的“往来款”未明确交易目的。核对前后聊天及账户归属。',[bank,borrow]],
    ['模拟抗辩','可能主张已部分履行','核对还款时间、收款账号与流水。单条还款表述不足以确认入账。',[repaid]],
  ] as const:[]
  return <div className="stack">
    <Notice>模拟抗辩为基于现有材料的假设，不代表对方已经提出。已见表述单独标注，并保留原话入口。</Notice>
    <Block title="反方观点与回应">
      {items.map(([type,title,desc,refs],i)=><div key={i} className="finding">
        <div className="row"><Badge tone={i?'purple':'gold'}>{type}</Badge><h3>{title}</h3></div><p className="prose">{desc}</p>
        <div className="between wrap"><div className="row refs">{refs.map(id=>id?<Ref key={id} id={id} caseId={c.id} short/>:null)}</div>
          {!readonly(c)&&<button className="text-link" onClick={()=>open({type:'newTask',caseId:c.id,title:'核查'+title,reason:desc,source:refs[0]})}>转为任务<ChevronRight size={14}/></button>}</div>
      </div>)}
      {!items.length&&<Empty title="当前无可复核的模拟报告" desc="样案以外的材料仅支持人工记录。请逐项核查事实、证据、程序及请求。"/>}
    </Block>
    <Block title="中立审查" tools={c.neutralReview===c.snapshot&&<Badge tone="green">已记录意见</Badge>}>
      <div className="flow panel-body">
        <p className="prose">哪些记载互相印证？哪些只是单方主张？足以支持当前请求的材料有哪些？相反材料、适用法律、举证分工和论证是否得到独立核对？</p>
        {c.neutralNote&&<blockquote>记录于 S{c.neutralReview} · {c.neutralNote}</blockquote>}
        <div className="actions">{!readonly(c)&&<button className="btn primary" disabled={c.analysisAt!==c.snapshot||!c.position} onClick={()=>open({type:'opinion',caseId:c.id})}>记录审查意见</button>}
          <button className="btn" onClick={()=>navigate(toCase(c.id,'strategy'))}>比较诉讼策略<ArrowRight size={15}/></button>
        </div>
        {(!c.position||c.analysisAt!==c.snapshot)&&<p className="sub">完成当前快照的挖掘后可记录复核意见。</p>}
      </div>
    </Block>
  </div>
}
function Strategy({c}:{c:Practice}){
  const {data,open,compact,navigate}=useDesk()
  const blockers=strategyBlocks(data,c)
  const current=c.approvals[0]
  const signed=current?.snapshot===c.snapshot
  return <div className="stack">
    <Block title="候选方案对比" tools={<Badge tone={signed?'green':'gold'}>{signed?'已有内部批准版':'待审批'}</Badge>}>
      <div className="panel-body flow">
        <div><h3>客户目标</h3><p className="sub">{c.goal||'待确认'}</p></div>
        {blockers.length>0?<Notice tone="gold">暂不能批准。{blockers.join('、')}。 <button className="text-link" onClick={()=>navigate(toCase(c.id,'overview'))}>核对案件进度</button></Notice>:<Notice>以下为内部办案方案草稿，选择前需结合已记录的审查依据和客户授权。内部批准不触发签署或外发。</Notice>}
        {compact&&<p className="sub">请在授权桌面工作台完成审批。</p>}
        <div className="strategy-grid">
          {plans.map(plan=><section className="plan" key={plan.name}>
            <Badge tone={signed&&current.plan===plan.title?'green':'blue'}>{plan.name}{signed&&current.plan===plan.title?' · 已批准':''}</Badge>
            <h3>{plan.title}</h3>
            <Dict rows={[['适用条件',plan.fit],['优势',plan.benefit],['风险',plan.risk],['成本',plan.cost],['退出条件',plan.exit]]}/>
            {!readonly(c)&&<button className="btn" disabled={!!blockers.length||compact||signed&&current.plan===plan.title} onClick={()=>open({type:'approve',caseId:c.id,plan:plan.title,snapshot:c.snapshot})}>审查{plan.name}</button>}
          </section>)}
        </div>
        {!!current&&!readonly(c)&&<button className="btn primary fit" onClick={()=>open({type:'newTask',caseId:c.id,title:'跟进'+current.plan,reason:'落实已审方案 V'+c.approvals.length+'。'+current.note})} disabled={!signed}>从批准版建任务</button>}
      </div>
    </Block>
    <Block title="审批历史" count={c.approvals.length}>{!c.approvals.length?<Empty title="尚无已批准的策略版本"/>:c.approvals.map((a,i)=><div className="finding" key={i}><div className="row"><Badge tone={i||!signed?'gray':'green'}>V{c.approvals.length-i} · {i?'已替代':signed?'有效':'待重评'}</Badge><h3>{a.plan}</h3></div><p>{a.note}</p><p className="sub">S{a.snapshot} · {a.by} · {a.at.replace('T',' ')}</p></div>)}</Block>
  </div>
}

