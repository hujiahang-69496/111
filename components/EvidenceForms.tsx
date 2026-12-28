'use client'
import { useEffect, useRef, useState } from 'react'
import { ArrowDownToLine, Check, ChevronRight, CircleCheck, ClipboardCheck, FileSearch, FileText, FileUp, Folder, ListPlus, LoaderCircle, Plus, ScanSearch, Shield, Sparkles, UploadCloud, X } from 'lucide-react'
import { addEvent, canUseSource, caseFiles, caseOf, changeSource, dayOf, factLabels, fullDate, inCase, me, miningBlock, readonly, stamp, supportLabels, toCase, uid, type Evidence, type Fact, type Practice, type Review } from '../lib/model'
import { categoryTones, findings, sampleIntact } from '../lib/analysis'
import { caseAxisApi } from '../lib/api'
import { Avatar, Badge, CaseLink, CaseSelect, Dialog, Dict, Empty, ErrorLine, Field, FormButtons, IconButton, Notice, Ref, Segmented, Select, useDesk } from './ui'
import { FileBadge } from './Lists'
import { FactBadge, Support } from './CaseRoom'

const groups=['待归类','合同及变更','凭证流水','聊天与函件','音像','身份授权','通知与程序','专业报告','其他']
const size=(n:number)=>n<1024?n+' B':n<1024**2?(n/1024).toFixed(1)+' KB':(n/1024**2).toFixed(1)+' MB'

