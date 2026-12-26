import { mkdir } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { dirname, resolve } from 'node:path'

const url = process.env.CASEAXIS_DATABASE_URL ?? 'postgres://caseaxis:caseaxis@127.0.0.1:54329/caseaxis'
const output = resolve(process.env.CASEAXIS_BACKUP_FILE ?? `backups/caseaxis-${new Date().toISOString().replaceAll(':', '-')}.dump`)
await mkdir(dirname(output), { recursive: true })

const child = spawn('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', '--file', output, url], { stdio: 'inherit', shell: false })
child.on('error', error => { console.error(`pg_dump 启动失败：${error.message}`); process.exitCode = 1 })
child.on('exit', code => {
  if (code !== 0) process.exitCode = code ?? 1
  else console.log(`CaseAxis PostgreSQL backup written to ${output}`)
})
