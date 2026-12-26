import { spawn } from 'node:child_process'
const child = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/src/index.ts'], {
  stdio: 'inherit',
  env: { ...process.env, CASEAXIS_STORE: 'memory' },
})
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  else process.exit(code ?? 1)
})
