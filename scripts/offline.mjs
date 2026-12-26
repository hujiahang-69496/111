import {build} from 'esbuild'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const output=resolve(root,'delivery')
const bundle=await build({
  absWorkingDir:root,
  entryPoints:['scripts/standalone.tsx'],outdir:'out-local',bundle:true,platform:'browser',
  minify:true,write:false,jsx:'automatic',target:['chrome112','safari16.4','firefox115'],
  define:{'process.env.NODE_ENV':'"production"'},legalComments:'inline',
})
const js=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text.replace(/<\/script/gi,'<\\/script')
const css=bundle.outputFiles.find(f=>f.path.endsWith('.css')).text
const html=`<!doctype html><html lang="zh-CN"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta name="robots" content="noindex,nofollow">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; base-uri 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'; object-src 'none'">
<title>案轴 CaseAxis · 律师工作台</title><style>${css}</style></head>
<body><div id="root"></div><noscript>请打开 JavaScript 后使用案轴工作台。</noscript><script>${js}</script></body></html>`
await mkdir(output,{recursive:true})
await writeFile(resolve(output,'案轴-律师工作台.html'),html)
console.log('Offline frontend written · '+Math.round(Buffer.byteLength(html)/1024)+' KiB')

