'use client'
import { useState } from 'react'
import { ArrowUpRight, BellRing, BriefcaseBusiness, CalendarDays, CalendarPlus, Check, ChevronLeft, ChevronRight, CircleCheckBig, ClipboardCheck, Clock3, FileCheck2, FileClock, Folder, ListChecks, MapPin, Plus, RotateCcw, ShieldAlert, SquarePlus, TriangleAlert, Upload, type LucideIcon } from 'lucide-react'
import { activeTask, byDue, caseOf, dayName, dayOf, fullDate, inCase, me, myWork, offset, pad, reviews, riskList, tabs, toCase, whenText, type Appointment, type Risk, type Task, type Tone } from '../lib/model'
import { Avatar, Badge, Block, Empty, IconButton, More, Select, useDesk, useSessionState } from './ui'
import { Court } from './Court'

export function Dashboard() {
  const {today,now,data,navigate,open,live}=useDesk()
  const [tab,setTab]=useSessionState<'tasks'|'reviews'>('caseaxis.ui.dashboard.tab','tasks')
  const work=myWork(data)
  const waiting=reviews(data)
  const risks=riskList(data)
  const cases=data.cases.filter(c=>!['ARCHIVED','CLOSED'].includes(c.state))
  const urgent=work.filter(t=>t.due.startsWith(today))
  const hour=Number(now.slice(11,13))
  const greeting=hour<5||hour>=18?'晚上好':hour<9?'早上好':hour<12?'上午好':hour<14?'中午好':'下午好'
  const review=()=>open({type:'reviews'})
  return <div className="dashboard stack">
    <section className="welcome">
      <Court/>
      <div className="welcome-copy">
        <h1>{greeting}，{data.currentUser?.name ? data.currentUser.name.replace(/（.*?）$/,'') : live ? '律师' : '陈律师'}</h1>
        <div className="welcome-sub"><CalendarDays size={15}/><span>{fullDate(today)}<span className="weekday">星期{dayName(today)}</span></span><i/><span>今日有 <b>{urgent.length}</b> 项待办，<b>{data.calendar.filter(e=>e.time.startsWith(today)).length}</b> 项日程</span></div>
        <div className="actions">
          <button className="btn primary" onClick={()=>open({type:'newCase'})}><Plus size={17}/>新建案件</button>
          <button className="btn" onClick={()=>open({type:'upload'})}><Upload size={16}/>上传材料</button>
          <button className="btn" onClick={()=>open({type:'newTask'})}><SquarePlus size={16}/>新建任务</button>
        </div>
      </div>
    </section>
    <section className="metrics" aria-label="数据概览">
      <Metric title="在办案件" value={cases.length} icon={BriefcaseBusiness} tone="blue" detail={'本周更新 '+cases.filter(c=>c.updated>=offset(today,-6)).length+' 件'} onClick={()=>navigate('cases/open')}/>
      <Metric title="我的待办" value={work.length} icon={ListChecks} tone="purple" detail={'今日到期 '+urgent.length+' 项'} onClick={()=>navigate('tasks/mine')}/>
      <Metric title="待我审核" value={waiting.length} icon={FileCheck2} tone="gold" detail={'材料审核 '+waiting.filter(t=>t.type==='source').length+' 项'} onClick={review}/>
      <Metric title="风险提醒" value={risks.length} icon={ShieldAlert} tone="red" detail={'高风险 '+risks.filter(r=>r.level==='高').length+' 项'} onClick={()=>open({type:'risks'})}/>
    </section>
    <div className="dashboard-grid">
      <div className="left-stack stack">
        <section className="panel pending">
          <div className="block-head">
            <div className="line-tabs" aria-label="待处理事项" role="group">
              <button aria-pressed={tab==='tasks'} onClick={()=>setTab('tasks')}>我的待办<span>{work.length}</span></button>
              <button aria-pressed={tab==='reviews'} onClick={()=>setTab('reviews')}>待我审核<span>{waiting.length}</span></button>
            </div>
            <More onClick={tab==='tasks'?()=>navigate('tasks/mine'):review}/>
          </div>
          {tab==='tasks'?work.length?<div>{work.slice(0,5).map(t=><TaskRow key={t.id} t={t}/>)}</div>:<Empty title="当前没有待办"/>:<ReviewRows limit={5}/>}
        </section>
        <ActivityFeed limit={5}/>
      </div>
      <div className="right-stack stack">
        <Calendar/>
        <Block title={<>风险提醒<span className="red-count">{risks.length}</span></>} tools={<More onClick={()=>open({type:'risks'})}/>} className="risk-box">
          {risks.length?risks.slice(0,3).map(r=><RiskRow key={r.id} risk={r}/>):<Empty title="当前没有待复核的风险提醒"/>}
        </Block>
      </div>
    </div>
  </div>
}
function Metric({title,value,tone,icon:Icon,onClick,detail}:{title:string;value:number;tone:Tone;icon:LucideIcon;onClick:()=>void;detail:string}) {
  return <button type="button" className="panel metric" onClick={onClick}>
    <span className={'metric-icon '+tone}><Icon size={23} strokeWidth={1.85}/></span>
    <span className="metric-body"><span>{title}</span><span className="metric-n"><strong>{value}</strong><small>{detail}</small></span></span>
    <ArrowUpRight className="metric-arrow" size={16}/>
  </button>
}
export function TaskRow({t}:{t:Task}) {
  const {data,open,today,now}=useDesk()
  const overdue=t.due<now&&activeTask(t)
  return <button className="list-row task-row" onClick={()=>open({type:'task',id:t.id})}>
    <span className={'check-box'+(!activeTask(t)?' checked':'')}>{!activeTask(t)&&<Check size={13}/>}</span>
    <span className="row-text">
      <span className="title-line"><strong>{t.title}</strong>{t.urgent&&<Badge tone="red">紧急</Badge>}</span>
      <span className="secondary"><Folder size={13}/><span>{caseOf(data,t.caseId)?.title}</span></span>
    </span>
    <span className={'due '+(overdue?'past':t.due.startsWith(today)?'today':'')}><Clock3 size={13}/>{overdue&&t.due.slice(0,10)<today?'已逾期 · ':''}{whenText(t.due,today)}</span>
    <ChevronRight size={15} className="row-chevron"/>
  </button>
}
export function ReviewRows({limit}:{limit?:number}) {
  const {data,open}=useDesk()
  const list=reviews(data).slice(0,limit)
  return list.length?<>{list.map(t=><button key={t.id} className="list-row" onClick={()=>open({type:t.type,id:t.id})}>
    <span className="tile gold"><FileClock size={18}/></span>
    <span className="row-text"><strong>{t.title}</strong><span className="secondary">{caseOf(data,t.caseId)?.title}</span></span>
    <Badge tone="gold">{t.kind}</Badge><ChevronRight size={15} className="row-chevron"/>
  </button>)}</>:<Empty title="待审事项已处理完毕"/>
}

