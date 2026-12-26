import { createHash, randomUUID } from 'node:crypto'

export const nowIso = () => new Date().toISOString()
export const id = (prefix: string) => `${prefix}_${randomUUID()}`
export const sha256 = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export const requestId = () => `req_${randomUUID()}`
export const traceId = () => `trace_${randomUUID()}`

export function parseIfMatch(value: string | undefined) {
  if (!value) return undefined
  const normalized = value.trim().replace(/^W\//, '').replace(/^"|"$/g, '')
  const version = Number(normalized)
  return Number.isInteger(version) && version >= 0 ? version : undefined
}

export function assertValidIfMatch(value: string | undefined) {
  if (value === undefined) return undefined
  const version = parseIfMatch(value)
  if (version === undefined) throw new Error('invalid If-Match')
  return version
}

export function cursorPage<T>(items: T[], cursor: string | undefined, limit = 50) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200)
  const offset = cursor ? Math.max(Number(cursor) || 0, 0) : 0
  const page = items.slice(offset, offset + safeLimit)
  return { items: page, nextCursor: offset + page.length < items.length ? String(offset + page.length) : undefined }
}

export function parseDate(value: string | undefined, field: string) {
  if (!value) return undefined
  const date = new Date(value)
  if (Number.isNaN(date.valueOf())) throw new Error(`${field} 必须是有效的 ISO 时间`) 
  return date.toISOString()
}
