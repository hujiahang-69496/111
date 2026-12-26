import { dayOf, offset, me, pad, stamp, type Store, type Practice, type Evidence, type Fact, type Task, type Risk, type Appointment, type Activity, type Tab } from './model'

const matters = [
  ['张明远诉李文博民间借贷纠纷','民间借贷纠纷','张明远','李文博','一审','核清 50 万元款项的性质及返还情况，保留协商空间。','50 万元是借款还是投资款？','收款账户和实际收款人是否一致？','对方提到的 10 万元是否已经返还？'],
  ['星澜科技与远山实业买卖合同纠纷','买卖合同纠纷','星澜科技','远山实业','一审','核实交货、验收和付款记录，明确剩余应收款。','第二批产品是否完成验收？','补充协议是否改变付款条件？'],
  ['林晓与云帆网络劳动争议','劳动争议','林晓','云帆网络','诉前准备','梳理在职期间的出勤和工资发放记录。','离职前两个月考勤是否齐全？'],
  ['恒安建设与锦城置业工程合同纠纷','建设工程合同纠纷','恒安建设','锦城置业','二审','核实工程变更及结算依据。','变更签证能否与结算表逐项对应？'],
  ['周宁诉嘉禾物业侵权责任纠纷','侵权责任纠纷','周宁','嘉禾物业','一审','核实事故现场及损失明细。','现场记录是否完整？'],
  ['沈清与许林婚姻家庭纠纷','婚姻家庭纠纷','沈清','许林','诉前准备','梳理共同财产线索，保护家庭隐私。','财产取得时间是否明确？'],
  ['景和商业广场租赁合同纠纷','租赁合同纠纷','景和商业','一方餐饮','一审','核对租赁期间及交接清单。','退租时的房屋交接状态如何？'],
  ['博辰咨询服务合同纠纷','服务合同纠纷','博辰咨询','映川文化','执行','跟进履行进度并整理回执。','尚有多少服务费未核对？'],
  ['吴思远与程朗民间借贷纠纷','民间借贷纠纷','吴思远','程朗','诉前准备','查明转账附言及款项用途。','款项往来是否另有用途？'],
  ['云川物流与泽信商贸运输纠纷','其他民事纠纷','云川物流','泽信商贸','一审','补齐签收及物流明细。','到货签收单是否与运单相符？'],
  ['海晟设备质量争议案','买卖合同纠纷','海晟设备','任远机械','诉前准备','核对设备交付后的检验记录。','是否有完整检验报告？'],
  ['梁欣与广林设计劳动争议','劳动争议','梁欣','广林设计','一审','核实争议期间的薪资记录。','各月薪资差异的原因是什么？'],
  ['和颂文化委托合同纠纷','服务合同纠纷','和颂文化','宏雅传播','执行','整理履约凭证。','双方是否完成交接？'],
]
export const sampleClaim = '原告张明远就 2025 年 3 月 12 日向李文博转付的 50 万元提出返还请求。双方未出具借条，款项性质存在分歧。'
export const sampleSummary = '张明远向李文博账户转入 50 万元，现有聊天出现“周转”和“投资款”两种表述。暂未见借条。对方自述已返还 10 万元，未找到对应流水，尚不能据此调整余额。'

