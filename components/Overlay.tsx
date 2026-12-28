'use client'
import { useState, type ReactNode } from 'react'
import { ArrowRight, Bell, Check, ChevronRight, ClipboardCheck, FileSearch, FileText, Folder, Info, ListChecks, Search, ShieldAlert, UserRound } from 'lucide-react'
import { activeTask, addEvent, caseOf, match, me, people, readonly, reviews, riskList, toCase, type Modal } from '../lib/model'
import { Avatar, Badge, CaseLink, Dialog, Dict, Empty, Notice, Query, Ref, useDesk } from './ui'
import { ReviewRows, RiskRow } from './Dashboard'
import { CaseForm, EditDetails, Lifecycle, Position, ReviewDecision, ApprovePlan } from './CaseForms'
import { EventDetail, EventForm, NewTask, TaskDetail } from './WorkForms'
import { Document, FactDetail, NewFact, FindingDetail, MiningConfig, Source, UploadFiles } from './EvidenceForms'
import { caseAxisApi } from '../lib/api'

export function Overlay({modal:m}:{modal:Modal}) {
  const {data,back}=useDesk()
  const c='caseId' in m&&m.caseId?caseOf(data,m.caseId):undefined
  switch(m.type){
    case 'newCase':return <CaseForm/>
    case 'position':if(c)return <Position c={c}/>;break
    case 'editCase':case 'memo':if(c)return <EditDetails c={c} memoOnly={m.type==='memo'}/>;break
    case 'lifecycle':if(c)return <Lifecycle c={c}/>;break
    case 'newTask':return <NewTask options={m}/>
    case 'task':return <TaskDetail id={m.id}/>
    case 'newEvent':return <EventForm start={m.day} caseId={m.caseId}/>
    case 'event':return <EventDetail id={m.id}/>
    case 'source':return <Source id={m.id}/>
    case 'upload':return <UploadFiles c={c}/>
    case 'fact':return <FactDetail id={m.id}/>
    case 'newFact':if(c)return <NewFact c={c}/>;break
    case 'mining':if(c)return <MiningConfig c={c}/>;break
    case 'finding':if(c)return <FindingDetail c={c} index={m.index}/>;break
    case 'law':case 'opinion':if(c)return <ReviewDecision c={c} legal={m.type==='law'}/>;break
    case 'approve':if(c)return <ApprovePlan c={c} plan={m.plan} version={m.snapshot}/>;break
    case 'document':if(c)return <Document c={c}/>;break
    case 'risk':return <RiskDetail id={m.id}/>
    case 'member':return <Member name={m.id}/>
    case 'notifications':case 'risks':case 'reviews':return <Messages page={m.type}/>
    case 'search':return <SearchAll/>
    case 'help':return <Help/>
    case 'reset':return <Reset/>
  }
  return <Dialog title="内容已变更" footer={<button type="button" className="btn" onClick={back}>返回</button>}><Empty title="当前记录不可用"/></Dialog>
}
function Messages({page}:{page:string}){
  const {data,back,update,reload}=useDesk()
  const all=page==='notifications'
  const risks=riskList(data)
  const count=reviews(data).length
  const ids=[...risks,...reviews(data)].map(v=>v.id)
  const unread=ids.filter(v=>!data.notificationsRead.includes(v)).length
  return <Dialog title={all?'消息通知':page==='reviews'?'待我审核':'案件风险'} drawer subtitle={all?(unread?unread+' 条未读 · 标记已读不会代替审核':'消息均已读'):undefined}
    footer={<>{all&&<button className="btn" type="button" disabled={!unread} onClick={()=>{
      if(caseAxisApi.isLive()) void caseAxisApi.request('/v1/notifications/read',{method:'POST',body:{notification_ids:ids}}).then(()=>reload()).catch(()=>{})
      else update(s=>{s.notificationsRead=ids})
    }}><Check size={15}/>全部已读</button>}<button className="btn primary" type="button" onClick={back}>关闭</button></>}>
    {page!=='reviews'&&<div className="sheet-list">
      <h3>待复核风险 <span className="total">{risks.length}</span></h3>
      {risks.length?risks.map(r=><RiskRow key={r.id} risk={r}/>):<Empty title="暂无待处理风险"/>}
      {!all&&data.risks.some(r=>r.acknowledged)&&<><h3>已经复核</h3>{data.risks.filter(r=>r.acknowledged).map(r=><RiskRow key={r.id} risk={r}/>)}</>}
    </div>}
    {page!=='risks'&&<div className="sheet-list"><h3>待我审核 <span className="total">{count}</span></h3><ReviewRows/></div>}
  </Dialog>
}
function RiskDetail({id}:{id:string}) {
  const {data,back,open,edit,toast,compact,reload}=useDesk()
  const r=data.risks.find(r=>r.id===id)!
  const c=caseOf(data,r.caseId)!
  const acknowledge=()=>{
    if(caseAxisApi.isLive()){
      void (async()=>{
        try{
          await caseAxisApi.request(`/v1/cases/${encodeURIComponent(c.id)}/risks/${encodeURIComponent(id)}/acknowledge`,{method:'POST',ifMatch:r.version ?? 1,body:{acknowledged:true,note:'已完成律师复核'}})
          await reload();back();toast('已记录风险复核，未移除原始线索')
        }catch(error){toast(error instanceof Error?error.message:'风险复核失败','error')}
      })()
      return
    }
    if(!edit(c,(s,record)=>{
      s.risks.find(x=>x.id===id)!.acknowledged=true
      addEvent(s,record,'overview','复核了风险 · '+r.title)
    }))return
    back();toast('已记录风险复核，未移除原始线索')
  }
  return <Dialog title="风险详情" subtitle={<CaseLink id={c.id}/>} footer={readonly(c)?<button type="button" className="btn" onClick={back}>返回</button>:<>
    <button type="button" className="btn" onClick={()=>open({type:'newTask',caseId:c.id,title:r.advice.replace(/。$/,''),reason:r.detail,source:r.source,issue:r.title})}>转为补证任务</button>
    <button type="button" className="btn primary" disabled={r.acknowledged||compact} onClick={acknowledge}>{r.acknowledged?'已复核':'标记已复核'}</button>
  </>}>
    <div className="flow"><div className="row"><Badge tone={r.level==='高'?'red':'gold'}>{r.level}风险</Badge><h3>{r.title}</h3></div>
      <Dict rows={[['风险类型',r.type+'风险'],['可能影响',r.detail],['来源材料',<Ref key={id} caseId={c.id} id={r.source}/>],['建议行动',r.advice]]}/>
      <Notice>{compact?'请在授权桌面工作台复核。':'标记已复核仅记录律师已经查阅，保留风险记录及后续补证任务。'}</Notice>
    </div>
  </Dialog>
}
function Member({name}:{name:string}){
  const {data,open,back}=useDesk()
  const p=people.find(v=>v.name===name)!
  const tasks=data.tasks.filter(t=>t.owner===name&&activeTask(t))
  const matters=data.cases.filter(c=>!readonly(c)&&c.members.includes(name))
  return <Dialog title="成员详情" drawer footer={<button className="btn" type="button" onClick={back}>返回</button>}>
    <div className="flow"><div className="row"><Avatar name={p.name} size={46}/><div><h2>{p.name}</h2><p className="sub">{p.team} · {p.role}</p></div></div>
      <Notice>{p.duty}</Notice>
      <h3>未结任务（{tasks.length}）</h3><div className="sheet-list">{tasks.map(t=><button key={t.id} type="button" className="list-row" onClick={()=>open({type:'task',id:t.id})}><ListChecks size={16}/><span className="row-text"><strong>{t.title}</strong><span className="secondary">{t.due.replace('T',' ')}</span></span><ChevronRight size={15}/></button>)}</div>
      <h3>共同办理的案件（{matters.length}）</h3>
      {matters.map(c=><CaseLink key={c.id} id={c.id}/>)}
      {!tasks.length&&!matters.length&&<p className="sub">当前授权范围内没有共同的办案记录。</p>}
    </div>
  </Dialog>
}
function SearchAll(){
  const {data,open,navigate,replace}=useDesk()
  const [q,query]=useState('')
  const [cursor,select]=useState(0)
  const results=[
    ...data.cases.filter(c=>match(q,c.title,c.serial,c.client,c.cause,c.opponent)&& (!!q.trim()||data.recent.includes(c.id))).map(c=>({title:c.title,sub:c.serial,type:'案件',icon:Folder,go:()=>navigate(toCase(c.id))})),
    ...data.tasks.filter(t=>q.trim()&&match(q,t.title,t.reason,t.owner)).map(t=>({title:t.title,sub:caseOf(data,t.caseId)?.title,type:'任务',icon:ListChecks,go:()=>open({type:'task',id:t.id})})),
    ...data.files.filter(f=>q.trim()&&match(q,f.file,f.name,f.source,f.quote,f.correction)).map(f=>({title:f.name,sub:caseOf(data,f.caseId)?.title,type:'材料',icon:FileText,go:()=>open({type:'source',id:f.id})})),
    ...data.facts.filter(f=>q.trim()&&match(q,f.title,f.note)).map(f=>({title:f.title,sub:caseOf(data,f.caseId)?.title,type:'事实',icon:FileSearch,go:()=>open({type:'fact',id:f.id})})),
  ]
  return <Dialog title="全局搜索" onSubmit={()=>results[cursor]?.go()} className="search-panel">
    <div className="flow" onKeyDown={e=>{
      if(e.target instanceof HTMLInputElement&&(e.key==='ArrowDown'||e.key==='ArrowUp')&&results.length){
        e.preventDefault()
        const next=(cursor+(e.key==='ArrowDown'?1:-1)+results.length)%results.length
        select(next)
        document.getElementById('result-'+next)?.scrollIntoView({block:'nearest'})
      }
    }}>
      <Query placeholder="输入案号、当事人、任务或材料关键词" value={q} autoFocus onChange={v=>{query(v);select(0)}}/>
      <span className="sub">{q.trim()?'共 '+results.length+' 条结果':'最近访问'} · ↑ ↓ 选择，Enter 打开</span>
      <div className="sheet-list">{results.map(({title,sub,icon:Icon,type,go},i)=><button type="button" key={i} id={'result-'+i} onClick={go} className={'list-row '+(cursor===i?'focused':'')}><Icon size={18}/><span className="row-text"><strong>{title}</strong><span className="secondary">{sub}</span></span><Badge>{type}</Badge></button>)}</div>
      {!results.length&&<Empty title="没有匹配项" desc="请更换关键词后重试。"/>}
    </div>
  </Dialog>
}

