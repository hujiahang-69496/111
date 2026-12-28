'use client'
import { useState } from 'react'
import { Calendar, CalendarPlus, Check, ChevronRight, Clock3, Folder, MapPin, Pencil, Plus, UserRound } from 'lucide-react'
import { addEvent, activeTask, advanceTask, caseOf, dayOf, fullDate, me, nextStates, offset, pad, readonly, stamp, taskStates, taskTypes, uid, type Appointment, type Modal, type Task, type TaskState } from '../lib/model'
import { Avatar, Badge, CaseLink, CaseSelect, Dialog, Dict, ErrorLine, Field, FormButtons, Notice, Ref, Select, useDesk } from './ui'
import { TaskBadge } from './Lists'
import { colors } from './Dashboard'
import { caseAxisApi } from '../lib/api'

export function NewTask({options:o}:{options:Extract<Modal,{type:'newTask'}>}) {
  const {data,edit,back,toast,today,compact,reload,live}=useDesk()
  const [caseId,setCase]=useState(o.caseId||'')
  const [title,setTitle]=useState(o.title||'')
  const [description,explain]=useState(o.reason||'')
  const [standard,setStandard]=useState('')
  const [owner,pick]=useState(me)
  const [due,deadline]=useState(offset(today,1)+'T17:00')
  const [type,setType]=useState(o.title?.startsWith('核验法源')?'法律研究':'证据收集')
  const [urgent,priority]=useState(false)
  const [err,error]=useState('')
  const [saving,setSaving]=useState(false)
  const c=caseOf(data,caseId)
  const draft=o.draft||compact
  const save=()=>{
    if(!c||!c.members.includes(owner)||readonly(c))return error('请选择可办理的案件和本案成员。')
    if(!title.trim()||!description.trim()||!standard.trim()||!due)return error('请填写任务名称、目的、截止时间和完成标准。')
    if(o.draft&&(!data.agent||!data.drafts))return error('智能体草稿权限已关闭。')
    if(caseAxisApi.isLive()){
      if(saving)return
      setSaving(true)
      const ownerIndex=c.members.indexOf(owner)
      const ownerId=c.memberIds?.[ownerIndex] ?? data.currentUser?.id
      if(!ownerId)return error('无法确定任务负责人的服务端身份。')
      void (async()=>{
        try{
          await caseAxisApi.request(`/v1/cases/${encodeURIComponent(c.id)}/tasks`,{method:'POST',body:{title:title.trim(),type,owner_id:ownerId,due_at:new Date(due).toISOString(),reason:description.trim(),deliverable_standard:standard.trim(),priority:urgent?'URGENT':'NORMAL',source_ids:o.source?[o.source]:[],issue_id:o.issue}})
          await reload();back();toast(draft?'已保存任务草稿':'任务已分配给'+owner)
        }catch(error){toast(error instanceof Error?error.message:'任务创建失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    if(!edit(c,(s,record)=>{
      const task:Task={id:uid('task'),caseId,title:title.trim(),type,owner,due,reason:description.trim(),standard:standard.trim(),issue:o.issue,source:o.source,urgent,
        status:draft?'DRAFT':'READY',history:[stamp().replace('T',' ')+(draft?' · 保存草稿':' · 律师确认并分配')]}
      s.tasks.unshift(task)
      addEvent(s,record,'tasks',(draft?'新增任务草稿':'分配任务给'+owner)+' · '+task.title,description)
    }))return
    back()
    toast(draft?'已保存草稿，待律师确认':'任务已分配给'+owner)
  }
  return <Dialog title={draft?'新建任务草稿':'新建任务'} subtitle={c&&o.caseId?c.title:(live?'任务将保存到服务端工作空间':'任务将在本地演示空间保存')} onSubmit={save} footer={<FormButtons submit={draft?'保存草稿':'确认分配'} loading={saving}/>}>
    <div className="form-grid">
      {!o.caseId&&<Field label="关联案件" required wide><CaseSelect required writable value={caseId} onChange={v=>{setCase(v);pick(me)}}/></Field>}
      <Field label="任务名称" required wide><input required maxLength={100} value={title} onChange={e=>setTitle(e.target.value)} placeholder="如 核对收款账户与转账凭证"/></Field>
      <Field label="任务类型"><Select label="任务类型" value={type} onChange={e=>setType(e.target.value)} options={taskTypes}/></Field>
      <Field label="负责人" required><Select label="负责人" value={owner} onChange={e=>pick(e.target.value)} options={c?.members||[me]}/></Field>
      <Field label="截止时间" required><input type="datetime-local" required value={due} onChange={e=>deadline(e.target.value)}/></Field>
      <Field label="优先级"><Select label="优先级" value={urgent?'urgent':'normal'} options={{normal:'普通',urgent:'紧急'}} onChange={e=>priority(e.target.value==='urgent')}/></Field>
      <Field label="任务目的" required wide><textarea required maxLength={600} value={description} rows={2} onChange={e=>explain(e.target.value)} placeholder="需补什么、为何需要、影响哪个争点"/></Field>
      <Field label="完成标准" required wide><input required maxLength={200} value={standard} onChange={e=>setStandard(e.target.value)} placeholder="如 提交包含日期与流水号的核对表"/></Field>
      {o.source&&<div className="span"><Ref id={o.source} caseId={caseId}/></div>}
      {draft&&<div className="span"><Notice>草稿尚未派发，请在桌面任务中心提请批准。</Notice></div>}
      <div className="span"><ErrorLine>{err}</ErrorLine></div>
    </div>
  </Dialog>
}
const actions:Record<TaskState,string>={DRAFT:'退回草稿',PENDING_APPROVAL:'提交批准',READY:'批准并分配',IN_PROGRESS:'开始办理',PENDING_REVIEW:'提交复查',COMPLETED:'复查通过',BLOCKED:'标记阻塞',CANCELLED:'取消任务'}
const verb=(to:TaskState,from:TaskState)=>to==='READY'&&from==='BLOCKED'?'解除阻塞':to==='READY'&&['COMPLETED','CANCELLED'].includes(from)?'重新打开':to==='IN_PROGRESS'&&from==='PENDING_REVIEW'?'退回修改':actions[to]
export function TaskDetail({id}:{id:string}){
  const {data,edit,back,toast,now,compact,reload}=useDesk()
  const t=data.tasks.find(v=>v.id===id)!
  const c=caseOf(data,t.caseId)!
  const [remark,write]=useState('')
  const [err,error]=useState('')
  const [transfer,setTransfer]=useState(false)
  const [owner,pick]=useState(t.owner)
  const [due,deadline]=useState(t.due)
  const [confirm,setConfirm]=useState(false)
  const [saving,setSaving]=useState(false)
  const available=nextStates[t.status]
  const approve=t.status==='PENDING_REVIEW'||t.status==='PENDING_APPROVAL'
  const submit=(target:TaskState)=>{
    if(target==='CANCELLED'&&!confirm){setConfirm(true);return}
    if(!available.includes(target))return
    if((['PENDING_REVIEW','BLOCKED','CANCELLED','DRAFT'].includes(target)||approve&&target==='IN_PROGRESS')&&!remark.trim())return error(target==='PENDING_REVIEW'?'请填写本次交付成果。':'请填写处理意见或原因。')
    if(caseAxisApi.isLive()){
      if(saving)return
      setSaving(true)
      void (async()=>{
        try{
          await caseAxisApi.request(`/v1/tasks/${encodeURIComponent(id)}/transitions`,{method:'POST',ifMatch:t.version,body:{to:target,note:remark.trim()}})
          await reload();setConfirm(false);error('');write('');if(['COMPLETED','CANCELLED','PENDING_REVIEW'].includes(target))back();toast('任务状态已更新为“'+taskStates[target]+'”')
        }catch(error){toast(error instanceof Error?error.message:'任务状态更新失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    if(!edit(c,(s,record)=>{
      const task=s.tasks.find(v=>v.id===id)!
      if(advanceTask(task,target,remark.trim()))addEvent(s,record,'tasks',verb(target,t.status)+' · '+task.title,remark)
    }))return
    setConfirm(false);error('');write('')
    if(['COMPLETED','CANCELLED','PENDING_REVIEW'].includes(target))back()
    toast('任务状态已更新为“'+taskStates[target]+'”')
  }
  const assign=()=>{
    if(!remark.trim()||!c.members.includes(owner)||!due)return error('请核对负责人、期限并说明调整原因。')
    if(caseAxisApi.isLive()){
      if(saving)return
      setSaving(true)
      const ownerIndex=c.members.indexOf(owner)
      const ownerId=c.memberIds?.[ownerIndex] ?? data.currentUser?.id
      if(!ownerId)return error('无法确定新负责人的服务端身份。')
      void (async()=>{
        try{
          await caseAxisApi.request(`/v1/tasks/${encodeURIComponent(id)}/assignment`,{method:'PATCH',ifMatch:t.version,body:{owner_id:ownerId}})
          await reload();setTransfer(false);write('');error('');toast('负责人和期限已更新')
        }catch(error){toast(error instanceof Error?error.message:'任务分配更新失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    if(!edit(c,(s,record)=>{
      const task=s.tasks.find(v=>v.id===id)!
      const note=task.owner+' → '+owner+' · '+due.replace('T',' ')+' · '+remark
      task.owner=owner;task.due=due
      task.history??=[];task.history.unshift(stamp().replace('T',' ')+' · 调整分工 · '+note)
      addEvent(s,record,'tasks','调整任务 · '+task.title,note)
    }))return
    setTransfer(false);write('');error('');toast('负责人和期限已更新')
  }
  const blocked=readonly(c)||approve&&compact
  return <Dialog drawer title="任务详情" subtitle={<CaseLink id={t.caseId}/>} footer={blocked?<button className="btn" type="button" onClick={back}>关闭</button>:transfer?<><button className="btn" type="button" disabled={saving} onClick={()=>setTransfer(false)}>取消调整</button><button className={'btn primary'+(saving?' loading':'')} type="button" disabled={saving} aria-busy={saving} onClick={assign}>{saving?'处理中…':'确认调整'}</button></>:confirm?<><button type="button" className="btn" disabled={saving} onClick={()=>setConfirm(false)}>继续办理</button><button type="button" className={'btn danger'+(saving?' loading':'')} disabled={saving} aria-busy={saving} onClick={()=>submit('CANCELLED')}>{saving?'处理中…':'确认取消任务'}</button></>:<>
    {available.slice(1).reverse().map(key=><button key={key} type="button" disabled={saving} className={'btn '+(key==='CANCELLED'?'danger':'')} onClick={()=>submit(key)}>{verb(key,t.status)}</button>)}
    <button className={'btn primary'+(saving?' loading':'')} type="button" disabled={saving} aria-busy={saving} onClick={()=>submit(available[0])}>{saving?'处理中…':verb(available[0],t.status)}</button></>}>
    <div className="flow">
      <h2>{t.title}</h2><div className="row"><TaskBadge task={t}/><Badge>{t.type}</Badge>{t.urgent&&<Badge tone="red">紧急</Badge>}{activeTask(t)&&t.due<now&&<Badge tone="red">已逾期</Badge>}</div>
      <Dict rows={[['负责人',<span key="name" className="inline"><Avatar name={t.owner} size={23}/>{t.owner}</span>],['截止时间',t.due.replace('T',' ')],['任务目的',t.reason],['关联争点',t.issue||'尚未关联'],['完成标准',t.standard]]}/>
      {t.source&&<div><Ref id={t.source} caseId={t.caseId}/></div>}
      {t.result&&<blockquote>提交成果　{t.result}</blockquote>}
      {blocked&&<Notice>{readonly(c)?'当前案件只读。':'待审批任务请在授权桌面工作台处理。'}</Notice>}
      {!blocked&&activeTask(t)&&!confirm&&<button type="button" className="text-link fit" onClick={()=>{setTransfer(!transfer);error('')}}><Pencil size={14}/>{transfer?'收起调整':'调整负责人或期限'}</button>}
      {transfer&&<div className="form-grid"><Field label="新负责人"><Select label="新负责人" options={c.members} value={owner} onChange={e=>pick(e.target.value)}/></Field><Field label="新截止时间"><input type="datetime-local" value={due} onChange={e=>deadline(e.target.value)}/></Field></div>}
      {!blocked&&<Field label={transfer?'调整原因':confirm?'取消原因':t.status==='IN_PROGRESS'?'交付成果 / 处理意见':'处理意见'}><textarea rows={3} maxLength={500} placeholder="记录处理结果、退回或阻塞原因" value={remark} onChange={e=>{write(e.target.value);error('')}}/></Field>}
      <ErrorLine>{err}</ErrorLine>
      {!!t.history?.length&&<details><summary>任务历史（{t.history.length}）</summary>{t.history.map((h,i)=><p className="sub" key={i}>{h}</p>)}</details>}
    </div>
  </Dialog>
}
export function EventForm({start,caseId,existing}:{start:string;caseId?:string;existing?:Appointment}) {
  const {data,edit,toast,back}=useDesk()
  const [id,setCase]=useState(caseId||existing?.caseId||'')
  const [title,setTitle]=useState(existing?.title||'')
  const [where,place]=useState(existing?.where||'')
  const [type,select]=useState(existing?.type||'会面')
  const [day,setDay]=useState(start)
  const [time,at]=useState(existing?.time.slice(11)||'09:00')
  const [end,until]=useState(existing?.end.slice(11)||'10:00')
  const [err,error]=useState('')
  const c=caseOf(data,id)
  const save=()=>{
    if(!c||readonly(c)||!title.trim())return error('请选择可办理案件并填写日程标题。')
    if(!day||!time||!end||time>=end)return error('结束时间需要晚于开始时间。')
    const a={id:existing?.id||uid('meeting'),caseId:id,title:title.trim(),where:where.trim()||'地点待定',time:day+'T'+time,end:day+'T'+end,type}
    if(!edit(c,(s,record)=>{
      s.calendar=[a,...s.calendar.filter(item=>item.id!==a.id)]
      addEvent(s,record,'tasks',(existing?'调整日程':'登记日程')+' · '+a.title,a.time.replace('T',' '))
    }))return
    back();toast('日程已保存')
  }
  return <Dialog title={existing?'编辑日程':'新建日程'} onSubmit={save} footer={<FormButtons submit="保存日程"/>}>
    <div className="form-grid">
      <Field label="关联案件" required wide>{caseId||existing?<span>{c?.title}</span>:<CaseSelect required value={id} onChange={setCase} writable/>}</Field>
      <Field label="日程标题" required wide><input required maxLength={100} value={title} onChange={e=>setTitle(e.target.value)} placeholder="如 庭前证据交换"/></Field>
      <Field label="类型"><Select label="日程类型" options={Object.keys(colors)} value={type} onChange={e=>select(e.target.value)}/></Field>
      <Field label="日期"><input type="date" required value={day} onChange={e=>setDay(e.target.value)}/></Field>
      <Field label="开始时间"><input type="time" required value={time} onChange={e=>at(e.target.value)}/></Field>
      <Field label="结束时间"><input type="time" required value={end} onChange={e=>until(e.target.value)}/></Field>
      <Field label="地点" wide><input maxLength={100} value={where} onChange={e=>place(e.target.value)} placeholder="可填会议室、法院或线上会议"/></Field>
      <div className="span"><Notice>按设备所在时区登记，程序日期请以核实后的通知为准。不会发送邀请或短信。</Notice><ErrorLine>{err}</ErrorLine></div>
    </div>
  </Dialog>
}
export function EventDetail({id}:{id:string}){
  const {data,edit,open,back,toast}=useDesk()
  const [editing,setEdit]=useState(false)
  const [cancel,setCancel]=useState(false)
  const [why,reason]=useState('')
  const a=data.calendar.find(a=>a.id===id)!
  if(editing)return <EventForm start={a.time.slice(0,10)} existing={a}/>
  const c=caseOf(data,a.caseId)!
  const remove=()=>{
    if(!why.trim())return
    if(!edit(c,(s,record)=>{
      s.calendar=s.calendar.filter(e=>e.id!==id)
      addEvent(s,record,'tasks','取消日程 · '+a.title,a.time.replace('T',' ')+' · '+why)
    }))return
    back();toast('日程已取消，原因已记录')
  }
  return <Dialog title="日程详情" subtitle={<CaseLink id={c.id}/>} footer={readonly(c)?<button className="btn" type="button" onClick={back}>返回</button>:cancel?<><button type="button" className="btn" onClick={()=>setCancel(false)}>保留日程</button><button type="button" className="btn danger" disabled={!why.trim()} onClick={remove}>确认取消</button></>:<>
    <button type="button" className="text-link red-text" onClick={()=>setCancel(true)}>取消日程</button><span className="spacer"/><button type="button" className="btn" onClick={()=>setEdit(true)}>编辑日程</button><button type="button" className="btn primary" onClick={()=>open({type:'newTask',caseId:c.id,title:'准备'+a.title,reason:fullDate(a.time)+' · '+a.title})}>新建相关任务</button></>}>
    <div className="flow"><div className="row"><Badge tone={colors[a.type]}>{a.type}</Badge><h3>{a.title}</h3></div>
      <Dict rows={[['时间',fullDate(a.time)+' '+a.time.slice(11)+' – '+a.end.slice(11)],['地点',a.where]]}/>
      {cancel&&<Field label="取消原因" required><textarea value={why} onChange={e=>reason(e.target.value)} placeholder="请先核实期限或通知变更"/></Field>}
    </div>
  </Dialog>
}

