import {launch,page,preview} from '../scripts/browser.mjs'
const br=await launch()
const checks=[]
const check=(name,ok,detail='')=>{checks.push({name,ok,detail});if(!ok)console.error('FAIL',name,detail)}
try{
  let p=await page(br,1440,940)
  check('dashboard renders',await p.getByRole('heading',{name:/^(早上好|上午好|中午好|下午好|晚上好)，陈律师$/}).count()===1)
  check('dashboard metrics',await p.getByText('在办案件').count()===1&&await p.getByText('风险提醒').count()>=1)
  await p.goto(preview+'#/case/c1/overview')
  check('case overview',await p.getByRole('heading',{name:'张明远诉李文博民间借贷纠纷'}).count()===1)
  await p.getByText('证据挖掘',{exact:true}).first().click()
  await p.getByText('挖掘范围').waitFor({timeout:10000})
  check('mining view',await p.getByText('挖掘范围').count()===1)
  await p.getByRole('button',{name:'重新挖掘'}).click()
  check('mining dialog',await p.getByText('确认挖掘范围').count()===1)
  await p.getByRole('button',{name:'取消'}).click()
  await p.goto(preview+'#/case/c1/evidence')
  await p.getByRole('button',{name:/借款沟通微信记录/}).click()
  check('source dialog',await p.getByText('来源核查').count()===1)
  await p.keyboard.press('Escape')
  await p.goto(preview+'#/tasks/mine')
  check('task center',await p.getByText('任务中心').count()>=1)
  await p.close()
}finally{await br.close()}
const failed=checks.filter(x=>!x.ok)
console.log(JSON.stringify({checks,passed:failed.length===0},null,2))
if(failed.length)process.exitCode=1