export function RiskRow({risk:r}:{risk:Risk}){
  const {data,open}=useDesk()
  return <button className="list-row risk-row" onClick={()=>open({type:'risk',id:r.id})}>
    <span className={r.level==='高'?'red-text':'gold-text'}><TriangleAlert size={17}/></span>
    <span className="row-text"><strong>{r.title}</strong><span className="secondary">{caseOf(data,r.caseId)?.title}</span></span>
    <Badge tone={r.acknowledged?'green':r.level==='高'?'red':'gold'}>{r.acknowledged?'已复核':r.level+'风险'}</Badge>
  </button>
}
export function ActivityFeed({caseId,limit}:{caseId?:string;limit?:number}){
  const {data,navigate,today}=useDesk()
  const [kind,setKind]=useState('')
  const base=caseId?inCase(data.events,caseId):data.events
  const list=base.filter(e=>!kind||e.kind===kind).slice(0,limit)
  const opts=Object.fromEntries([...new Set(base.map(e=>e.kind))].map(k=>[k,tabs[k]]))
  return <Block title={caseId?'活动记录':'案件动态'} className="feed" tools={<Select label="动态类型" include="全部动态" value={kind} onChange={e=>setKind(e.target.value)} options={opts}/>}>
    {list.length?list.map(e=><button className="list-row feed-row" key={e.id} onClick={()=>navigate(toCase(e.caseId,e.kind))}>
      <Avatar name={e.who} size={32}/>
      <span className="row-text"><span className="event-desc"><strong>{e.who}</strong> {e.what}</span><span className="secondary">{caseId?e.detail||tabs[e.kind]:caseOf(data,e.caseId)?.title}</span></span>
      <span className="due">{whenText(e.at,today)}</span>
    </button>):<Empty title="没有相关活动"/>}
  </Block>
}

