'use client'
import { useEffect, useState } from 'react'
import { Bot, Copy, Plus, RotateCcw, ShieldCheck, X } from 'lucide-react'
import { caseAxisApi } from '../lib/api'
import { caseOf, caseFiles, readonly, type Practice } from '../lib/model'
import { Badge, Block, CaseSelect, Dict, Empty, ErrorLine, Field, Notice, Select, Switch, useDesk } from './ui'

type Grant = Record<string, unknown>

export function AgentGrants() {
  const { data, toast, update } = useDesk()
  const [caseId, setCaseId] = useState(data.cases[0]?.id ?? '')
  const [items, setItems] = useState<Grant[]>([])
  const [loading, setLoading] = useState(false)
  const [purpose, setPurpose] = useState('核查案件材料与已登记关系')
  const [agentId, setAgentId] = useState('mock-agent')
  const [maxTokens, setMaxTokens] = useState('10000')
  const [maxSeconds, setMaxSeconds] = useState('300')
  const [expires, setExpires] = useState('1800')
  const [sensitivity, setSensitivity] = useState('T2')
  const [allowedTools, setAllowedTools] = useState<string[]>(['local-rule-engine', 'mock-agent'])
  const [sourceIds, setSourceIds] = useState<string[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const current = caseOf(data, caseId)
  const files = current ? caseFiles(data, current) : []

  const load = async () => {
    if (!caseId || !caseAxisApi.isLive()) return
    setLoading(true)
    try {
      const result = await caseAxisApi.listAgentGrants(caseId)
      setItems(result.items)
      setError('')
    } catch (e) { setError(e instanceof Error ? e.message : '授权列表加载失败') }
    finally { setLoading(false) }
  }
  useEffect(() => { setSourceIds([]); void load() }, [caseId])

  const create = async () => {
    if (!caseId || !purpose.trim() || !sourceIds.length) return setError('请选择案件、授权材料并填写用途。')
    if (saving) return
    setSaving(true)
    try {
      await caseAxisApi.createAgentGrant(caseId, {
        agent_id: agentId.trim() || 'mock-agent', purpose: purpose.trim(), source_ids: sourceIds,
        allowed_tools: allowedTools, expires_in_seconds: Number(expires) || 1800,
        sensitivity_max: sensitivity as 'T1'|'T2'|'T3'|'T4', budget_policy: { max_tokens: Number(maxTokens) || undefined, max_seconds: Number(maxSeconds) || undefined },
      })
      await load(); setError(''); toast('已创建 Agent 授权')
    } catch (e) { setError(e instanceof Error ? e.message : '创建授权失败') }
    finally { setSaving(false) }
  }
  const revoke = async (grantId: string) => {
    if (saving) return
    setSaving(true)
    try { await caseAxisApi.revokeAgentGrant(caseId, grantId); await load(); toast('已撤销 Agent 授权') }
    catch (e) { setError(e instanceof Error ? e.message : '撤销授权失败') }
    finally { setSaving(false) }
  }
  const copyGrantId = async (grantId:string) => {
    try { await navigator.clipboard.writeText(grantId); toast('授权编号已复制') }
    catch { toast('无法访问剪贴板，请手动选择授权编号','warn') }
  }
  const remaining = (value:unknown) => {
    const time = Date.parse(String(value ?? '')) - Date.now()
    if (!Number.isFinite(time)) return '有效期未知'
    if (time <= 0) return '已过期'
    const seconds = Math.floor(time / 1000)
    return seconds < 60 ? `${seconds} 秒后过期` : `${Math.floor(seconds / 60)} 分钟后过期`
  }

  if (!caseAxisApi.isLive()) return <div className="case-grid">
    <Block title="智能体可执行的操作"><div className="flow panel-body"><Notice>当前为 demo 模式，开关只影响本地演示行为，不会调用模型或读取本机文件。</Notice>
      <div className="between switch-row"><div><h3>启用案件挖掘演示</h3><p className="sub">允许对已审核材料进行本地检索和线索整理。</p></div><Switch label="启用案件挖掘演示" value={data.agent} onChange={value=>update(s=>{s.agent=value})}/></div>
      <div className="between switch-row"><div><h3>允许生成补证任务草稿</h3><p className="sub">草稿必须由律师复核后派发。</p></div><Switch label="允许生成补证任务草稿" value={data.drafts&&data.agent} disabled={!data.agent} onChange={value=>update(s=>{s.drafts=value})}/></div>
      <Dict rows={[['T1 · 读取','限本案已授权、已审核的内容单元'],['T2 · 分析','限本次选定的快照和分析目的'],['T3 · 写入',data.drafts&&data.agent?'仅限任务草稿':'禁止'],['T4 · 高风险','禁止删除原件、外发、改权限或代签']]}/>
    </div></Block>
    <Block title="模型访问边界"><div className="flow panel-body"><Dict rows={[['原始案卷','禁止外发'],['身份 / 财务','仅授权本地处理'],['策略 / 内部意见','默认不进入上下文'],['运行权限','单次任务，使用时重验'],['调用预算','演示不调用模型']]}/></div></Block>
  </div>
  return <div className="stack">
    <Block title="案件范围"><div className="panel-body flow"><CaseSelect value={caseId} onChange={setCaseId} writable/><Notice>授权绑定一个案件、一次挖掘任务和明确的材料集合。Worker 会在执行前重新校验授权。</Notice></div></Block>
    <Block title="创建一次性授权" tools={<Badge tone="blue"><ShieldCheck size={14}/>服务端强制</Badge>}>
      <div className="panel-body flow">
        <div className="form-grid"><Field label="Agent 身份"><input value={agentId} maxLength={100} onChange={e=>setAgentId(e.target.value)}/></Field><Field label="有效期（秒）"><input type="number" min="60" max="1800" value={expires} onChange={e=>setExpires(e.target.value)}/></Field><Field label="Token 预算"><input type="number" min="1" max="100000" value={maxTokens} onChange={e=>setMaxTokens(e.target.value)}/></Field><Field label="运行时长预算（秒）"><input type="number" min="1" max="3600" value={maxSeconds} onChange={e=>setMaxSeconds(e.target.value)}/></Field><Field label="最高敏感级"><Select label="最高敏感级" options={{T1:'T1',T2:'T2',T3:'T3',T4:'T4'}} value={sensitivity} onChange={e=>setSensitivity(e.target.value)}/></Field><Field label="用途" wide><input value={purpose} maxLength={1000} onChange={e=>setPurpose(e.target.value)}/></Field></div>
        <div className="flow compact-flow"><h3>允许使用的工具</h3>{[['local-rule-engine','本地规则检索'],['mock-agent','演示 Agent']].map(([id,label])=><label key={id} className="check-line"><input type="checkbox" checked={allowedTools.includes(id)} onChange={e=>setAllowedTools(e.target.checked?[...allowedTools,id]:allowedTools.filter(tool=>tool!==id))}/>{label}<span className="secondary">{id}</span></label>)}{!allowedTools.length&&<ErrorLine>至少选择一个工具。</ErrorLine>}</div>
        <h3>允许读取的材料</h3>
        {files.map(file=><label key={file.id} className="check-line"><input type="checkbox" checked={sourceIds.includes(file.id)} onChange={e=>setSourceIds(e.target.checked?[...sourceIds,file.id]:sourceIds.filter(id=>id!==file.id))}/>{file.name} · V{file.version}</label>)}
        {!files.length&&<Empty title="当前案件没有可授权材料" desc="请先审核并通过材料安全检查。"/>}
        <div className="actions"><button type="button" className={'btn primary'+(saving?' loading':'')} onClick={()=>void create()} disabled={!current||readonly(current)||saving} aria-busy={saving}><Plus size={15}/>{saving?'处理中…':'创建授权'}</button></div>
        <ErrorLine>{error}</ErrorLine>
      </div>
    </Block>
    <Block title="现有授权" tools={<button type="button" className="icon-btn" title="刷新" onClick={()=>void load()}><RotateCcw size={15}/></button>}>
        <div className="panel-body flow">{loading&&<div className="skeleton-stack" role="status" aria-label="正在加载授权列表"><span className="skeleton"/><span className="skeleton"/><span className="skeleton"/></div>}{items.map(item=><div className="grant-card" key={String(item.grant_id)}><div className="between"><span className="record-main"><Bot size={17}/><strong>{String(item.agent_id)}</strong></span><Badge tone={String(item.status)==='ACTIVE'?'green':'gray'}>{String(item.status)}</Badge></div><p className="sub line-clamp-2">{String(item.purpose)}</p><div className="grant-meta"><span>{String(item.used_tokens ?? 0)} / {String(item.max_tokens ?? '∞')} tokens</span><span>{String(item.max_seconds ?? '∞')} 秒运行预算</span><span>{remaining(item.expires_at)}</span></div><div className="between grant-id"><code>{String(item.grant_id)}</code><span className="actions"><button type="button" className="icon-btn" title="复制授权编号" aria-label="复制授权编号" onClick={()=>void copyGrantId(String(item.grant_id))}><Copy size={15}/></button>{String(item.status)==='ACTIVE'&&<button type="button" className="icon-btn" title="撤销" aria-label="撤销授权" disabled={saving} onClick={()=>void revoke(String(item.grant_id))}><X size={15}/></button>}</span></div></div>)}{!items.length&&!loading&&<Empty title="暂无授权" desc="创建授权后，挖掘弹层可以选择指定 grant。"/>}</div>
    </Block>
  </div>
}
