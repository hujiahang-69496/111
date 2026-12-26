import type { OutboxEvent } from './types'
import { PgStore } from './pg-store'

export type OutboxPublisher = (event: OutboxEvent) => Promise<void>

/**
 * 事务提交后的 outbox 可靠投递器。
 * 使用 FOR UPDATE SKIP LOCKED 支持多实例并发拉取；投递成功后再标记 published_at，
 * 投递失败保持未发布以便重试（至少一次投递语义）。
 */
export class OutboxDispatcher {
  private timer?: NodeJS.Timeout
  private draining = false

  constructor(private readonly store: PgStore, private readonly publisher: OutboxPublisher, private readonly batchSize = 100) {}

  async drain(): Promise<number> {
    if (this.draining) return 0
    this.draining = true
    const client = await this.store.pool.connect()
    try {
      await client.query('BEGIN')
      await client.query("SELECT set_config('app.current_tenant_id', '__system__', true)")
      const selected = await client.query<Record<string, unknown>>(
        'SELECT * FROM outbox_events WHERE published_at IS NULL ORDER BY created_at, id LIMIT $1 FOR UPDATE SKIP LOCKED',
        [this.batchSize],
      )
      for (const r of selected.rows) {
        const event: OutboxEvent = {
          id: String(r.id), tenantId: String(r.tenant_id), topic: String(r.topic),
          aggregateType: String(r.aggregate_type), aggregateId: String(r.aggregate_id),
          payload: (r.payload ?? {}) as Record<string, unknown>,
          createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
        }
        await this.publisher(event)
        await client.query('UPDATE outbox_events SET published_at = now() WHERE id = $1', [event.id])
      }
      await client.query('COMMIT')
      return selected.rows.length
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      throw error
    } finally {
      client.release()
      this.draining = false
    }
  }

  start(intervalMs = 1000) {
    if (this.timer) return
    this.timer = setInterval(() => { this.drain().catch(() => {}) }, intervalMs)
    this.timer.unref?.()
    this.drain().catch(() => {})
  }

  stop() {
    if (this.timer) clearInterval(this.timer)
    this.timer = undefined
  }
}