export const colors:Record<string,Tone>={开庭:'blue',会面:'teal',会议:'gold',期限:'red',其他:'purple'}
export function Calendar(){
  const {today,data,open}=useDesk()
  const [day,setDay]=useSessionState('caseaxis.ui.calendar.day',today)
  const [month,setMonth]=useSessionState('caseaxis.ui.calendar.month',false)
  const start=month?day.slice(0,8)+'01':day
  const monday=offset(start,-((new Date(start+'T12:00').getDay()+6)%7))
  const selected=new Date(day+'T12:00')
  const move=(dir:number)=>{
    if(!month)setDay(offset(day,dir*7))
    else setDay(dayOf(new Date(selected.getFullYear(),selected.getMonth()+dir,1)))
  }
  const days=Array.from({length:month?42:7},(_,i)=>offset(monday,i))
  const agenda=data.calendar.filter(a=>a.time.startsWith(day)).sort((a,b)=>a.time.localeCompare(b.time))
  return <Block title="办案日历" className="agenda" tools={<IconButton icon={Plus} label="新建日程" onClick={()=>open({type:'newEvent',day})} className="add-calendar"/>}>
    <div className="calendar-tools">
      <button className="month" onClick={()=>setMonth(!month)} aria-expanded={month} title={month?'收起月历':'展开月历'}>{day.slice(0,4)}年{Number(day.slice(5,7))}月 <ChevronRight size={15}/></button>
      <div><IconButton label={month?'上个月':'上一周'} icon={ChevronLeft} size={16} onClick={()=>move(-1)}/><button className="today-btn" onClick={()=>{setDay(today);setMonth(false)}}>今天</button><IconButton label={month?'下个月':'下一周'} icon={ChevronRight} size={16} onClick={()=>move(1)}/></div>
    </div>
    <div className="week">
      {['一','二','三','四','五','六','日'].map(n=><span key={n}>{n}</span>)}
      {days.map(d=><button aria-label={fullDate(d)} key={d} aria-pressed={d===day} className={(d===today?'is-today ':'')+(month&&d.slice(5,7)!==day.slice(5,7)?'dim':'')} onClick={()=>setDay(d)}>
        <span>{Number(d.slice(8))}</span>{data.calendar.some(a=>a.time.startsWith(d))&&<i/>}
      </button>)}
    </div>
    <div className="schedule">
      {agenda.length?agenda.map(a=><AppointmentRow key={a.id} a={a}/>):<Empty icon={CalendarDays} title="当日暂无日程" action={<button className="text-link" onClick={()=>open({type:'newEvent',day})}>添加日程</button>}/>}
    </div>
  </Block>
}
function AppointmentRow({a}:{a:Appointment}){
  const {open}=useDesk()
  return <button className="schedule-item" onClick={()=>open({type:'event',id:a.id})}>
    <span className="appt-time">{a.time.slice(11)}<small>{a.end.slice(11)}</small></span>
    <i className={colors[a.type]}/>
    <span className="row-text"><strong>{a.title}</strong><span className="secondary"><MapPin size={12}/><span>{a.where}</span></span></span>
    <Badge tone={colors[a.type]}>{a.type}</Badge>
  </button>
}

