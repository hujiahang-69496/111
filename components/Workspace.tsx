'use client'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Activity, ArrowLeft, Bell, BookOpenCheck, BriefcaseBusiness, Building2, ChevronDown, ChevronRight,
  ChevronsUpDown, CircleCheck, CircleHelp, ClipboardList, Clock3, FileStack, Folder, FolderOpen,
  Gavel, History, Inbox, LayoutDashboard, ListChecks, Menu, MessagesSquare, PanelLeft, PanelLeftClose,
  PanelLeftOpen, RotateCcw, Scale, Search, Settings, ShieldCheck, Sparkles, Users, UsersRound, X, CircleAlert, CircleX, type LucideIcon
} from 'lucide-react'
import { caseOf, dayOf, me, myWork, parseHash, readonly, reviews, riskList, sections, stamp, tabs, toCase, type Modal, type Route, type Section, type Store, type Tab } from '../lib/model'
import { makeStore } from '../lib/sample'
import { ApiError, CaseAxisApi } from '../lib/api'
import { fetchLiveStore } from '../lib/live-store'
import { Avatar, Context, IconButton, useDesk, useSmall, type Desk, type ToastTone } from './ui'
import { Dashboard } from './Dashboard'
import { Directory, InboxPage, TasksPage, SettingsPage, TeamPage } from './Lists'
import { CaseRoom } from './CaseRoom'
import { Overlay } from './Overlay'

