import { buildApp } from './app'
import { PgStore } from './pg-store'
import { OutboxDispatcher } from './outbox'
import { setJobScheduler } from './job-runner'

async function main() {
  const port = Number(process.env.PORT ?? 4100)
  // 生产容器需要监听所有网卡，开发环境可显式设置 HOST=127.0.0.1。
  const host = process.env.HOST ?? '0.0.0.0'
  const postgres = (process.env.CASEAXIS_STORE ?? 'postgres').toLowerCase() !== 'memory'
  const store = postgres ? await PgStore.open() : undefined
  const externalWorker = (process.env.CASEAXIS_QUEUE ?? 'local').toLowerCase() === 'redis'
  if (externalWorker) setJobScheduler(() => {})
  const { app } = await buildApp(store ? { store } : {})
  const dispatcher = store ? new OutboxDispatcher(store, async event => {
    console.log(`[outbox] ${event.topic} ${event.id} ${event.aggregateType}:${event.aggregateId}`)
  }) : undefined
  dispatcher?.start(1000)
  await app.listen({ port, host })
  console.log(`CaseAxis API (${store ? 'postgres' : 'memory'}, queue=${externalWorker ? 'redis' : 'local'}) listening on http://${host}:${port}`)
  const shutdown = async () => {
    dispatcher?.stop()
    await app.close()
    await store?.close()
    process.exit(0)
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

main().catch(error => {
  const message = error instanceof Error ? error.message : String(error)
  if ((process.env.CASEAXIS_STORE ?? 'postgres').toLowerCase() !== 'memory') {
    console.error(`[startup] PostgreSQL unavailable. Start docker compose or run npm run server:dev:memory. ${message}`)
  } else {
    console.error(error)
  }
  process.exitCode = 1
})
