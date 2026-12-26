import { Queue, Worker } from 'bullmq'
import { PgStore } from './pg-store'
import { OutboxDispatcher } from './outbox'
import { claimNextJob, runJob, setJobScheduler } from './job-runner'
import type { OutboxEvent } from './types'
import { objectStorage } from './s3'
import { nowIso } from './utils'

const QUEUE_NAME = 'caseaxis.outbox'

export interface WorkerOptions {
  connectionString?: string
  redisUrl?: string
  pollIntervalMs?: number
}

export async function startWorker(options: WorkerOptions = {}) {
  // 独立 worker 进程负责执行，API 进程不再使用进程内定时器
  setJobScheduler(() => {})
  const store = await PgStore.open({ connectionString: options.connectionString })
  const redisUrl = options.redisUrl ?? process.env.CASEAXIS_REDIS_URL ?? 'redis://127.0.0.1:63799'
  let queue: Queue | undefined
  let worker: Worker | undefined

  const publisher = async (event: OutboxEvent) => {
    if (queue) {
      await queue.add(event.topic, event, { jobId: event.id, attempts: 5, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: 1000 })
    } else {
      console.log(`[outbox] ${event.topic} ${event.id}`)
    }
  }

  const executeNext = async () => {
    await store.reload()
    await store.withTransaction(() => {
      const job = claimNextJob(store)
      if (job) runJob(store, job.id)
      return job?.id
    })
  }

  try {
    const parsed = new URL(redisUrl)
    const connection = {
      host: parsed.hostname,
      port: Number(parsed.port || 6379),
      username: parsed.username || undefined,
      password: parsed.password || undefined,
      maxRetriesPerRequest: null as null,
    }
    queue = new Queue(QUEUE_NAME, { connection })
    await Promise.race([
      queue.waitUntilReady(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Redis ready timeout')), 2000)),
    ])
    worker = new Worker(QUEUE_NAME, async () => { await executeNext() }, { connection, concurrency: 4 })
    console.log(`CaseAxis worker connected to Redis (${redisUrl})`)
  } catch (error) {
    await queue?.close().catch(() => {})
    queue = undefined
    worker = undefined
    console.warn(`CaseAxis worker Redis unavailable, falling back to PostgreSQL polling: ${error instanceof Error ? error.message : String(error)}`)
  }

  const dispatcher = new OutboxDispatcher(store, publisher)
  dispatcher.start(1000)
  const cleanupExpiredUploads = async () => store.withTransaction(async () => {
    for (const upload of store.uploads.values()) {
      if (upload.status !== 'OPEN' || Date.parse(upload.expiresAt) > Date.now()) continue
      upload.status = 'EXPIRED'
      if (upload.storageUploadId) await objectStorage.abortMultipart(store.sources.get(upload.sourceId)?.objectKey ?? '', upload.storageUploadId).catch(() => {})
      store.outbox.push({ id: `outbox_upload_expired_${upload.id}`, tenantId: upload.tenantId, topic: 'upload.expired', aggregateType: 'upload', aggregateId: upload.id, payload: { tenant_id: upload.tenantId, case_id: upload.caseId, upload_id: upload.id }, createdAt: nowIso() })
    }
  })
  const cleanup = setInterval(() => { cleanupExpiredUploads().catch(error => console.error('[worker] upload cleanup failed', error)) }, 60_000)
  cleanup.unref?.()
  const poll = setInterval(() => { executeNext().catch(error => console.error('[worker] executeNext failed', error)) }, options.pollIntervalMs ?? 1500)
  poll.unref?.()

  return {
    store,
    dispatcher,
    async stop() {
      clearInterval(poll)
      clearInterval(cleanup)
      dispatcher.stop()
      await worker?.close()
      await queue?.close()
      await store.close()
    },
  }
}

if (process.env.CASEAXIS_WORKER_AUTOSTART !== 'false') {
  startWorker().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
}