const primary:Record<Section,LucideIcon>={ home:LayoutDashboard,cases:BriefcaseBusiness,tasks:ListChecks,inbox:Inbox,team:UsersRound,settings:Settings }
const caseNav:Record<Tab,LucideIcon>={ overview:LayoutDashboard,parties:Users,evidence:FileStack,facts:History,mining:Sparkles,legal:Scale,opposition:MessagesSquare,strategy:Gavel,tasks:ClipboardList,history:Activity }
const key='caseaxis.sandbox.v1'
const seedClock=new Date(2026,11,21,9,0)
const liveMode=typeof process!=='undefined'&&process.env.NEXT_PUBLIC_CASEAXIS_API_MODE==='live'
const liveApi=new CaseAxisApi({mode:'live'})
export function Workspace() {
  const [data,setData]=useState<Store>(()=>makeStore(seedClock))
  const [now,clock]=useState(stamp(seedClock))
  const [ready,setReady]=useState(false)
  const [volatile,setVolatile]=useState(false)
  const [needLogin,setNeedLogin]=useState(false)
  const [authError,setAuthError]=useState('')
  const [bootError,setBootError]=useState('')
  const [loginBusy,setLoginBusy]=useState(false)
  const [streamState,setStreamState]=useState<'connecting'|'connected'|'reconnecting'>('connecting')
  const [email,setEmail]=useState('chen@example.local')
  const [password,setPassword]=useState('demo-password')
  const [route,setRoute]=useState<Route>({page:'home'})
  const [stack,push]=useState<Modal[]>([])
  const [msg,setMsg]=useState<{text:string;tone:ToastTone}>()
  const [mini,collapse]=useState(false)
  const [menu,showMenu]=useState(false)
  const mobile=useSmall('(max-width: 900px)')
  const compact=useSmall('(max-width: 700px)')
  const close=useCallback(()=>{push([]);showMenu(false)},[])
  const open=useCallback((m:Modal)=>{showMenu(false);push(a=>[...a,m])},[])
  const toast=useCallback((text:string,tone:ToastTone='success')=>setMsg({text,tone}),[])
  const change=useCallback<Desk['update']>(fn=>{
    if(liveMode){toast('live 模式以服务端为事实源，该写操作尚未接入','warn');return}
    setData(previous=>{
      const next=structuredClone(previous)
      fn(next)
      return next
    })
  },[])
  const current=route.caseId?caseOf(data,route.caseId):undefined
  const reset=()=>{
    if(liveMode){fetchLiveStore(liveApi).then(setData).then(()=>toast('已从后端重新加载')).catch(()=>toast('刷新失败，请检查后端服务','error'));return}
    setData(makeStore());navigate('home');toast('已还原虚构样案和默认设置')
  }
  const reload=useCallback(async()=>{
    if(!liveMode)return
    setData(await fetchLiveStore(liveApi))
  },[])
  const sseCursor = useRef('')
  useEffect(()=>{
    if(!liveMode||!ready||needLogin)return
    const controller = new AbortController()
    let stopped = false
    const connect = async()=>{
      while(!stopped){
        try{
          setStreamState('connecting')
          await liveApi.streamWorkbench({
            cursor:sseCursor.current,
            signal:controller.signal,
            onCursor:cursor=>{sseCursor.current=cursor},
            onActivity:()=>{void reload().catch(()=>{})},
            onStatus:status=>{if(status==='connected')setStreamState('connected')},
          })
          if(!stopped)setStreamState('reconnecting')
        }catch(error){
          if(controller.signal.aborted) return
          setStreamState('reconnecting')
          await new Promise(resolve=>setTimeout(resolve,1000))
        }
      }
    }
    void connect()
    return ()=>{stopped=true;controller.abort()}
  },[ready,needLogin,reload])
  const edit:Desk['edit']=(c,fn,allowClosed=false)=>{
    if(liveMode){toast('该编辑操作尚未接入后端 API','warn');return false}
    const currentCase=caseOf(data,c.id)
    if(!currentCase||(!allowClosed&&readonly(currentCase))){toast('当前案件只读','warn');return false}
    if(c.snapshot!==currentCase.snapshot){toast('版本已更新，请刷新后再操作','warn');return false}
    change(s=>{
      const fresh=caseOf(s,c.id)
      if(fresh&&fresh.snapshot===c.snapshot&&(allowClosed||!readonly(fresh)))fn(s,fresh)
    })
    return true
  }
  const navigate=useCallback((path:string)=>{
    close()
    const hash='#/'+path
    if(window.location.hash===hash){setRoute(parseHash(hash));window.scrollTo(0,0)}
    else window.location.hash=hash
  },[close])
  useEffect(()=>{
    const now=new Date()
    clock(stamp(now))
    if(liveMode){
      let active=true
      const loadLive=async()=>{
        setBootError('')
        try{
          await liveApi.request('/v1/auth/me')
          const remote=await fetchLiveStore(liveApi)
          if(active){setData(remote);setNeedLogin(false);setReady(true)}
        }catch(error){
          if(!active)return
          if(error instanceof ApiError && error.status===401){setNeedLogin(true);setReady(true)}
          else {setBootError(error instanceof Error?error.message:'无法连接后端服务');setReady(true)}
        }
      }
      void loadLive()
    }else{
      let initial=makeStore(now)
      try{
        const saved=sessionStorage.getItem(key)
        if(saved){
          const parsed=JSON.parse(saved)
          if(parsed.schema===initial.schema&&Array.isArray(parsed.cases)&&Array.isArray(parsed.events))initial=parsed
        }
      }catch{setVolatile(true)}
      setData(initial)
      setReady(true)
    }
    const sync=()=>{
      const r=parseHash(location.hash)
      setRoute(r)
      close()
      window.scrollTo({top:0,behavior:'instant'})
      if(!liveMode&&r.caseId)change(s=>{
        if(caseOf(s,r.caseId!))s.recent=[r.caseId!,...s.recent.filter(v=>v!==r.caseId)].slice(0,4)
      })
    }
    sync()
    const keyboard=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
        e.preventDefault()
        if(!document.querySelector('dialog[open]'))open({type:'search'})
      }
      if(e.key==='Escape')showMenu(false)
    }
    const tick=()=>clock(stamp())
    const timer=setInterval(tick,30000)
    window.addEventListener('hashchange',sync)
    window.addEventListener('keydown',keyboard)
    window.addEventListener('focus',tick)
    return ()=>{clearInterval(timer);window.removeEventListener('hashchange',sync);window.removeEventListener('keydown',keyboard);window.removeEventListener('focus',tick)}
  },[change,close,open])
  useEffect(()=>{
    if(ready&&!volatile&&!liveMode){
      try{sessionStorage.setItem(key,JSON.stringify(data))}catch{setVolatile(true)}
    }
  },[ready,data,volatile])
  useEffect(()=>{if(!msg)return;const timer=setTimeout(()=>setMsg(undefined),2900);return ()=>clearTimeout(timer)},[msg])
  useEffect(()=>{document.body.classList.toggle('locked',!!stack.length||(mobile&&menu));return ()=>document.body.classList.remove('locked')},[stack.length,mobile,menu])
  useEffect(()=>{document.title=(route.tab?tabs[route.tab]:sections[route.page])+' · 案轴 CaseAxis'},[route])
  useEffect(()=>{showMenu(false)},[mobile])
  const ctx:Desk={data,route,current,navigate,open,back:()=>push(s=>s.slice(0,-1)),replace:m=>push(s=>[...s.slice(0,-1),m]),dismiss:close,toast,update:change,edit,now,today:now.slice(0,10),reset,reload,compact,live:liveMode}
  const pages:Record<Section,ReactNode>={home:<Dashboard/>,cases:<Directory/>,tasks:<TasksPage/>,inbox:<InboxPage/>,team:<TeamPage/>,settings:<SettingsPage/>}
  const loginLive=async()=>{
    if(loginBusy)return
    setAuthError('')
    setLoginBusy(true)
    try{
      await liveApi.login(email,password)
      setData(await fetchLiveStore(liveApi))
      setNeedLogin(false)
      setBootError('')
    }catch(error){setAuthError(error instanceof Error?error.message:'登录失败，请检查后端服务')}
    finally{setLoginBusy(false)}
  }
  if(liveMode&&!ready) return <div className="boot-screen" role="status" aria-live="polite"><div className="boot-card"><span className="boot-mark"><Scale size={26}/></span><strong>正在连接案轴服务</strong><p>正在加载身份、案件与工作台数据…</p><span className="loading-dots" aria-hidden="true"><i/><i/><i/></span></div></div>
  if(liveMode&&bootError&&!needLogin) return <div className="boot-screen"><div className="boot-card error"><span className="boot-mark"><ShieldCheck size={26}/></span><strong>暂时无法连接服务</strong><p>{bootError}</p><div className="actions"><button className="btn" type="button" onClick={()=>window.location.reload()}>重新连接</button><button className="btn primary" type="button" onClick={()=>setNeedLogin(true)}>使用其他账号登录</button></div></div></div>
  if(liveMode&&needLogin) return <div className="boot-screen">
    <form className="login-card" onSubmit={e=>{e.preventDefault();void loginLive()}}>
      <span className="boot-mark"><Scale size={26}/></span><h2>案轴 CaseAxis · live API 登录</h2>
      <p>当前为后端事实源模式，数据来自 /v1 接口。</p>
      <label className="login-field">邮箱<input value={email} onChange={e=>setEmail(e.target.value)} type="email" autoComplete="username" required/></label>
      <label className="login-field">密码<input value={password} onChange={e=>setPassword(e.target.value)} type="password" autoComplete="current-password" required/></label>
      {authError&&<p role="alert" className="form-error">{authError}</p>}
      <button type="submit" className={'btn primary'+(loginBusy?' loading':'')} disabled={loginBusy} aria-busy={loginBusy}>{loginBusy?'登录中…':'登录并加载后端数据'}</button>
    </form>
  </div>
  return <Context.Provider value={ctx}>
    <div className={'app'+(mini?' mini':'')+(menu?' menu-open':'')} data-ready={ready}>
      {liveMode&&<div role="status" className={'live-banner '+(streamState==='connected'?'connected':streamState==='connecting'?'connecting':'reconnecting')}><span className="live-dot" aria-hidden="true"/>{streamState==='connected'?'live API 已连接':streamState==='connecting'?'正在连接 live API':'连接中断，正在补发工作台事件'} · 数据由服务端提供；案件、材料审核、挖掘任务和工作台事件已接入。</div>}
      <a className="skip" href="#main" onClick={e=>{e.preventDefault();document.getElementById('main')?.focus()}}>跳到主要内容</a>
      {menu&&mobile&&<button className="scrim" aria-label="收起导航" onClick={()=>showMenu(false)}/>}
      <Sidebar close={()=>showMenu(false)} hidden={mobile&&!menu}/>
      <div className="main-wrap" inert={mobile&&menu}>
        <Topbar mini={mini} mobile={mobile} toggle={()=>mobile?showMenu(!menu):collapse(!mini)}/>
        <main id="main" tabIndex={-1}>
          {volatile&&<div role="status" className="session-note">当前浏览器不允许会话存储，本页刷新后会重置。</div>}
          {route.caseId?<CaseRoom/>:pages[route.page]}
        </main>
      </div>
      {stack.map((m,i)=><Overlay key={i+':'+m.type+('id' in m?m.id:'')} modal={m}/>)}
      {msg&&<div className={'toast '+msg.tone} role={msg.tone==='error'?'alert':'status'} aria-live={msg.tone==='error'?'assertive':'polite'} onClick={()=>setMsg(undefined)}>{msg.tone==='success'?<CircleCheck size={18}/>:msg.tone==='warn'?<CircleAlert size={18}/>:<CircleX size={18}/>}<span>{msg.text}</span></div>}
    </div>
  </Context.Provider>
}

