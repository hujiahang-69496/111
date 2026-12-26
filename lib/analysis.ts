import { caseFiles, inCase, type Practice, type Store, type Tone } from './model'

export const categories=['有利线索','不利线索','矛盾','关联','缺口','关键线索'] as const
export type Finding = {
  id?: string; category: typeof categories[number]; title:string; reason:string; alternative:string; next:string; refs:string[]; issue:string; reviewStatus?: string
}
export const categoryTones: Record<Finding['category'],Tone>={
  有利线索:'green',不利线索:'red',矛盾:'gold',关联:'blue',缺口:'gold',关键线索:'purple'
}
export function loanSources(s:Store,c:Practice){
  const f=caseFiles(s,c)
  return ['转账回单_0312.pdf','微信对话_0311.png','微信对话_0608.png','微信对话_1020.pdf'].map(name=>f.find(item=>item.file===name&&!item.correction&&!item.local)?.id)
}
export function sampleIntact(s:Store,c:Practice){
  return c.loanSample&&c.position&&c.client==='张明远'&&c.role==='原告'&&loanSources(s,c).every(Boolean)
}
export function findings(s:Store,c:Practice): Finding[] {
  if(c.analysisAt===undefined||!c.position||c.analysisAt!==c.snapshot)return []
  if(c.findings?.length) {
    const categoryMap: Record<string, Finding['category']> = {
      FAVORABLE:'有利线索', UNFAVORABLE:'不利线索', CONFLICT:'矛盾', ASSOCIATION:'关联', GAP:'缺口', KEY:'关键线索',
    }
    const byId = new Map(inCase(s.files, c.id).map(file => [file.id, file]))
    const issue = c.issues[0] || c.goal
    return c.findings.map(item => ({
      id: item.id,
      category: categoryMap[item.category] ?? '关联',
      title: item.title,
      reason: item.reasoningSummary || '后端挖掘结果待律师复核。',
      alternative: '该结果来自后端确定性挖掘，不能替代律师判断。',
      next: '核对相关材料、事实与相反证据',
      refs: item.sourceIds.filter(id => byId.has(id)),
      issue,
      reviewStatus: item.reviewStatus,
    }))
  }
  const selected=caseFiles(s,c).filter(f=>c.analysisScope?.includes(f.id))
  const list:Finding[]=[]
  const [bank,borrow,investment,repaid]=loanSources(s,c)
  const sample=sampleIntact(s,c)
  const issue=c.issues[0]||c.goal
  if(sample&&bank&&borrow&&investment&&repaid) {
    const add=(category:Finding['category'],title:string,reason:string,alternative:string,next:string,refs:string[],related=issue)=>{
      if(refs.every(id=>selected.some(f=>f.id===id)))list.push({category,title,reason,alternative,next,refs,issue:related})
    }
    add('有利线索','转款前出现借款周转请求','“先借我五十万周转一下”与次日转账在时间、金额上相近。','周转措辞未独立说明最终交易安排，后续有投资表述。','核对转款前后的完整会话',[borrow,bank])
    add('不利线索','对方另称款项为项目投资','6 月 8 日的对话中明确出现“项目投资款”，需要核实双方交易背景。','对方单独使用“投资”一词不能代替双方约定。','核查项目协议及是否存在分红记录',[investment])
    add('矛盾','同一笔款项出现两种说法','3 月 11 日提到借款，6 月 8 日提到投资。保留两段原话供对照。','可能是不同交易，也可能是对同一笔款项的理解变化。','向当事人核实两次聊天是否指向同一笔款项',[borrow,investment])
    add('关联','回单金额与微信中的金额相同','回单金额为 500,000.00 元，前一日提及五十万。','同金额和相邻日期只构成核查线索。','核对微信账号、银行账户及交易标识',[bank,borrow],c.issues[1])
    add('缺口','原始对话缺失 7 条消息','现有截图之间缺少 #60–#66，无法核对完整交易背景。','仅说明当前材料覆盖不足，不推断缺失内容。','补交 #60–#66 消息及相邻上下文',[borrow,investment])
    add('关键线索','“已还 10 万”尚缺付款记录','对方提出还款说法，当前已核材料不足以核定实际回款。','可能另有转账账号或还款方式，不能自动冲减本金。','补查 10 万元的日期、支付路径及回单',[repaid],c.issues[2])
  }
  const known=sample?[bank,borrow,investment,repaid]:[]
  for(const f of selected){
    if(known.includes(f.id))continue
    const snippet=f.correction||f.quote
    const hit=snippet.match(/[\d,]+(?:\.\d+)?\s*(?:万|元)|签收|验收|付款|解除|承诺|还款|交接|期限|结算|另附|交付/)
    list.push({category:hit?'关键线索':'关联',title:f.name+(hit?' · '+hit[0]:' · 待人工核查'),reason:'已定位到材料原文，需结合“'+f.purpose+'”复核。',alternative:'本地只做关键词和已登记关联检查，未判断证明方向。',next:'复核'+f.name+'的形成过程与原件',refs:[f.id],issue})
    if(/待核|复印|扫描/.test(f.carrier))list.push({category:'缺口',title:f.name+'的载体待核',reason:'当前登记为'+f.carrier+'，请查原始载体。',alternative:'缺少载体记录不等于材料虚假。',next:'补查'+f.name+'的原始载体',refs:[f.id],issue})
  }
  return c.analysisIssue?list.filter(f=>f.issue===c.analysisIssue):list
}
export function elements(s:Store,c:Practice) {
  if(sampleIntact(s,c)){
    const [bank,borrow,investment,repaid]=loanSources(s,c) as string[]
    return [
      {title:'借款合意',what:'双方是否就借用和返还形成共同意思？',burden:'我方拟举证',support:'存在争议',refs:[borrow,investment]},
      {title:'资金交付',what:'付款人、收款人、日期和交易是否对应？',burden:'我方拟举证',support:'有材料支持',refs:[bank]},
      {title:'款项性质',what:'是否有投资约定、分红或其他交易背景？',burden:'双方主张分列',support:'待补证',refs:[investment,borrow]},
      {title:'返还情况',what:'对方提到的还款能否定位到支付记录？',burden:'对方主张待核',support:'待补证',refs:[repaid]},
    ]
  }
  return inCase(s.facts,c.id).filter(f=>f.review==='LAWYER_ACCEPTED').map(f=>({title:'事实映射',what:f.title,burden:'律师待核',support:'待评价',refs:[...f.sources,...f.contrary]}))
}
export const plans=[
  {name:'主方案',title:'先补证，再确定主张',fit:'关键材料存在缺口，需要先核清交易背景。',benefit:'能将双方表述与客观材料逐项对应。',risk:'依赖原始材料可获得性，准备时间更长。',exit:'证据补齐或程序期限临近时重新评估。',cost:'需要一次客户核实及材料复查。'},
  {name:'备选方案',title:'核对分歧并评估协商',fit:'已获委托人明确同意，愿意就争议开展沟通。',benefit:'可先固定双方没有争议的部分。',risk:'不得推断和解意愿或金额底线。',exit:'未获明确授权或双方分歧扩大时停止。',cost:'需要核实授权并单独留存沟通记录。'},
  {name:'防御方案',title:'围绕反向材料准备回应',fit:'对方提出相反解释，需做好两种路径的准备。',benefit:'提前识别薄弱环节，保留相反证据。',risk:'不应将对方假设作为已发生的事实。',exit:'收到正式答辩或新材料后重新审查。',cost:'需分别核对反向材料与回应依据。'},
]

