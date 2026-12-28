'use client'
import { useState } from 'react'
import { AlertTriangle, Archive, ArrowRight, Check, CheckCircle2, ChevronRight, ClipboardCheck, FileText, Folder, PencilLine, ShieldCheck, Sparkles } from 'lucide-react'
import { addEvent, caseOf, causes, closeBlocks, lifecycle, me, miningBlock, people, readonly, stages, stamp, strategyBlocks, toCase, uid, type Lifecycle as Phase, type Practice, type Store } from '../lib/model'
import { makeStore, sampleClaim } from '../lib/sample'
import { caseAxisApi } from '../lib/api'
import { Badge, Dialog, Dict, ErrorLine, Field, FormButtons, Notice, Segmented, Select, useDesk } from './ui'

type PartyForm=Pick<Practice,'client'|'role'|'opponent'|'goal'|'goalType'|'authorization'> & {topics:string;position:boolean}
const roles=['原告','被告','第三人','申请人','被申请人','其他']
const goals=['结果目标','时间目标','经济目标','和解目标','风险偏好','执行目标']
const blank:PartyForm={client:'',opponent:'',role:'',goal:'',goalType:goals[0],topics:'',authorization:'待核实',position:false}
function fields(c:Practice):PartyForm {
  return {client:c.client,opponent:c.opponent,role:c.role,goal:c.goal,goalType:c.goalType,topics:c.issues.join('\n'),authorization:c.authorization,position:c.position}
}
function normalized(v:PartyForm) {
  const {topics,...rest}=v
  return {...rest,client:v.client.trim(),opponent:v.opponent.trim(),goal:v.goal.trim(),issues:topics.split('\n').map(t=>t.trim()).filter(Boolean)}
}
const positionComplete=(v:PartyForm)=>!!(v.client.trim()&&v.role&&v.goal.trim()&&v.authorization&&v.authorization!=='待核实')
function PartyFields({v,onChange}:{v:PartyForm;onChange:(v:PartyForm)=>void}) {
  const {compact}=useDesk()
  const update=(patch:Partial<PartyForm>)=>onChange({...v,position:false,...patch})
  return <div className="form-grid">
    <Field label="我方当事人"><input maxLength={80} value={v.client} onChange={e=>update({client:e.target.value})} placeholder="委托人或单位名称"/></Field>
    <Field label="诉讼身份"><Select label="诉讼身份" include="待定" value={v.role} options={roles} onChange={e=>update({role:e.target.value})}/></Field>
    <Field label="对方当事人"><input maxLength={80} value={v.opponent} onChange={e=>update({opponent:e.target.value})} placeholder="可稍后补充"/></Field>
    <Field label="代理授权"><Select label="代理授权" value={v.authorization} options={['待核实','一般授权','特别授权']} onChange={e=>update({authorization:e.target.value})}/></Field>
    <Field label="目标类型"><Select label="目标类型" value={v.goalType} options={goals} onChange={e=>update({goalType:e.target.value})}/></Field>
    <Field label="客户目标" wide><textarea maxLength={400} rows={2} value={v.goal} onChange={e=>update({goal:e.target.value})} placeholder="请记录委托人明确表达的目标"/></Field>
    <Field label="争议焦点" hint="每行一个争点，可在办案中补充。" wide><textarea maxLength={600} rows={3} value={v.topics} onChange={e=>update({topics:e.target.value})} placeholder="如 两次对话是否提及同一笔款项？"/></Field>
    <div className="span flow compact-flow">
      <label className="check-line"><input type="checkbox" disabled={!positionComplete(v)||compact} checked={v.position} onChange={e=>update({position:e.target.checked})}/>已核对授权、我方诉讼身份与分析目标</label>
      {compact?<p className="sub">移动端可查看，代理立场由律师在桌面确认。</p>:!positionComplete(v)&&<p className="sub">补全我方、身份、授权范围与目标即可确认。未确认时可先收集材料。</p>}
    </div>
  </div>
}
interface Base {title:string;cause:string;stage:string}
function Basics({v,onChange}:{v:Base;onChange:(v:Base)=>void}){
  return <div className="form-grid">
    <Field label="案件名称" required wide><input required maxLength={100} value={v.title} onChange={e=>onChange({...v,title:e.target.value})} placeholder="如 张某与李某民间借贷纠纷"/></Field>
    <Field label="案由"><Select label="案由" value={v.cause} onChange={e=>onChange({...v,cause:e.target.value})} options={causes}/></Field>
    <Field label="程序阶段"><Select label="程序阶段" value={v.stage} onChange={e=>onChange({...v,stage:e.target.value})} options={stages}/></Field>
  </div>
}
function attachSamples(s:Store,record:Practice) {
  const sample=makeStore()
  const map:Record<string,string>={}
  for(const f of sample.files.slice(0,4)){
    const id=uid('evidence')
    map[f.id]=id
    s.files.unshift({...f,id,caseId:record.id,status:'PENDING_REVIEW',received:stamp()})
  }
  s.risks.unshift({...sample.risks[0],id:uid('risk'),caseId:record.id,source:map.e3})
  addEvent(s,record,'evidence','附上 4 份样例材料，等待逐件审核')
}
export function CaseForm() {
  const {data,update,navigate,toast,compact,reload}=useDesk()
  const [mode,set]=useState('manual')
  const [base,change]=useState<Base>({title:'',cause:causes[0],stage:stages[0]})
  const [v,fill]=useState<PartyForm>(blank)
  const [expanded,show]=useState(false)
  const [attach,toggle]=useState(true)
  const [err,error]=useState('')
  const [confirm,check]=useState(false)
  const [saving,setSaving]=useState(false)
  const duplicate=data.cases.some(c=>c.title===base.title.trim())
  const assisted=mode==='assisted'
  const compatible=assisted&&base.cause==='民间借贷纠纷'&&v.client==='张明远'&&v.opponent==='李文博'
  const choose=(m:string)=>{
    if(m===mode)return
    set(m);error('');check(false)
    if(m==='assisted'){
      const sample=makeStore().cases[0]
      change({title:sample.title+'（演练）',cause:sample.cause,stage:sample.stage})
      fill({...fields(sample),position:false,authorization:'待核实'})
      show(true)
    }else{
      change({title:'',cause:causes[0],stage:stages[0]});fill(blank);show(false)
    }
  }
  const save=()=>{
    if(!base.title.trim())return error('请填写案件名称。')
    if(duplicate&&!confirm)return error('已有同名案件，请确认是否独立建案。')
    if(v.position&&!positionComplete(v))return error('请完整核对我方代理信息。')
    const id=uid('case')
    const serial='AX-'+stamp().slice(0,4)+'-'+String(1+Math.max(0,...data.cases.map(c=>Number(c.serial.split('-').at(-1))||0))).padStart(3,'0')
    const load=compatible&&attach
    if(caseAxisApi.isLive()){
      if(saving)return
      setSaving(true)
      void (async()=>{
        try{
          const created=await caseAxisApi.request<{ case_id:string }>('/v1/cases',{method:'POST',body:{title:base.title.trim(),cause:base.cause,procedure_stage:base.stage,member_ids:data.currentUser?.id?[data.currentUser.id]:[]}})
          let clientPartyId:string|undefined
          let opponentPartyId:string|undefined
          if(v.client.trim()){
            const response=await caseAxisApi.request<{ party:{ id:string; party_id?:string } }>(`/v1/cases/${encodeURIComponent(created.case_id)}/parties`,{method:'POST',body:{display_name:v.client.trim(),party_type:'PERSON'}})
            clientPartyId=response.party.party_id ?? response.party.id
          }
          if(v.opponent.trim()){
            const response=await caseAxisApi.request<{ party:{ id:string; party_id?:string } }>(`/v1/cases/${encodeURIComponent(created.case_id)}/parties`,{method:'POST',body:{display_name:v.opponent.trim(),party_type:'PERSON'}})
            opponentPartyId=response.party.party_id ?? response.party.id
          }
          if(v.position && clientPartyId && opponentPartyId){
            await caseAxisApi.request(`/v1/cases/${encodeURIComponent(created.case_id)}/position-confirmations`,{method:'POST',body:{client_party_id:clientPartyId,opponent_party_id:opponentPartyId,role:v.role,authorization_scope:v.authorization,goal:v.goal.trim(),goal_type:v.goalType,issue_titles:v.topics.split('\n').map(item=>item.trim()).filter(Boolean)}})
          }
          await reload()
          navigate(toCase(created.case_id))
          toast(load?'案件已创建。示例材料需通过上传流程进入服务端':'案件已创建')
        }catch(error){toast(error instanceof Error?error.message:'案件创建失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    const record:Practice={...base,...normalized(v),id,title:base.title.trim(),serial,snapshot:1,owner:me,members:[me,'林知夏','许嘉宁'],
      position:!compact&&v.position,state:!compact&&v.position?'ACTIVE':'INTAKE',updated:stamp(),summary:'',memo:'',loanSample:load,approvals:[]}
    update(s=>{
      const copy=structuredClone(record)
      s.cases.unshift(copy)
      addEvent(s,copy,'overview','创建案件 · '+serial)
      if(load)attachSamples(s,copy)
    })
    navigate(toCase(id));toast('案件已创建 · '+serial)
  }
  return <Dialog title="新建案件" subtitle="仅用于演练，请勿填入真实案卷信息。" onSubmit={save} footer={<FormButtons submit="创建并进入案件" loading={saving}/> }>
    <div className="flow">
      <Segmented label="建案方式" value={mode} onChange={choose} options={{manual:<><PencilLine size={15}/>手动创建</>,assisted:<><Sparkles size={15}/>AI 辅助示例</>}}/>
      {assisted&&<Notice>虚构起诉材料摘录　{sampleClaim} 下方字段为预置候选，可逐项修改。未调用识别或模型服务。</Notice>}
      <Basics v={base} onChange={b=>{change(b);check(false);error('')}}/>
      {duplicate&&<label className="check-line gold-text"><input type="checkbox" checked={confirm} onChange={e=>check(e.target.checked)}/>已有同名案件，确认另建独立案件</label>}
      <button type="button" className="fold" onClick={()=>show(!expanded)} aria-expanded={expanded}><span>当事人、代理与目标 <small>选填</small></span><ChevronRight size={16}/></button>
      {expanded&&<PartyFields v={v} onChange={fill}/>}
      {compatible&&<label className="check-line"><input type="checkbox" checked={attach} onChange={e=>toggle(e.target.checked)}/>附上 4 份虚构材料，由律师逐件复核</label>}
      <p className="sub">主办律师为{me}。案件默认按民事案件建立，仅填案名也可继续。</p>
      <ErrorLine>{err}</ErrorLine>
    </div>
  </Dialog>
}
export function Position({c}:{c:Practice}){
  const {edit,back,toast,compact,reload}=useDesk()
  const [v,fill]=useState(fields(c))
  const [saving,setSaving]=useState(false)
  const changed=JSON.stringify(v)!==JSON.stringify(fields(c))
  const save=()=>{
    if(!changed||compact&&c.position||v.position&&!positionComplete(v))return
    if(caseAxisApi.isLive()){
      if(saving)return
      setSaving(true)
      void (async()=>{
        try{
          const partyResponse=await caseAxisApi.request<{ items: Array<{ party_id:string; display_name:string }> }>(`/v1/cases/${encodeURIComponent(c.id)}/parties`)
          const client=partyResponse.items.find(item=>item.display_name===v.client.trim())
          const opponent=partyResponse.items.find(item=>item.display_name===v.opponent.trim())
          if(!client||!opponent){toast('请先在案件中登记我方和对方当事人');return}
          await caseAxisApi.request(`/v1/cases/${encodeURIComponent(c.id)}/position-confirmations`,{method:'POST',body:{client_party_id:client.party_id,opponent_party_id:opponent.party_id,role:v.role,authorization_scope:v.authorization,goal:v.goal,goal_type:v.goalType,issue_titles:v.topics.split('\n').map(item=>item.trim()).filter(Boolean)}})
          await reload();back();toast('已保存代理信息并创建新快照')
        }catch(error){toast(error instanceof Error?error.message:'代理信息保存失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    if(edit(c,(s,r)=>{
      const last=r.position?r.client+' · '+r.role+' · '+r.goal:'未确认'
      Object.assign(r,normalized(v))
      if(v.position&&r.state==='INTAKE')r.state='ACTIVE'
      addEvent(s,r,'parties',v.position?'确认代理立场及客户目标':'更新代理记录，待确认','原立场　'+last,true)
    })){back();toast('已保存代理信息')}
  }
  return <Dialog title="代理立场与目标" subtitle={c.title} onSubmit={save} footer={<FormButtons disabled={!changed||compact&&c.position} loading={saving} submit={v.position?'保存并确认':'保存为待确认'}/>}>
    <div className="flow"><PartyFields v={v} onChange={fill}/><Notice>修改内容后需重新确认立场。保存会新增案件快照，原有分析和批准记录保留。</Notice></div>
  </Dialog>
}
export function EditDetails({c,memoOnly}:{c:Practice;memoOnly:boolean}){
  const {edit,back,toast,reload}=useDesk()
  const [base,change]=useState<Base>({title:c.title,cause:c.cause,stage:c.stage})
  const [memo,write]=useState(c.memo)
  const [saving,setSaving]=useState(false)
  const save=()=>{
    if(!base.title.trim())return
    if(caseAxisApi.isLive()){
      if(saving)return
      setSaving(true)
      void (async()=>{
        try{
          const body=memoOnly?{memo}:{title:base.title.trim(),cause:base.cause,procedure_stage:base.stage}
          await caseAxisApi.request(`/v1/cases/${encodeURIComponent(c.id)}`,{method:'PATCH',ifMatch:c.version ?? c.snapshot,body})
          await reload();back();toast('已保存')
        }catch(error){toast(error instanceof Error?error.message:'案件信息保存失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    if(edit(c,(s,r)=>{
      const impact=r.cause!==base.cause||r.stage!==base.stage
      Object.assign(r,base,{title:base.title.trim(),memo})
      addEvent(s,r,'overview',memoOnly?'更新律师记录':'更新案件信息',undefined,impact)
    })){back();toast('已保存')}
  }
  return <Dialog title={memoOnly?'编辑律师记录':'编辑案件信息'} onSubmit={save} footer={<FormButtons disabled={!base.title.trim()} loading={saving}/>}>
    {memoOnly?<Field label="律师记录" hint="独立保存，不会覆盖 AI 候选摘要。"><textarea maxLength={2000} value={memo} rows={8} onChange={e=>write(e.target.value)}/></Field>:<Basics v={base} onChange={change}/>}
  </Dialog>
}
export function Lifecycle({c}:{c:Practice}){
  const {data,edit,open,back,toast,compact,reload}=useDesk()
  const blocks=closeBlocks(data,c)
  const [target,choose]=useState<Phase>()
  const [note,write]=useState('')
  const [saving,setSaving]=useState(false)
  const options:Record<Phase,[Phase,string][]>={INTAKE:[['ACTIVE','开始办理']],ACTIVE:[['ON_HOLD','暂停办理'],['CLOSED','登记结案']],ON_HOLD:[['ACTIVE','恢复办理']],CLOSED:[['ARCHIVED','确认归档']],ARCHIVED:[]}
  const change=()=>{
    if(!target||!note.trim()||compact||target==='CLOSED'&&blocks.length)return
    if(caseAxisApi.isLive()){
      if(saving)return
      setSaving(true)
      void (async()=>{
        try{
          await caseAxisApi.request(`/v1/cases/${encodeURIComponent(c.id)}/lifecycle`,{method:'POST',ifMatch:c.version ?? c.snapshot,body:{state:target,reason:note.trim()}})
          await reload();back();toast('案件状态已更新')
        }catch(error){toast(error instanceof Error?error.message:'案件状态更新失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    if(edit(c,(s,r)=>{
      r.state=target
      if(target==='CLOSED')r.outcomes=note
      addEvent(s,r,'history','案件状态变更 · '+lifecycle[target],note)
    },true)){back();toast('案件状态已更新')}
  }
  return <Dialog title="案件管理" subtitle={c.serial+' · '+lifecycle[c.state]} footer={<>
    <button className="btn" type="button" onClick={back}>返回</button>
    {target&&<button type="button" className={'btn primary'+(saving?' loading':'')} disabled={!note.trim()||compact||saving} aria-busy={saving} onClick={change}>{saving?'处理中…':'确认变更'}</button>}
  </>}>
    <div className="flow">
      <div className="actions">{!readonly(c)&&<button className="btn" type="button" onClick={()=>open({type:'editCase',caseId:c.id})}>编辑案件信息</button>}
        <button type="button" className="btn" onClick={()=>open({type:'document',caseId:c.id})}>查看文书草稿</button></div>
      {c.state==='ACTIVE'&&<Notice tone={blocks.length?'gold':'blue'}>{blocks.length?'结案前请处理以下事项。'+blocks.join('、')+'。':'当前没有待处理的任务、审核、日程或风险。请核对结案凭据。'}</Notice>}
      {c.state==='ARCHIVED'?<Notice>已归档案卷只读。如需重开，须另行提交事由并经授权审批。当前演示未接入审批服务。</Notice>:<>
        <h3>状态变更</h3><div className="actions">{options[c.state].map(([key,label])=><button className={'btn '+(target===key?'soft':'')} type="button" key={key} disabled={compact||key==='CLOSED'&&!!blocks.length} onClick={()=>choose(key)}>{label}</button>)}</div>
        {compact&&<p className="sub">请在桌面工作台变更案件状态。</p>}
        {target&&<Field label={target==='CLOSED'?'结案结果及凭据说明':'变更理由'} required><textarea rows={3} value={note} onChange={e=>write(e.target.value)} maxLength={500}/></Field>}
      </>}
    </div>
  </Dialog>
}
export function ReviewDecision({c,legal}:{c:Practice;legal:boolean}){
  const {edit,back,compact,toast,reload}=useDesk()
  const [source,setSource]=useState('')
  const [date,setDate]=useState('')
  const [note,write]=useState('')
  const [confirmed,check]=useState(false)
  const [saving,setSaving]=useState(false)
  const disabled=compact||!confirmed||!note.trim()||legal&&(!source.trim()||!date)||c.analysisAt!==c.snapshot
  const save=()=>{
    if(disabled)return
    if(caseAxisApi.isLive() && legal){
      if(saving)return
      setSaving(true)
      void (async()=>{
        try {
          await caseAxisApi.createLegalReview(c.id,{rule_package_id:source.trim(),source_policy:source.trim(),reasoning:note.trim(),note:`适用时点 ${date}`,snapshot_id:`snap_${c.id}_${c.snapshot}`})
          await reload(); back(); toast('已登记服务端法律复核')
        } catch(e){toast(e instanceof Error?e.message:'法律复核提交失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    if(edit(c,(s,r)=>{
      if(legal){r.lawRecord={source,date,note};r.lawReview=r.snapshot}
      else {r.neutralReview=r.snapshot;r.neutralNote=note}
      addEvent(s,r,legal?'legal':'opposition',(legal?'记录法律审查':'记录中立审查')+' · S'+r.snapshot,note)
    })){back();toast('已记录本地复核意见')}
  }
  return <Dialog title={legal?'登记法律复核':'记录中立审查'} subtitle={c.serial+' · S'+c.snapshot} onSubmit={save} footer={<FormButtons submit="确认记录" disabled={disabled} loading={saving}/>}>
    <div className="flow">
      <Notice tone="gold">{compact?'窄屏仅可查看，请在授权桌面工作台确认。':'仅演示律师记录流程。系统未连接法律知识库或签章服务，不核验法律效力。'}</Notice>
      {legal&&<><Field label="已核对的依据、法域及版本" required><input required value={source} maxLength={240} onChange={e=>setSource(e.target.value)} placeholder="记录来源、版本、条目及适用范围"/></Field><Field label="适用时点" required><input required type="date" value={date} onChange={e=>setDate(e.target.value)}/></Field></>}
      <Field label="复核意见" required><textarea rows={4} required value={note} maxLength={800} onChange={e=>write(e.target.value)} placeholder="记录支持、反向材料、限制和待核问题"/></Field>
      <label className="check-line"><input type="checkbox" checked={confirmed} onChange={e=>check(e.target.checked)}/>我已人工核对当前版本的依据与适用范围</label>
    </div>
  </Dialog>
}
export function ApprovePlan({c,plan,version}:{c:Practice;plan:string;version:number}){
  const {data,edit,back,compact,toast,reload}=useDesk()
  const [note,write]=useState('')
  const [checked,check]=useState(false)
  const [saving,setSaving]=useState(false)
  const blocks=strategyBlocks(data,c)
  const disabled=compact||!!blocks.length||version!==c.snapshot||!note.trim()||!checked
  const save=()=>{
    if(disabled)return
    if(caseAxisApi.isLive()){
      if(saving)return
      setSaving(true)
      void (async()=>{
        try {
          const requested=await caseAxisApi.requestStrategyApproval(c.id,{plan_key:plan,note:note.trim(),snapshot_id:`snap_${c.id}_${version}`})
          await caseAxisApi.approveStrategy(c.id,requested.approval_id,note.trim())
          await reload(); back(); toast('已完成服务端策略审批')
        } catch(e){toast(e instanceof Error?e.message:'策略审批提交失败','error')}
        finally{setSaving(false)}
      })()
      return
    }
    if(edit(c,(s,r)=>{
      if(strategyBlocks(s,r).length||r.snapshot!==version)return
      r.approvals.unshift({plan,at:stamp(),note,snapshot:version,by:me})
      addEvent(s,r,'strategy','内部批准策略 V'+r.approvals.length+' · '+plan,note)
    })){back();toast('已登记内部批准版本')}
  }
  return <Dialog title="审查策略版本" subtitle={c.serial+' · S'+version} onSubmit={save} footer={<FormButtons submit="批准本版" disabled={disabled} loading={saving}/>}>
    <div className="flow">
      <Dict rows={[['候选策略',plan],['委托目标',c.goal],['法律复核',c.lawRecord?.note],['中立意见',c.neutralNote],['上版策略',c.approvals[0]?.plan||'无']]}/>
      {(!!blocks.length||version!==c.snapshot)&&<Notice tone="red">快照已变化或复核条件未满足，请返回核实。</Notice>}
      <Field label="批准理由与执行条件" required><textarea value={note} maxLength={600} onChange={e=>write(e.target.value)} rows={3}/></Field>
      <label className="check-line"><input type="checkbox" checked={checked} onChange={e=>check(e.target.checked)}/>已核对未决风险、客户授权及前置条件，仅记录内部批准</label>
    </div>
  </Dialog>
}