export function UploadFiles({c}:{c?:Practice}){
  const {data,edit,back,toast,navigate}=useDesk()
  const [caseId,pick]=useState(c?.id||'')
  const [group,select]=useState(groups[0])
  const [files,setFiles]=useState<{name:string;bytes:number}[]>([])
  const [who,by]=useState('')
  const [purpose,why]=useState('')
  const [dragging,hover]=useState(false)
  const [err,error]=useState('')
  const [done,receipt]=useState<string[]>([])
  const fileInput=useRef<HTMLInputElement>(null)
  const selected=caseOf(data,caseId)
  const add=(list:FileList|null)=>{
    if(!list)return
    const added=Array.from(list).map(f=>({name:f.name,bytes:f.size}))
    setFiles(prev=>[...prev,...added])
    error('')
  }
  const save=()=>{
    if(done.length)return
    if(!selected||readonly(selected))return error('请先选择可办理的案件。')
    if(!files.length||!who.trim()||!purpose.trim())return error('请选择文件并填写提供人及证明目的。')
    if(files.some(f=>!f.bytes))return error('存在空文件，请移除后再登记。')
    const list:Evidence[]=files.map(f=>({id:uid('file'),caseId,name:f.name.replace(/\.[^.]+$/,'')||f.name,file:f.name,category:group,source:who.trim(),locator:'',date:'',received:stamp(),quote:'',before:'',after:'',version:1,status:'LOCAL',purpose:purpose.trim(),carrier:'原件待核',local:true,bytes:f.bytes}))
    if(edit(selected,(s,r)=>{
      s.files.unshift(...list)
      addEvent(s,r,'evidence','登记 '+list.length+' 份本地材料','待补录定位与原文，尚未纳入分析。')
    })){receipt(list.map(f=>f.id));error('')}
  }
  if(done.length)return <Dialog title="已登记本地材料" subtitle={selected?.title} footer={<><button type="button" className="btn" onClick={back}>完成</button><button type="button" className="btn primary" onClick={()=>navigate(toCase(caseId,'evidence'))}>前往材料库</button></>}>
    <div className="flow"><Notice>已新增 {done.length} 条文件记录。没有传输文件内容，也没有执行安全检查或 OCR。请手动补录演示原文和定位。</Notice>
      {done.map(id=><Ref key={id} caseId={caseId} id={id} short/>)}
    </div>
  </Dialog>
  return <Dialog title="上传材料" subtitle={c?.title} onSubmit={save} footer={<FormButtons submit={'登记材料'+(files.length?'（'+files.length+'）':'')}/>}>
    <div className="flow">
      <Notice>仅供界面演练。只登记文件名和大小，不会读取或上传内容。请勿选择真实案卷。</Notice>
      {!c&&<Field label="关联案件" required><CaseSelect value={caseId} onChange={pick} required writable/></Field>}
      <input ref={fileInput} type="file" hidden multiple onChange={e=>{add(e.target.files);e.target.value=''}}/>
      <button className={'drop-area '+(dragging?'dragging':'')} type="button" onClick={()=>fileInput.current?.click()} onDragOver={e=>{e.preventDefault();hover(true)}} onDragLeave={()=>hover(false)} onDrop={e=>{e.preventDefault();hover(false);add(e.dataTransfer.files)}}>
        <UploadCloud size={30}/><strong>点击选择或拖入演示文件</strong><span className="sub">可一次选择多份材料</span>
      </button>
      {!!files.length&&<div className="uploads">{files.map((f,i)=><div className="row" key={i}><FileText size={17}/><span className="ellipsis">{f.name}</span><small>{size(f.bytes)}</small>{(files.slice(0,i).some(p=>p.name===f.name)||data.files.some(v=>v.file===f.name&&v.caseId===caseId))&&<Badge tone="gold">同名</Badge>}<IconButton icon={X} label={'移除 '+f.name} onClick={()=>setFiles(prev=>prev.filter((_,j)=>i!==j))}/></div>)}</div>}
      <div className="form-grid">
        <Field label="原始提供人" required><input required maxLength={60} value={who} onChange={e=>by(e.target.value)} placeholder="实际提供材料的人"/></Field>
        <Field label="内容分类"><Select label="内容分类" options={groups} value={group} onChange={e=>select(e.target.value)}/></Field>
        <Field label="证明目的" required wide><input required maxLength={160} value={purpose} onChange={e=>why(e.target.value)} placeholder="这批材料需要核查什么？"/></Field>
      </div>
      <ErrorLine>{err}</ErrorLine>
    </div>
  </Dialog>
}
export function Source({id}:{id:string}){
  const {data,open,edit,back,toast,compact,reload}=useDesk()
  const f=data.files.find(f=>f.id===id)!
  const c=caseOf(data,f.caseId)!
  const [correction,write]=useState(f.correction||f.quote)
  const [reason,note]=useState('')
  const [action,pick]=useState('read')
  const [carrier,mark]=useState(f.carrier)
  const [locator,locate]=useState(f.locator)
  const [when,setDate]=useState(f.date)
  const [err,error]=useState('')
  const [saving,setSaving]=useState(false)
  const locked=readonly(c)||compact
  const first=f.status==='LOCAL'
  const editing=first||action==='edit'
  const reject=action==='reject'
  const changes=correction.trim()!==(f.correction||f.quote)||carrier!==f.carrier||locator!==f.locator||when!==f.date
  const facts=inCase(data.facts,c.id).filter(t=>t.sources.includes(f.id)||t.contrary.includes(f.id))
  const save=(target:Review)=>{
    if(locked)return
    if((reject||action==='edit')&&!reason.trim())return error('请填写本次处理原因。')
    if(!reject&&(!correction.trim()||!locator.trim()))return error('请补录原文和定位信息后再审核。')
    if(!reject&&action==='edit'&&!changes)return error('尚无更正，请修改识别结果或载体。')
    if(caseAxisApi.isLive()){
      if(saving)return
      setSaving(true)
      void (async()=>{
        try{
          if(action==='edit'&&!reject){
            await caseAxisApi.request(`/v1/cases/${encodeURIComponent(c.id)}/sources/${encodeURIComponent(id)}/corrections`,{method:'POST',ifMatch:f.version,body:{text:correction.trim(),locator:locator.trim(),reason:reason.trim()}})
            await reload();back();toast('已创建新材料版本，相关事实待重核')
          }else{
            await caseAxisApi.request(`/v1/cases/${encodeURIComponent(c.id)}/sources/${encodeURIComponent(id)}/review`,{method:'POST',ifMatch:f.version,body:{decision:reject?'REJECTED':target,reason:reason.trim()||'完成材料审核'}})
            await reload();back();toast(reject?'已记录退回原因':'已完成材料审核')
          }
        }catch(error){toast(error instanceof Error?error.message:'材料操作失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    if(edit(c,(s,r)=>{
      const item=s.files.find(v=>v.id===id)!
      if(first&&!reject){
        item.quote=correction.trim();item.locator=locator.trim();item.date=when;item.status='PENDING_REVIEW';item.carrier=carrier
        addEvent(s,r,'evidence','补录本地内容 · '+item.name,'等待人工复核')
      }else{
        const previous=item.version
        const oldCarrier=item.carrier
        if(!reject)item.carrier=carrier
        const saved=changeSource(s,item,target,reason.trim(),reject?item.correction||item.quote:correction.trim())
        if(!saved&&oldCarrier!==carrier){
          item.version=previous+1
          addEvent(s,r,'evidence','更正载体 · '+item.name,reason,true)
        }
      }
      s.notificationsRead=s.notificationsRead.filter(n=>n!==id)
    })){
      back()
      toast(reject?'已记录退回原因':first?'内容已补录，等待审核':action==='edit'?'已留存原版本，相关分析待复核':'已通过内部材料审核')
    }
  }
  const foot=locked?<button className="btn" type="button" onClick={back}>返回</button>:reject?<><button type="button" className="btn" disabled={saving} onClick={()=>{pick('read');error('')}}>取消</button><button type="button" className={'btn danger'+(saving?' loading':'')} disabled={saving} aria-busy={saving} onClick={()=>save('REJECTED')}>{saving?'处理中…':'确认退回'}</button></>:<>
    {(first||f.status==='PENDING_REVIEW')&&<button className="btn danger" type="button" disabled={saving} onClick={()=>{pick('reject');error('')}}>退回补交</button>}
    {!first&&f.status!=='REJECTED'&&<button type="button" className="btn" disabled={saving} onClick={()=>{pick(editing?'read':'edit');write(f.correction||f.quote);mark(f.carrier);error('')}}>{editing?'取消更正':'更正识别结果'}</button>}
    <span className="spacer"/>
    <button className="btn" type="button" onClick={()=>open({type:'newTask',caseId:c.id,source:id,title:'补查'+f.name,reason:f.purpose})}>建补证任务</button>
    {first?<button className={'btn primary'+(saving?' loading':'')} type="button" disabled={saving} aria-busy={saving} onClick={()=>save('PENDING_REVIEW')}>{saving?'处理中…':'保存并送审'}</button>:editing||f.status==='PENDING_REVIEW'?<button className={'btn primary'+(saving?' loading':'')} type="button" disabled={saving} aria-busy={saving} onClick={()=>save('APPROVED')}>{saving?'处理中…':editing?'保存更正并审核':'审核通过'}</button>:<button className="btn primary" type="button" onClick={back}>完成</button>}
  </>
  return <Dialog title="来源核查" subtitle={<CaseLink id={c.id}/>} wide className="source-dialog" footer={foot}>
    <div className="source-grid">
      <div className="paper-stage">
        <div className="filebar"><FileText size={17}/><strong>{f.file}</strong><small>{f.bytes?size(f.bytes):'样例'}</small></div>
        {f.quote?<article className="paper">
          <div className="watermark">{f.local?'手动补录 · 演示':'虚构材料 · 原文摘录'}</div>
          <h3>{f.name}</h3><div className="paper-rule"/>
          <p>{f.before}</p><p><mark>{f.quote}</mark></p><p>{f.after}</p>
          <div className="paper-end">{f.date?fullDate(f.date):'形成时间待核'}</div>
        </article>:<Empty icon={FileSearch} title="未读取文件内容" desc="本地演示只登记文件信息。请在右侧手动补录一段示例文字及原件位置。"/>}
        <div className="anchor">{f.locator||'尚未登记定位'} · {f.local?'手动录入':'原始版本 V1'}</div>
      </div>
      <div className="flow source-detail">
        <div className="between"><h3>材料信息</h3><FileBadge file={f}/></div>
        <Dict rows={[['提供人',f.source],['接收时间',f.received.replace('T',' ')],['内容分类',f.category],['原始载体',f.carrier],['证明目的',f.purpose]]}/>
        {f.status==='REJECTED'&&<Notice tone="red">已退回。{f.reason}</Notice>}
        {first&&!locked&&!reject&&<>
          <Field label="原件位置" required><input required value={locator} placeholder="如 第 2 页第 3 段" onChange={e=>locate(e.target.value)} maxLength={100}/></Field>
          <Field label="形成日期" hint="不明确时请留空。"><input type="date" value={when} onChange={e=>setDate(e.target.value)}/></Field>
        </>}
        {editing&&!reject&&!locked&&<>
          <Field label="载体记录"><Select label="载体记录" options={[...new Set([f.carrier,'电子原件','已核原件','原件待核','扫描件','复印件'])]} value={carrier} onChange={e=>mark(e.target.value)}/></Field>
          <Field label={first?'演示原文':'更正后的识别结果'} required><textarea value={correction} maxLength={1200} rows={3} onChange={e=>write(e.target.value)}/></Field>
        </>}
        {(reject||action==='edit')&&!locked&&<Field label={reject?'退回原因':'更正理由'} required><textarea rows={2} maxLength={400} value={reason} onChange={e=>note(e.target.value)} placeholder="说明需补交或修订的内容"/></Field>}
        {f.quote&&<><h3>当前识别版本 V{f.version}</h3><blockquote>{f.correction||f.quote}</blockquote></>}
        {!!f.previous?.length&&<details><summary>历史记录（{f.previous.length}）</summary>{f.previous.map(p=><div className="history-entry" key={p.version}>V{p.version} · {p.text}<p className="sub">{p.reason}</p></div>)}</details>}
        {!!facts.length&&<><h3>关联事实</h3>{facts.map(t=><button type="button" key={t.id} className="text-link fit" onClick={()=>open({type:'fact',id:t.id})}>{t.title}<ChevronRight size={14}/></button>)}</>}
        <Notice tone={editing?'gold':'blue'}>{locked?compact?'当前仅可查阅，关键审核请在桌面进行。':'归档记录只读。':editing&&!first?'原始文字保持不变。更正后相关已确认事实将进入重核，旧分析会过期。':'内部审核仅确认材料登记情况，不代表法院采信。'}</Notice>
        <ErrorLine>{err}</ErrorLine>
      </div>
    </div>
  </Dialog>
}

export function NewFact({c}:{c:Practice}) {
  const {data,back,edit,toast,reload}=useDesk()
  const files=caseFiles(data,c)
  const [title,set]=useState('')
  const [when,at]=useState('')
  const [source,pick]=useState('')
  const [opposite,oppose]=useState('')
  const [note,write]=useState('')
  const [saving,setSaving]=useState(false)
  const save=()=>{
    if(!title.trim()||!source||!when||!canUseSource(data,c.id,source)||opposite===source||opposite&&!canUseSource(data,c.id,opposite))return
    if(caseAxisApi.isLive()){
      if(saving)return
      setSaving(true)
      void (async()=>{
        try{
          await caseAxisApi.request(`/v1/cases/${encodeURIComponent(c.id)}/facts`,{method:'POST',body:{title:title.trim(),when,note:note.trim()||'待律师核实',source_ids:[source],contrary_source_ids:opposite?[opposite]:[]}})
          await reload();back();toast('已登记事实，待律师审核')
        }catch(error){toast(error instanceof Error?error.message:'事实登记失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    if(edit(c,(s,r)=>{
      s.facts.unshift({id:uid('fact'),caseId:c.id,title:title.trim(),when,sources:[source],contrary:opposite?[opposite]:[],version:1,review:'PENDING_REVIEW',support:opposite?'CONFLICTED':'UNASSESSED',note:note.trim()||'待律师核实'})
      addEvent(s,r,'facts','登记待核事实 · '+title)
    })){back();toast('已登记事实，待律师审核')}
  }
  return <Dialog title="登记事实命题" subtitle={c.title} onSubmit={save} footer={<FormButtons submit="提交审核" disabled={!source||!when||!title.trim()} loading={saving}/>}>
    {files.length?<div className="flow">
      <Notice>一条记录只描述一项可核实的事件。仅登记明确日期，原始表述保留在来源中。</Notice>
      <Field label="事实命题" required><input value={title} maxLength={150} onChange={e=>set(e.target.value)} placeholder="如 对方在聊天中提到已归还款项"/></Field>
      <Field label="发生日期" required><input type="date" value={when} onChange={e=>at(e.target.value)}/></Field>
      <Field label="来源材料" required><Select label="来源材料" options={Object.fromEntries(files.map(f=>[f.id,f.name]))} include="选择已审核的材料" value={source} onChange={e=>{pick(e.target.value);if(opposite===e.target.value)oppose('')}}/></Field>
      {source&&<Ref caseId={c.id} id={source}/>}
      <Field label="相反材料"><Select label="相反材料" options={Object.fromEntries(files.filter(f=>f.id!==source).map(f=>[f.id,f.name]))} include="未发现或待核" value={opposite} onChange={e=>oppose(e.target.value)}/></Field>
      <Field label="核查说明"><textarea rows={2} value={note} maxLength={500} onChange={e=>write(e.target.value)}/></Field>
    </div>:<Empty title="没有可用来源" desc="请先在证据材料库完成至少一份材料的审核。"/>}
  </Dialog>
}
export function FactDetail({id}:{id:string}){
  const {data,edit,toast,back,open,compact,reload}=useDesk()
  const f=data.facts.find(f=>f.id===id)!
  const c=caseOf(data,f.caseId)!
  const [note,write]=useState('')
  const [support,pick]=useState(f.support)
  const [checked,check]=useState(false)
  const [err,error]=useState('')
  const [saving,setSaving]=useState(false)
  const locked=readonly(c)||compact
  const invalid=[...f.sources,...f.contrary].some(ref=>!canUseSource(data,c.id,ref))
  const decide=(review:Fact['review'])=>{
    if(locked)return
    if(!note.trim())return error('请填写复核意见或驳回理由。')
    if(review==='LAWYER_ACCEPTED'&&(invalid||!checked||support==='UNASSESSED'))return error('请核对引用、选择证据支持状态并确认已复核原文。')
    if(caseAxisApi.isLive()){
      if(review==='PENDING_REVIEW')return error('当前状态不能提交该复核动作。')
      if(saving)return
      setSaving(true)
      void (async()=>{
        try{
          await caseAxisApi.request(`/v1/cases/${encodeURIComponent(c.id)}/facts/${encodeURIComponent(id)}/review`,{method:'POST',ifMatch:f.version,body:{decision:review==='LAWYER_ACCEPTED'?'LAWYER_ACCEPTED':review,support_status:support==='PARTIAL'?'PARTIALLY_SUPPORTED':support==='NEEDS_MORE'?'NEEDS_MORE_EVIDENCE':support,note:note.trim()}})
          await reload();back();toast('已记录事实复核意见')
        }catch(error){toast(error instanceof Error?error.message:'事实复核失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    if(edit(c,(s,r)=>{
      const current=s.facts.find(v=>v.id===id)!
      current.version++;current.review=review;current.note=note;current.support=support
      addEvent(s,r,'facts',factLabels[review]+' · '+current.title,'V'+current.version+' · '+note,true)
    })){back();toast('已记录事实复核意见')}
  }
  return <Dialog title="事实复核" subtitle={<CaseLink id={f.caseId}/>} drawer footer={locked?<button type="button" className="btn" onClick={back}>返回</button>:<>
    <button type="button" className="btn danger" disabled={saving} onClick={()=>decide('REJECTED')}>驳回</button><button type="button" className="btn" disabled={saving} onClick={()=>open({type:'newTask',caseId:c.id,title:'补证 · '+f.title,issue:f.title,reason:f.note,source:f.sources[0]})}>转补证任务</button>
    <button className={'btn primary'+(saving?' loading':'')} type="button" disabled={invalid||saving} aria-busy={saving} onClick={()=>decide('LAWYER_ACCEPTED')}>{saving?'处理中…':'确认纳入底稿'}</button>
  </>}>
    <div className="flow">
      <div className="row"><span className="serial">{f.when} · V{f.version}</span><FactBadge f={f}/><Support f={f}/></div>
      <h2>{f.title}</h2><p className="prose">{f.note}</p>
      {[...f.sources,...f.contrary].map(ref=>{
        const source=data.files.find(file=>file.id===ref&&file.caseId===f.caseId)
        return <div className="flow compact-flow" key={ref}><h3>{f.sources.includes(ref)?'来源表述':'相反材料'}</h3>
          <blockquote>{source?.correction||source?.quote||'当前无法核对'}</blockquote><Ref id={ref} caseId={c.id}/></div>
      })}
      <Notice tone={invalid?'red':'gold'}>{invalid?'存在失效引用，请先修复来源。':locked?'当前为只读视图，签认请回到授权桌面。':'确认纳入底稿后，争议或补证标记仍可保留。还款主张不能直接用于扣减余额。'}</Notice>
      {!locked&&<>
        <Field label="证据支持状态"><Select label="证据支持状态" options={supportLabels} value={support} onChange={e=>pick(e.target.value as Fact['support'])}/></Field>
        <Field label="复核意见" required><textarea rows={3} maxLength={500} value={note} onChange={e=>write(e.target.value)} placeholder="说明确认范围、尚存争议或驳回理由"/></Field>
        <label className="check-line"><input type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/>我已核对原文及相反材料</label><ErrorLine>{err}</ErrorLine>
      </>}
    </div>
  </Dialog>
}


export function MiningConfig({c}:{c:Practice}){
  const {data,back,edit,toast,reload}=useDesk()
  const files=caseFiles(data,c)
  const hasChanges=!!c.analysisAt&&c.analysisAt!==c.snapshot
  const [mode,pick]=useState(hasChanges?'incremental':'full')
  const [issue,choose]=useState(c.issues[0]||'')
  const [selected,set]=useState(files.map(f=>f.id))
  const [agree,check]=useState(false)
  const [grants,setGrants]=useState<Record<string, unknown>[]>([])
  const [grantId,selectGrant]=useState('')
  const [saving,setSaving]=useState(false)
  useEffect(()=>{
    if(!caseAxisApi.isLive()) return
    void caseAxisApi.listAgentGrants(c.id).then(result=>setGrants(result.items.filter(item=>String(item.status)==='ACTIVE'))).catch(()=>setGrants([]))
  },[c.id])
  const block=miningBlock(data,c)
  const disabled=!!block||!selected.length||!agree||mode==='issue'&&!issue||mode==='incremental'&&!hasChanges
  const save=()=>{
    if(disabled)return
    if(caseAxisApi.isLive()){
      if(saving)return
      setSaving(true)
      void (async()=>{
        try{
          const started=await caseAxisApi.startMining(c.id,{ mode:mode==='issue'?'ISSUE':mode==='incremental'?'SOURCE_SET':'FULL_CASE', purpose:mode==='issue'?'围绕争议焦点：'+issue:'核查案件材料与已登记关系', source_ids:selected, grant_id:grantId || undefined })
          await caseAxisApi.pollJob(started.status_url)
          await reload()
          back();toast('已提交后端挖掘任务，结果已刷新')
        }catch(error){toast(error instanceof Error?error.message:'挖掘任务提交失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    if(edit(c,(s,r)=>{
      if(miningBlock(s,r))return
      r.analysisAt=r.snapshot;r.analysisTime=stamp()
      r.agentMode=mode==='issue'?'专项挖掘':mode==='incremental'?'增量重评':'全案挖掘'
      r.analysisIssue=mode==='issue'?issue:''
      r.analysisScope=selected
      r.analysisNote='本轮选取 '+selected.length+' 份已审核材料，完成本地原文关键词与已登记关系检查。未进行真实模型分析。'
      addEvent(s,r,'mining',r.agentMode+' · 本地检查 S'+r.snapshot,'选取 '+selected.length+' 份，排除 '+(inCase(s.files,c.id).length-selected.length)+' 份'+(r.analysisIssue?' · '+issue:''))
    })){back();toast('已完成本地检查，请核查线索')}
  }
  return <Dialog title="确认挖掘范围" subtitle={c.title+' · S'+c.snapshot} onSubmit={save} footer={<FormButtons submit={caseAxisApi.isLive()?'开始挖掘任务':'执行本地检查'} disabled={disabled} loading={saving}/>}>
    <div className="flow">
      <Segmented options={{full:'全案',issue:'指定争点',incremental:'增量重评'}} value={mode} onChange={pick} label="挖掘模式"/>
      {mode==='issue'&&<Field label="争议焦点"><Select label="争议焦点" include="请选择本次争点" options={c.issues} value={issue} onChange={e=>choose(e.target.value)}/></Field>}
      {mode==='incremental'&&<Notice tone="gold">{hasChanges?'旧快照 S'+c.analysisAt+' → 当前 S'+c.snapshot+'。本地示例会重查选中内容，实际影响范围由后端确定。':'当前无可供比较的差异版本。'}</Notice>}
      {caseAxisApi.isLive()&&<Field label="Agent 授权"><Select label="Agent 授权" include="使用后端自动授权" options={Object.fromEntries(grants.map(grant=>[String(grant.grant_id),`${String(grant.agent_id)} · ${String(grant.purpose)} · ${String(grant.used_tokens ?? 0)}/${String(grant.max_tokens ?? '∞')} tokens`]))} value={grantId} onChange={e=>selectGrant(e.target.value)}/></Field>}
      <Dict rows={[['代表方',c.client+' · '+c.role],['任务目的',c.goal],['范围','仅本案已审核文本 · 本次有效'],['工具','本地检索和关联检查，禁止原件外发']]}/>
      <h3>授权材料（{selected.length} / {files.length}）</h3>
      {files.map(f=><label key={f.id} className="check-line"><input type="checkbox" checked={selected.includes(f.id)} onChange={e=>set(e.target.checked?[...selected,f.id]:selected.filter(id=>id!==f.id))}/>{f.name} · V{f.version}</label>)}
      <Notice>{block||(sampleIntact(data,c)?'此演示按所选来源匹配预置样案线索。':'仅执行本地关键词和登记关系检查。')} 未调用外部模型，不会产生成本。</Notice>
      <label className="check-line"><input type="checkbox" checked={agree} onChange={e=>check(e.target.checked)}/>已确认本次使用范围与目标</label>
    </div>
  </Dialog>
}
export function FindingDetail({c,index}:{c:Practice;index:number}){
  const {data,open,edit,toast,back,reload}=useDesk()
  const [note,write]=useState('')
  const [err,error]=useState('')
  const [saving,setSaving]=useState(false)
  const f=findings(data,c)[index]
  const decide=(accepted:boolean)=>{
    if(!note.trim())return error('请填写处置理由。')
    const findingId = f?.id
    if(caseAxisApi.isLive() && findingId){
      if(saving)return
      setSaving(true)
      void (async()=>{
        try {
          await caseAxisApi.disposeFinding(c.id, findingId, accepted?'ADOPTED':'DEFERRED', note.trim())
          await reload(); back(); toast(accepted?'已采纳后端线索':'已暂缓后端线索')
        } catch (e) { error(e instanceof Error ? e.message : '线索处置失败') }
        finally { setSaving(false) }
      })()
      return
    }
    if(edit(c,(s,r)=>{
      r.dispositions??={}
      r.dispositions[f.title]=accepted?'已采纳线索':'暂不采纳'
      addEvent(s,r,'mining',r.dispositions[f.title]+' · '+f.title,note)
    })){back();toast('已记录处置意见，不改变事实状态')}
  }
  if(!f)return <Dialog title="线索待重核"><Notice tone="gold">输入已变化，请在当前快照重新挖掘。</Notice></Dialog>
  const draft=data.drafts&&data.agent
  return <Dialog title="核查线索" drawer subtitle={c.title} footer={readonly(c)?<button className="btn" type="button" onClick={back}>返回</button>:<>
    <button className={'btn'+(saving?' loading':'')} type="button" disabled={saving} aria-busy={saving} onClick={()=>decide(false)}>{saving?'处理中…':'暂不采纳'}</button>
    <button className={'btn'+(saving?' loading':'')} type="button" disabled={saving} aria-busy={saving} onClick={()=>decide(true)}>{saving?'处理中…':'采纳线索'}</button>
    <button className="btn primary" type="button" disabled={saving} onClick={()=>open({type:'newTask',title:f.next,reason:f.reason,caseId:c.id,source:f.refs[0],issue:f.issue,draft})}>{draft?'转补证草稿':'手动建任务'}</button>
  </>}>
    <div className="flow"><Badge tone={categoryTones[f.category]}>{f.category}</Badge><h2>{f.title}</h2>
      <Dict rows={[['关联争点',f.issue],['核查理由',f.reason],['其他解释',f.alternative],['建议行动',f.next]]}/>
      <h3>关联原文</h3>
      {f.refs.map(id=>{const source=data.files.find(file=>file.id===id&&file.caseId===c.id)
        return <div key={id} className="flow compact-flow"><blockquote>{source?.correction||source?.quote}</blockquote><Ref caseId={c.id} id={id}/></div>
      })}
      {!readonly(c)&&<><Field label="处置理由" hint="采纳线索不会直接确认事实。创建补证任务可先保留待核。"><textarea rows={3} value={note} maxLength={400} onChange={e=>write(e.target.value)}/></Field><ErrorLine>{err}</ErrorLine></>}
    </div>
  </Dialog>
}
export function Document({c}:{c:Practice}){
  const {data,back,open,toast}=useDesk()
  const [kind,pick]=useState('evidence')
  const [saving,setSaving]=useState(false)
  const files=inCase(data.files,c.id)
  const list=files.map(f=>{
    const missing=[f.status!=='APPROVED'?'未通过审核':'',!f.locator?'缺定位':'',!f.quote?'缺原文':'',/待核|复印|扫描/.test(f.carrier)?'载体待核':''].filter(Boolean)
    return {id:f.id,name:f.name,text:[f.source,f.locator||'待定位',f.purpose,f.carrier].join(' · '),missing}
  })
  const items=kind==='evidence'?list:list.filter(f=>f.missing.length)
  const title=kind==='evidence'?'证据目录':'补证清单'
  const download=async()=>{
    if(saving)return
    setSaving(true)
    const lines=['【内部演示草稿 · 禁止对外提交】',title,c.title,c.serial+' / S'+c.snapshot,'生成于 '+stamp().replace('T',' '),'',
      ...items.map((f,i)=>(i+1)+'. '+f.name+'\n'+f.text+'\n'+(f.missing.join('、')||'内部信息已核，正式核验待接入'))]
    try {
      if(caseAxisApi.isLive()){
        await caseAxisApi.createDocument(c.id,{kind:kind==='evidence'?'EVIDENCE_INDEX':'LEGAL_MEMO',title,content:lines.join('\n\n'),snapshot_id:`snap_${c.id}_${c.snapshot}`})
        toast('已保存服务端文书草稿')
      }
      const objectUrl=URL.createObjectURL(new Blob(['\uFEFF'+lines.join('\n\n')],{type:'text/plain;charset=utf-8'}))
      const link=document.createElement('a')
      link.href=objectUrl
      link.download=c.serial+'-'+title+'-内部演示草稿.txt'
      link.click()
      setTimeout(()=>URL.revokeObjectURL(objectUrl),2000)
    } catch(error) { toast(error instanceof Error?error.message:'文书草稿保存失败','error') }
    finally { setSaving(false) }
  }
  return <Dialog title="文书草稿" subtitle={c.title+' · S'+c.snapshot} footer={<><button className="btn" type="button" onClick={back} disabled={saving}>关闭</button><button type="button" className={'btn primary'+(saving?' loading':'')} disabled={!items.length||saving} aria-busy={saving} onClick={()=>void download()}>{saving?<LoaderCircle size={15} className="spin"/>:<ArrowDownToLine size={15}/>} {saving?'保存中…':'保存内部草稿'}</button></>}>
    <div className="flow">
      <Segmented options={{evidence:'证据目录',missing:'补证清单'}} value={kind} onChange={pick}/>
      <Notice tone="gold">仅供内部核对。{list.filter(f=>f.missing.length).length} 项待补，未接入原件校验、签署与发布服务。正式导出和对外提交未开放。</Notice>
      {items.map((f,i)=><div className="doc-item" key={f.id}>
        <div className="between"><h3>{i+1}. {f.name}</h3><button className="text-link" type="button" onClick={()=>open({type:'source',id:f.id})}>核对来源<ChevronRight size={14}/></button></div>
        <p className="sub">{f.text}</p>
        <div className="row">{f.missing.map(m=><Badge key={m} tone="gold">{m}</Badge>)}</div>
      </div>)}
      {!items.length&&<Empty title={kind==='evidence'?'暂无材料':'当前未登记材料缺口'}/>}
    </div>
  </Dialog>
}

