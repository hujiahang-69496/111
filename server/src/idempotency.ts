import type { FastifyRequest } from 'fastify'
import { conflict } from './errors'
import type { AuthContext } from './types'
import { sha256 } from './utils'
import { MemoryStore } from './store'

export interface IdempotencyToken {
  key: string
  requestHash: string
}

export interface IdempotencyReplay {
  replay: true
  statusCode: number
  response: unknown
}

export function idempotencyKey(request: FastifyRequest, context: AuthContext, store: MemoryStore): IdempotencyToken | IdempotencyReplay | undefined {
  const raw = request.headers['idempotency-key']
  if (!raw || Array.isArray(raw)) return undefined
  const key = `${context.tenantId}:${context.userId}:${request.method}:${request.url}:${raw}`
  const requestHash = sha256({ params: request.params, body: request.body })
  const existing = store.idempotency.get(key)
  if (existing && existing.expiresAt > Date.now()) {
    if (existing.requestHash !== requestHash) throw conflict('IDEMPOTENCY_KEY_REUSED', '同一幂等键不能用于不同请求参数')
    return { replay: true, statusCode: existing.statusCode, response: existing.response }
  }
  if (existing) store.idempotency.delete(key)
  return { key, requestHash }
}

export function sendIdempotencyReplay(reply: { code: (statusCode: number) => { send: (payload: unknown) => unknown }; send: (payload: unknown) => unknown }, token: unknown) {
  if (!token || typeof token !== 'object' || !('replay' in token)) return undefined
  const replay = token as IdempotencyReplay
  return reply.code(replay.statusCode).send(replay.response)
}

export function saveIdempotent(store: MemoryStore, context: AuthContext, request: FastifyRequest, token: unknown, statusCode: number, response: unknown) {
  if (!token || typeof token !== 'object' || !('key' in token) || !('requestHash' in token)) return
  const record = token as { key: string; requestHash: string }
  store.idempotency.set(record.key, {
    key: record.key, tenantId: context.tenantId, userId: context.userId, route: `${request.method} ${request.url}`,
    requestHash: record.requestHash, statusCode, response, expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  })
}
