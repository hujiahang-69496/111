'use client'
import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode, type FormEvent, type ComponentProps } from 'react'
import { Check, ChevronDown, ChevronRight, CircleHelp, FileSearch, Inbox, LoaderCircle, Search, X, type LucideIcon } from 'lucide-react'
import { caseOf, people, readonly, type Route, type Store, type Modal, type Practice, type Tone } from '../lib/model'

export type ToastTone = 'success' | 'warn' | 'error'
export type Desk = {
  data:Store
  today:string
  now:string
  route:Route
  current?:Practice
  navigate:(path:string)=>void
  open:(m:Modal)=>void
  back:()=>void
  dismiss:()=>void
  replace:(m:Modal)=>void
  toast:(text:string,tone?:ToastTone)=>void
  update:(fn:(s:Store)=>void)=>void
  edit:(c:Practice,fn:(s:Store,c:Practice)=>void,allowClosed?:boolean)=>boolean
  reset:()=>void
  reload:()=>Promise<void>
  compact:boolean
  live:boolean
}
export const Context = createContext<Desk|null>(null)
export function useDesk(){
  const ctx=useContext(Context)
  if(!ctx)throw new Error('Missing workspace')
  return ctx
}
export function useSmall(query:string) {
  const [value,set]=useState(false)
  useEffect(()=>{
    const media=window.matchMedia(query)
    const sync=()=>set(media.matches)
    sync()
    media.addEventListener('change',sync)
    return ()=>media.removeEventListener('change',sync)
  },[query])
  return value
}
export function useSessionState<T>(key:string, initial:T):[T,(value:T|((previous:T)=>T))=>void] {
  const [value,setValue]=useState(initial)
  const [hydrated,setHydrated]=useState(false)
  useEffect(()=>{
    try {
      const saved=sessionStorage.getItem(key)
      if(saved!==null)setValue(JSON.parse(saved) as T)
    } catch { /* storage is optional for the UI */ }
    setHydrated(true)
  },[key])
  useEffect(()=>{
    if(!hydrated)return
    try { sessionStorage.setItem(key,JSON.stringify(value)) } catch { /* storage is optional for the UI */ }
  },[key,value,hydrated])
  return [value,setValue]
}
export function Avatar({name,size=34}:{name:string;size?:number}){
  const info=people.find(p=>p.name===name)
  return <span className={'avatar '+(info?.tone||'blue')} style={{width:size,height:size,fontSize:Math.max(11,Math.round(size*.42))}} aria-hidden="true">{name.slice(0,1)}</span>
}
export function Badge({children,tone='gray',dot=false}:{children:ReactNode;tone?:Tone;dot?:boolean}){
  return <span className={'badge '+tone}>{dot&&<i/>}{children}</span>
}
export function IconButton({label,icon:Icon,size=18,className='',...props}:Omit<ComponentProps<'button'>,'children'>&{label:string;icon:LucideIcon;size?:number}){
  return <button type="button" className={'icon-btn '+className} title={label} aria-label={label} {...props}><Icon size={size}/></button>
}
export function More({label='查看全部',onClick}:{label?:string;onClick:()=>void}){
  return <button type="button" className="text-link more" onClick={onClick}>{label}<ChevronRight size={15}/></button>
}
export function Head({title,sub,children}:{title:string;sub?:string;children?:ReactNode}){
  return <div className="page-head"><div><h1>{title}</h1>{sub&&<p>{sub}</p>}</div><div className="actions">{children}</div></div>
}
export function Block({title,children,tools,count,className='',id}:{title?:ReactNode;children:ReactNode;tools?:ReactNode;count?:number;className?:string;id?:string}){
  return <section className={'panel '+className} id={id}>{(title||tools)&&<div className="block-head"><h2>{title}{count!==undefined&&<span className="total">{count}</span>}</h2>{tools}</div>}{children}</section>
}
export function Empty({title='暂无记录',desc,action,icon:Icon=Inbox}:{title?:string;desc?:string;action?:ReactNode;icon?:LucideIcon}){
  return <div className="empty"><Icon size={30}/><strong>{title}</strong>{desc&&<p>{desc}</p>}{action}</div>
}
export function Notice({tone='blue',children}:{tone?:Tone;children:ReactNode}) {
  return <div className={'notice '+tone}><CircleHelp size={16}/><div>{children}</div></div>
}
export function Query({value,onChange,placeholder='搜索',autoFocus=false}:{value:string;onChange:(v:string)=>void;placeholder?:string;autoFocus?:boolean}){
  return <div className="query"><Search size={16}/><input type="search" autoFocus={autoFocus} placeholder={placeholder} aria-label={placeholder} value={value} onChange={e=>onChange(e.target.value)}/></div>
}
export function Field({label,hint,children,wide,required}:{label:string;hint?:ReactNode;children:ReactNode;wide?:boolean;required?:boolean}){
  return <label className={'field'+(wide?' span':'')}><span>{label}{required&&<em> *</em>}</span>{children}{hint&&<small>{hint}</small>}</label>
}
export function Select({label,options,include,...props}:ComponentProps<'select'>&{label:string;options:readonly string[]|Record<string,string>;include?:string}){
  return <span className="select"><select aria-label={label} {...props}>{include!==undefined&&<option value="">{include}</option>}{(Array.isArray(options)?options.map(v=>[v,v]):Object.entries(options)).map(([v,name])=><option key={v} value={v}>{name}</option>)}</select><ChevronDown size={14}/></span>
}
export function CaseSelect({value,onChange,all=false,required=false,writable=false}:{value:string;onChange:(id:string)=>void;all?:boolean;required?:boolean;writable?:boolean}){
  const {data}=useDesk()
  return <Select value={value} label="关联案件" onChange={e=>onChange(e.target.value)} required={required} options={Object.fromEntries(data.cases.filter(c=>!writable||!readonly(c)).map(c=>[c.id,c.title]))} include={all?'全部案件':'请选择案件'}/>
}
export function Segmented<T extends string>({options,value,onChange,label='筛选',className=''}:{options:Record<T,ReactNode>;value:T;onChange:(v:T)=>void;label?:string;className?:string}){
  return <div className={'segmented '+className} role="group" aria-label={label}>{(Object.keys(options) as T[]).map(v=><button type="button" key={v} aria-pressed={value===v} onClick={()=>onChange(v)}>{options[v]}</button>)}</div>
}
export function Dict({rows}:{rows:[string,ReactNode][]}) {
  return <dl className="dict">{rows.map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v||'待补充'}</dd></div>)}</dl>
}
export function Ref({id,caseId,short=false}:{id:string;caseId:string;short?:boolean}){
  const {data,open}=useDesk()
  const source=data.files.find(f=>f.caseId===caseId&&f.id===id)
  if(!source)return <Badge tone="gold">引用待修复</Badge>
  return <button type="button" className="citation" onClick={()=>open({type:'source',id})}><FileSearch size={14}/>{source.name}{!short&&' · '+source.locator}{source.status==='REJECTED'&&'（已退回）'}</button>
}
export function CaseLink({id}:{id:string}){
  const {data,navigate}=useDesk()
  const c=caseOf(data,id)
  return c?<button type="button" className="text-link case-link" onClick={()=>navigate('case/'+id)}>{c.title}<ChevronRight size={14}/></button>:null
}