export function makeStore(now=new Date()): Store {
  const today=dayOf(now)
  const at=(days:number,time:string)=>offset(today,days)+'T'+time
  const ago=(minutes:number)=>stamp(new Date(now.valueOf()-minutes*60000))
  const cases: Practice[]=matters.map(([title,cause,client,opponent,stage,goal,...issues],i)=>({
    id:'c'+(i+1), title, serial:'AX-'+today.slice(0,4)+'-'+String(128-i*3).padStart(3,'0'), cause,client,opponent,stage,goal,issues,
    owner:me,members:[me,i%2?'周衡':'林知夏','许嘉宁'],role:'原告',position:i!==10,goalType:'结果目标',
    state:i===12?'ARCHIVED':i===10?'INTAKE':'ACTIVE', snapshot:i===0?100:1,
    updated:ago([16,38,72,143,420][i]??i*1320),
    loanSample:i===0, analysisAt:i===0?100:undefined, analysisTime:i===0?ago(16):undefined,
    summary:i===0?sampleSummary:'',summaryAt:i===0?ago(16):undefined,
    authorization:i===10?'待核实':'一般授权', memo:i===0?'先核实双方的交易背景，再与委托人确认补证范围。':'',
    approvals:[],analysisScope:i===0?['e1','e2','e3','e4']:undefined,agentMode:i===0?'全案挖掘':undefined, sampleVersion:i===0?100:undefined,
  }))
  const files:Evidence[]=[
    ['c1','银行转账电子回单','转账回单_0312.pdf','凭证流水','张明远','第 1 页 · 交易明细第 1 行','2025-03-12','转账金额 500,000.00 元，收款人 李文博。','电子回单　付款人 张明远　尾号 6321','附言　往来款　　交易状态　转账成功','核对转账时间、主体和金额','电子原件'],
    ['c1','借款沟通微信记录','微信对话_0311.png','聊天与函件','张明远','截图 01 · 消息 #58','2025-03-11','李文博　先借我五十万周转一下，下半年给你。','张明远　你上次说的款，打算什么时候用？','张明远　把收款账户发给我。','核查有关借款及返还的原话','原机待核'],
    ['c1','款项性质沟通记录','微信对话_0608.png','聊天与函件','张明远','截图 02 · 消息 #68','2025-06-08','李文博　我一直说这五十万是项目投资款。','张明远　这笔钱现在怎么处理？','张明远　我没说要参与项目分红。','核对对方关于投资的表述','原机待核'],
    ['c1','还款沟通记录','微信对话_1020.pdf','聊天与函件','张明远','第 3 页 · 消息 #105','2025-10-20','李文博　已还 10 万，剩 40 万年底处理。','张明远　前面说的五十万，有进展吗？','张明远　哪天还的？麻烦把回单发我。','核对是否有实际回款记录','截图复印件'],
    ['c1','补充银行交易明细','账户明细_补充.pdf','凭证流水','林知夏','第 2 页 · 第 6 行','2025-10-21','账户尾号 6321，查询区间为 2025 年 10 月 1 日至 10 月 21 日。','人民币交易明细 · 个人账户','本页未列示 100,000.00 元入账记录。','核对交易区间及账户范围','电子原件'],
    ['c2','购销合同补充协议','补充协议_签署版.pdf','合同及变更','周衡','第 2 页 · 第 4 条','2025-05-12','第二批设备以双方书面验收单为准。','双方对第二批设备的验收作如下约定。','首批设备按原合同约定交付。','核查交付与验收标准','扫描件'],
    ['c2','第二批货物签收单','签收单_02.jpg','凭证流水','星澜科技','第 1 张 · 签收栏','2025-06-02','已收外箱二十件，内部配件另行查验。','收货单位　远山实业','签收人　仓储部值班员','核查签收范围','原件待核'],
    ['c3','员工出勤汇总表','出勤汇总.xlsx','其他','许嘉宁','考勤表 · B3:D4','2025-11-30','9 月共 21 天，11 月共 20 天。','员工姓名　林晓','统计部门　人事部','核查出勤月份完整性','电子原件'],
    ['c4','工程结算单','结算单_第一期.pdf','合同及变更','周衡','第 5 页 · 备注栏','2025-08-13','签证部分另附变更记录。','第一期完工结算明细','计量单位见原清单。','核实变更部分金额','复印件'],
    ['c5','现场情况说明','现场情况说明.docx','其他','周宁','正文 · 第 2 段','2025-09-18','现场工作人员记录了事故发生时的大致位置。','事件经过记录','照片另附。','核对现场情况','电子原件'],
  ].map(([caseId,name,file,category,source,locator,date,quote,before,after,purpose,carrier],i)=>({
    id:'e'+(i+1),caseId,name,file,category,source,locator,date,quote,before,after,purpose,carrier,
    version:1,status:[4,6,8,9].includes(i)?'PENDING_REVIEW':'APPROVED',received:ago([14000,12000,3100,1500,16,7200,38,6500,143,420][i]),
  }))
  const facts:Fact[]=[
    {id:'f1',caseId:'c1',title:'李文博在微信中提出借款周转',when:'2025-03-11',review:'LAWYER_ACCEPTED',support:'PARTIAL',sources:['e2'],contrary:['e3'],note:'原话涉及借款，需与后续有关项目的对话一并理解。',version:1},
    {id:'f2',caseId:'c1',title:'张明远向李文博账户转入 50 万元',when:'2025-03-12',review:'LAWYER_ACCEPTED',support:'SUPPORTED',sources:['e1'],contrary:[],note:'限于回单记录的转付行为，资金用途另行判断。',version:2},
    {id:'f3',caseId:'c1',title:'李文博将该笔款项表述为项目投资款',when:'2025-06-08',review:'LAWYER_ACCEPTED',support:'CONFLICTED',sources:['e3'],contrary:['e2'],note:'确认存在这条表述，保留与此前聊天不一致的部分。',version:1},
    {id:'f4',caseId:'c1',title:'李文博自述已归还 10 万元',when:'2025-10-20',review:'PENDING_REVIEW',support:'NEEDS_MORE',sources:['e4'],contrary:[],note:'尚未定位到对应入账记录，不调整已核金额。',version:1},
    {id:'f5',caseId:'c2',title:'补充协议另行约定第二批设备的验收方式',when:'2025-05-12',review:'LAWYER_ACCEPTED',support:'SUPPORTED',sources:['e6'],contrary:[],note:'需另查验收单。',version:1},
  ]
  const tasks:Task[]=[
    ['c1','核对 50 万元转账凭证及资金流向',0,'15:00','证据收集','e1','核实收款账户、交易时间及转账附言，查找是否存在后续回款。','列出交易编号、收付款人和关联回单。'],
    ['c2','完成买卖合同纠纷案证据目录',0,'17:00','文书准备','e6','诉前核实合同、补充协议与两批签收记录。','按证明目的分组并标注原文页码。'],
    ['c3','整理劳动仲裁庭审提纲',0,'18:00','文书准备','e8','考勤月份存在缺口，需在庭前明确询问事项。','列明待核月份、问题及来源。'],
    ['c4','复核工程结算单与变更签证',1,'10:00','事实核实','e9','区分已结算和签证待确认项目。','完成逐项核对表。'],
    ['c1','补充缺失的微信聊天记录',1,'16:30','证据收集','e2','截图 #59 与 #67 之间缺少原始上下文。','补录 #60–#66，核实账号主体。'],
    ['c5','核查现场照片拍摄时间',2,'17:30','事实核实','e10','核对事故发生时的现场资料。','列明来源和时间差异。'],
    ['c7','准备租赁合同交接清单',4,'15:00','证据收集','','确认房屋交接范围。','完成交接清单。'],
    ['c8','更新履行记录与回执',8,'17:30','程序管理','','归集履行记录。','更新清单和日期。'],
    ['c2','联系经办人核实签收情况',3,'12:00','事实核实','e7','核实签收人身份。','经办人确认记录。'],
    ['c1','编目首批证据材料',-1,'16:00','证据收集','e2','按材料载体编目。','完成归档。'],
  ].map(([caseId,title,d,time,type,source,reason,standard],i)=>({
    id:'t'+(i+1),caseId:String(caseId),title:String(title),due:at(Number(d),String(time)),type:String(type),source:String(source)||undefined,
    owner:i===8?'周衡':i===9?'许嘉宁':me,status:i===9?'COMPLETED':i===0||i===3?'IN_PROGRESS':'READY',urgent:i===0||i===1||i===5,
    reason:String(reason),standard:String(standard),issue:cases.find(c=>c.id===caseId)?.issues[0],
  }))
  const risks:Risk[]=[
    {id:'r1',caseId:'c1',title:'借款性质存在相反表述',type:'证据',level:'高',source:'e3',detail:'6 月 8 日的微信中出现“项目投资款”，与此前周转说法不同，可能影响款项定性。',advice:'核查 #60–#66 缺失消息及相关项目往来。',acknowledged:false},
    {id:'r2',caseId:'c2',title:'第二批设备缺少书面验收单',type:'程序',level:'高',source:'e6',detail:'补充协议要求书面验收，当前只有收货记录，验收范围待核。',advice:'向经办人补取双方签署的验收记录。',acknowledged:false},
    {id:'r3',caseId:'c3',title:'考勤记录缺少 10 月数据',type:'证据',level:'中',source:'e8',detail:'当前出勤汇总表缺少一个月，无法覆盖完整在职期间。',advice:'核对原始打卡记录和同期薪资明细。',acknowledged:false},
  ]
  const calendar: Appointment[]=[
    ['c2','买卖合同纠纷案开庭',0,'09:30','11:00','市中级人民法院 · 第三法庭','开庭'],
    ['c1','与张明远沟通补证事项',0,'14:00','15:00','律所 · 第二会议室','会面'],
    ['c3','劳动争议案庭前讨论',0,'16:30','17:30','线上会议','会议'],
    ['c4','工程合同争议合议',1,'09:00','10:00','律所 · 第一会议室','会议'],
    ['c5','核对举证材料',3,'14:30','15:00','律所 · 办公区','期限'],
    ['c7','租赁双方沟通',-2,'10:00','11:00','线上会议','会面'],
    ['c1','核对存档原件',6,'10:30','11:30','律所 · 档案室','其他'],
    ['c5','准备证人访谈',8,'10:30','11:30','线上会议','会议'],
    ['c1','证据情况汇报',-6,'11:00','11:30','线上会议','会议'],
  ].map(([caseId,title,d,time,end,where,type],i)=>({id:'a'+i,caseId:String(caseId),title:String(title),time:at(Number(d),String(time)),end:at(Number(d),String(end)),where:String(where),type:String(type)}))
  const events:Activity[]=[
    ['c1','林知夏','上传了补充银行交易明细',16,'evidence'],['c2','周衡','提交了第二批货物签收单',38,'evidence'],
    ['c3',me,'新增了庭前讨论日程',72,'tasks'],['c4','周衡','提交了工程结算单',143,'evidence'],
    ['c5','许嘉宁','登记了现场情况说明',420,'evidence'],['c1',me,'确认了转账事实',880,'facts'],
    ['c1','许嘉宁','完成了首批证据编目',1660,'tasks'],['c1',me,'确认了代理立场和目标',1800,'parties'],
  ].map(([caseId,who,what,n,kind],i)=>({id:'ev'+pad(i),caseId:String(caseId),who:String(who),what:String(what),at:ago(Number(n)),kind:kind as Tab}))
  return {schema:1,cases,tasks,calendar,risks,events,files,facts,notificationsRead:[],recent:['c1','c2','c3'],agent:true,drafts:true}
}

