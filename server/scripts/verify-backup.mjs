import { spawn } from 'node:child_process'
const file = process.argv[2] ?? process.env.CASEAXIS_BACKUP_FILE
if (!file) throw new Error('用法：node server/scripts/verify-backup.mjs <backup.dump>')
const child = spawn('pg_restore', ['--list', file], { stdio: 'inherit', shell: false })
child.on('error', error => { console.error(`pg_restore 启动失败：${error.message}`); process.exitCode = 1 })
child.on('exit', code => { if (code !== 0) process.exitCode = code ?? 1; else console.log('Backup catalog verified') })