function Sidebar({close,hidden}:{close:()=>void;hidden:boolean}){
  const {data,route,navigate,current,open}=useDesk()
  const closeButton=useRef<HTMLButtonElement>(null)
  useEffect(()=>{
    if(!hidden&&window.matchMedia('(max-width: 900px)').matches)closeButton.current?.focus()
  },[hidden])
  const links=(items:Section[])=><>{items.map(k=>{
    const Icon=primary[k],count=k==='tasks'?myWork(data).length:k==='inbox'?data.files.filter(f=>f.status==='PENDING_REVIEW').length:0
    return <button type="button" key={k} title={sections[k]} className="nav-btn" aria-current={route.page===k?'page':undefined} onClick={()=>navigate(k)}><Icon size={19}/><span>{sections[k]}</span>{count>0&&<small>{count}</small>}</button>
  })}</>
  return <aside className="rail" aria-label="侧栏" inert={hidden}>
    <div className="brand-row"><button className="brand" onClick={()=>navigate('home')} aria-label="案轴 CaseAxis 首页">
      <span className="mark"><Scale size={34} strokeWidth={1.6}/></span><strong>案轴</strong><span className="wordmark">CaseAxis</span></button>
      <button className="icon-btn mobile-close" ref={closeButton} onClick={close} aria-label="关闭导航"><X size={20}/></button></div>
    <nav className="rail-scroll" aria-label={current?'案件导航':'全局导航'}>{current?<>
      <button className="nav-btn back" onClick={()=>navigate('cases')} title="返回案件管理"><ArrowLeft size={18}/><span>返回案件管理</span></button>
      <div className="rail-sep"/><div className="nav-label">案件工作空间</div>
      {(Object.keys(tabs) as Tab[]).map(k=>{
        const Icon=caseNav[k]
        return <button key={k} title={tabs[k]} className="nav-btn" aria-current={route.tab===k?'page':undefined} onClick={()=>navigate(toCase(current.id,k))}><Icon size={18}/><span>{tabs[k]}</span></button>
      })}
      <div className="rail-sep"/><button className="nav-btn" title="全局工作台" onClick={()=>navigate('home')}><PanelLeftOpen size={18}/><span>全局工作台</span></button>
    </>:<>
      <div className="nav-label">工作空间</div>
      {links(['home','cases','tasks','inbox'])}
      <div className="rail-sep"/><div className="nav-label">组织与管理</div>
      {links(['team','settings'])}
      <div className="recents">
        <div className="rail-sep"/>
        <div className="nav-label">最近访问<button title="查看案件" aria-label="查看案件" onClick={()=>navigate('cases')}><History size={14}/></button></div>
        {data.recent.map((id,i)=>{
          const c=caseOf(data,id)
          return c?<button key={id} className="recent-btn" title={c.title} onClick={()=>navigate(toCase(id))}><i className={'dot dot-'+i}/><span>{c.title}</span></button>:null
        })}
      </div>
    </>}</nav>
    <button className="firm" onClick={()=>open({type:'help'})} title="查看工作空间说明"><span className="org"><Building2 size={19}/></span><span>{data.currentUser?.team ?? '明川律师事务所'}<small>{liveMode?'服务端工作空间':'本地演示空间'}</small></span><ChevronsUpDown size={14}/></button>
  </aside>
}
function Topbar({mini,mobile,toggle}:{mini:boolean;mobile:boolean;toggle:()=>void}){
  const {navigate,route,current,data,open}=useDesk()
  const [profile,setProfile]=useState(false)
  const pop=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const click=(e:MouseEvent)=>{if(!pop.current?.contains(e.target as Node))setProfile(false)}
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')setProfile(false)}
    window.addEventListener('click',click)
    window.addEventListener('keydown',escape)
    return ()=>{window.removeEventListener('click',click);window.removeEventListener('keydown',escape)}
  },[])
  const unread=[...riskList(data),...reviews(data)].filter(item=>!data.notificationsRead.includes(item.id)).length
  const displayName = data.currentUser?.name ?? me
  const displayRole = data.currentUser?.role === 'ORG_ADMIN' ? '律所管理员' : data.currentUser?.role === 'ASSISTANT' ? '律师助理' : '主办律师'
  return <header className="topbar">
    <div className="crumbs"><IconButton label={mobile?'打开导航':mini?'展开侧栏':'收起侧栏'} icon={mobile?Menu:mini?PanelLeftOpen:PanelLeft} onClick={toggle} size={20}/>
      <i className="divider"/>{current&&route.tab?<><button className="crumb-start" onClick={()=>navigate('cases')}>案件管理</button><ChevronRight size={14}/><button className="crumb-case" onClick={()=>navigate(toCase(current.id))}>{current.serial}</button><ChevronRight size={14}/><strong>{tabs[route.tab]}</strong></>:<strong>{sections[route.page]}</strong>}
    </div>
    <button className="search-bar" onClick={()=>open({type:'search'})} aria-label="全局搜索"><Search size={17}/><span>搜索案件、任务、材料…</span><kbd>Ctrl K</kbd></button>
    <div className="top-actions">
      <IconButton className="help-btn" icon={CircleHelp} label="使用帮助" onClick={()=>open({type:'help'})} size={19}/>
      <span className="bell"><IconButton label={unread?'消息通知，'+unread+' 条未读':'消息通知'} icon={Bell} size={20} onClick={()=>open({type:'notifications'})}/>{unread>0&&<i/>}</span>
      <i className="divider"/>
      <div className="user-popover" ref={pop}>
        <button className="user-menu" aria-expanded={profile} aria-label="个人菜单" onClick={()=>setProfile(!profile)}><Avatar name={displayName}/><span>{displayName}<small>{displayRole}</small></span><ChevronDown size={15}/></button>
        {profile&&<div className="popup" onClick={()=>setProfile(false)}>
          <button onClick={()=>open({type:'member',id:displayName})}><UsersRound size={16}/>个人信息</button>
          <button onClick={()=>navigate('settings')}><ShieldCheck size={16}/>权限与安全</button>
          <button onClick={()=>open({type:'help'})}><BookOpenCheck size={16}/>使用说明</button>
          <button onClick={()=>open({type:'reset'})}><RotateCcw size={16}/>{liveMode?'从服务端重新加载':'还原演示数据'}</button>
        </div>}
      </div>
    </div>
  </header>
}