export function Dialog({title,subtitle,children,footer,wide=false,onSubmit,drawer=false,onClose,className=''}:{
  title:ReactNode; subtitle?:ReactNode; children:ReactNode; footer?:ReactNode; wide?:boolean; drawer?:boolean; className?:string;
  onSubmit?:(e:FormEvent<HTMLFormElement>)=>void; onClose?:()=>void
}){
  const desk=useDesk()
  const close=onClose||desk.back
  const ref=useRef<HTMLDialogElement>(null)
  const id=useId()
  useEffect(()=>{
    const el=ref.current!
    const previous=document.activeElement as HTMLElement|null
    el.showModal()
    el.setAttribute('role','dialog')
    el.setAttribute('aria-modal','true')
    const mainWrap=document.querySelector<HTMLElement>('.main-wrap')
    if(mainWrap&&!mainWrap.hasAttribute('inert')){
      mainWrap.setAttribute('inert','')
      mainWrap.dataset.dialogInert='true'
    }
    const focusable=()=>Array.from(el.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]):not([type=hidden]),textarea:not([disabled]),select:not([disabled]),a[href],[tabindex]:not([tabindex="-1"])')).filter(node=>node.offsetParent!==null)
    const input=el.querySelector<HTMLElement>('[autofocus],input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]),[data-focus]')||focusable()[0]
    input?.focus({preventScroll:true})
    const trap=(event:KeyboardEvent)=>{
      if(event.key!=='Tab')return
      const items=focusable()
      if(!items.length)return
      const first=items[0]
      const last=items[items.length-1]
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
    }
    el.addEventListener('keydown',trap)
    return ()=>{
      el.removeEventListener('keydown',trap)
      if(el.open)el.close()
      if(!document.querySelector('dialog[open]')&&mainWrap?.dataset.dialogInert==='true'){
        mainWrap.removeAttribute('inert')
        delete mainWrap.dataset.dialogInert
      }
      previous?.focus?.({preventScroll:true})
    }
  },[])
  return <dialog role="dialog" aria-modal="true" aria-labelledby={id} className={'dialog '+(wide?'wide ':'')+(drawer?'drawer ':'')+className} ref={ref} onCancel={e=>{e.preventDefault();close()}} onMouseDown={e=>{
    if(e.currentTarget!==e.target)return
    const rect=e.currentTarget.getBoundingClientRect()
    if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)close()
  }}>
    <form onSubmit={e=>{e.preventDefault();onSubmit?.(e)}}>
      <div className="dialog-head"><div><h2 id={id}>{title}</h2>{subtitle&&<div className="sub">{subtitle}</div>}</div><IconButton label="关闭" icon={X} onClick={close}/></div>
      <div className="dialog-body">{children}</div>
      {footer&&<div className="dialog-foot">{footer}</div>}
    </form>
  </dialog>
}
export function FormButtons({submit='保存',disabled=false,loading=false,cancel='取消',children}:{submit?:string;disabled?:boolean;loading?:boolean;cancel?:string;children?:ReactNode}) {
  const {back}=useDesk()
  return <>{children}<button className="btn" type="button" onClick={back} disabled={loading}>{cancel}</button><button className={'btn primary'+(loading?' loading':'')} type="submit" disabled={disabled||loading} aria-busy={loading}>{loading&&<LoaderCircle size={15} className="spin"/>}{loading?'处理中…':submit}</button></>
}
export function Switch({value,onChange,label,disabled=false}:{value:boolean;onChange:(v:boolean)=>void;label:string;disabled?:boolean}) {
  return <button className="switch" type="button" role="switch" aria-checked={value} aria-label={label} disabled={disabled} onClick={()=>onChange(!value)}><i>{value&&<Check size={10}/>}</i></button>
}
export function ErrorLine({children}:{children?:ReactNode}) {return children?<p className="form-error" role="alert">{children}</p>:null}