function Help(){
  const {navigate,back,live,data}=useDesk()
  return <Dialog title="案轴 CaseAxis" subtitle={`${data.currentUser?.team ?? (live?'服务端工作空间':'明川律师事务所')} · ${live?'live 工作空间':'本地演示空间'}`} footer={<><button type="button" className="btn" onClick={back}>返回</button><button type="button" className="btn primary" onClick={()=>navigate(toCase('c1'))}>打开借贷样案<ArrowRight size={15}/></button></>}>
    <div className="flow">
      <Notice tone="gold">人物、公司与办案材料均为虚构。请只使用测试数据。当前页面不提供法律意见，也不会向任何人发送材料。</Notice>
      <h3>从一条发现开始</h3>
      <p>打开借贷样案，进入「证据挖掘」，选择不利线索，查看投资款原话和前后文。可以转为补证任务，回到任务中心分配和复查。</p>
      <h3>核对变化</h3>
      <p>在证据材料库校正识别文本，原话和旧版本会保留。关联事实转为待重核，旧分析标为过期，策略需重新复核。</p>
      <h3>使用提示</h3>
      <p>按 Ctrl / ⌘ + K 搜索，按 Esc 返回上层。窄屏从左上角切换模块。关键审批留在桌面工作台。</p>
      <p className="sub">{live?'当前页面的案件与操作记录来自服务端。浏览器只保存登录令牌与界面状态，服务端会按账号权限记录变更。':'本地操作保存在当前标签页的会话存储中。仅记录所选文件的名称、大小以及手动输入的示例内容。关闭或重置会话后可能丢失。'}</p>
    </div>
  </Dialog>
}
function Reset(){
  const {back,reset,live}=useDesk()
  return <Dialog title={live?'重新加载服务端数据':'还原演示数据'} footer={<><button className="btn" type="button" onClick={back}>取消</button><button className="btn danger" type="button" onClick={reset}>{live?'重新加载':'确认还原'}</button></>}>
    <p>{live?'将重新从服务端读取当前账号可见的案件、材料、任务和审计摘要，不会删除服务端数据。':'这会清除当前标签页中新建的演示案件、材料登记、任务、日程和审核记录，并恢复初始样案。本机原文件不受影响。'}</p>
  </Dialog>
}

