import {chromium} from 'playwright-core'
import {existsSync,readdirSync} from 'node:fs'
import {dirname,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
export const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
export const preview=pathToFileURL(resolve(root,'delivery/案轴-律师工作台.html')).href
export async function launch() {
  const cache=resolve(process.env.LOCALAPPDATA||'.','ms-playwright')
  const dirs=existsSync(cache)?readdirSync(cache).filter(n=>n.startsWith('chromium-')).sort().reverse():[]
  const executablePaths=[
    process.env.CASEAXIS_BROWSER,...dirs.map(d=>resolve(cache,d,'chrome-win64','chrome.exe')),
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',chromium.executablePath(),
    '/usr/bin/chromium','/usr/bin/google-chrome'
  ].filter((p,i,a)=>p&&existsSync(p)&&a.indexOf(p)===i)
  const failures=[]
  for (const executablePath of executablePaths) {
    try {
      return await chromium.launch({headless:true,executablePath,timeout:30000})
    } catch (error) {
      failures.push(`${executablePath}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  throw new Error(`Unable to launch a browser.\n${failures.join('\n')}`)
}
export async function page(browser,width=1440,height=960,href=preview){
  const p=await browser.newPage({viewport:{width,height},deviceScaleFactor:1,locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'})
  p.on('pageerror',e=>console.error('pageerror',e))
  await p.goto(href)
  await p.locator('.app[data-ready="true"]').waitFor({timeout:10000})
  await p.evaluate(()=>document.fonts.ready)
  return p
}

