import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import type { FastifyReply, FastifyRequest } from 'fastify'
import type { FastifyInstance } from 'fastify'
import type { AuthContext, User } from './types'
import { unauthorized, tooManyRequests } from './errors'
import { MemoryStore } from './store'
import { parse, loginSchema, logoutSchema, refreshSchema } from './validation'
import { sha256 } from './utils'

const scrypt = promisify(scryptCallback)

declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: AuthContext
    user: AuthContext
  }
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex')
  const derived = await scrypt(password, salt, 64) as Buffer
  return `scrypt$${salt}$${derived.toString('hex')}`
}

export async function verifyPassword(password: string, encoded: string) {
  if (encoded === 'demo-password') return password === 'demo-password'
  const [algorithm, salt, digest] = encoded.split('$')
  if (algorithm !== 'scrypt' || !salt || !digest) return false
  const actual = await scrypt(password, salt, 64) as Buffer
  const expected = Buffer.from(digest, 'hex')
  return expected.length === actual.length && timingSafeEqual(expected, actual)
}

export function userContext(user: User): AuthContext {
  return { userId: user.id, tenantId: user.tenantId, role: user.role, name: user.name, email: user.email }
}

export async function registerAuth(app: FastifyInstance, store: MemoryStore) {
  app.post('/v1/auth/login', async (request, reply) => {
    const body = parse(loginSchema, request.body)
    const attemptKey = `${String(request.ip)}:${body.email.toLowerCase()}`
    const attempt = store.loginAttempts.get(attemptKey)
    if (attempt && Date.now() - attempt.windowStartedAt < 5 * 60 * 1000 && attempt.count >= 5) throw tooManyRequests('登录失败次数过多，请 5 分钟后再试', { retry_after_seconds: 300 })
    const user = store.getUserByEmail(body.email)
    if (!user || !user.active || !(await verifyPassword(body.password, user.passwordHash))) {
      const current = attempt && Date.now() - attempt.windowStartedAt < 5 * 60 * 1000
        ? attempt
        : { count: 0, windowStartedAt: Date.now() }
      current.count += 1
      store.loginAttempts.set(attemptKey, current)
      return reply.code(401).send({ code: 'INVALID_CREDENTIALS', message: '邮箱或密码错误' })
    }
    store.loginAttempts.delete(attemptKey)
    const context = userContext(user)
    await (store as MemoryStore & { setTenantContext?: (tenantId: string) => Promise<void> }).setTenantContext?.(context.tenantId)
    const accessToken = await app.jwt.sign(context, { expiresIn: '30m' })
    const refreshToken = await app.jwt.sign({ ...context, type: 'refresh', nonce: randomBytes(16).toString('hex') }, { expiresIn: '7d' })
    store.refreshSessions.set(sha256(refreshToken), { tokenHash: sha256(refreshToken), userId: user.id, tenantId: user.tenantId, expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, used: false, createdAt: new Date().toISOString() })
    return reply.send({ access_token: accessToken, refresh_token: refreshToken, token_type: 'Bearer', expires_in: 1800, user: context })
  })

  app.post('/v1/auth/refresh', async (request, reply) => {
    const body = parse(refreshSchema, request.body)
    let decoded: AuthContext
    try {
      decoded = await app.jwt.verify<AuthContext>(body.refresh_token)
    } catch {
      throw unauthorized('刷新令牌无效或已过期')
    }
    if (decoded.type !== 'refresh') throw unauthorized('刷新令牌无效')
    const hash = sha256(body.refresh_token)
    const session = store.refreshSessions.get(hash)
    if (!session || session.used || session.expiresAt <= Date.now() || session.userId !== decoded.userId || session.tenantId !== decoded.tenantId) throw unauthorized('刷新令牌已失效')
    const current = store.users.get(decoded.userId)
    if (!current || !current.active) throw unauthorized('用户已停用')
    session.used = true
    const context = userContext(current)
    await (store as MemoryStore & { setTenantContext?: (tenantId: string) => Promise<void> }).setTenantContext?.(context.tenantId)
    const accessToken = await app.jwt.sign(context, { expiresIn: '30m' })
    const refreshToken = await app.jwt.sign({ ...context, type: 'refresh', nonce: randomBytes(16).toString('hex') }, { expiresIn: '7d' })
    store.refreshSessions.set(sha256(refreshToken), { tokenHash: sha256(refreshToken), userId: current.id, tenantId: current.tenantId, expiresAt: Date.now() + 7 * 24 * 60 * 60 * 1000, used: false, createdAt: new Date().toISOString() })
    return reply.send({ access_token: accessToken, refresh_token: refreshToken, token_type: 'Bearer', expires_in: 1800, user: context })
  })

  app.post('/v1/auth/logout', async (request, reply) => {
    const raw = parse(logoutSchema, request.body)
    if (raw.refresh_token) {
      const session = store.refreshSessions.get(sha256(raw.refresh_token))
      if (session) session.used = true
    }
    return reply.code(204).send()
  })

  app.get('/v1/auth/me', { preHandler: authenticate }, async request => {
    return { user: request.user }
  })
}

export async function authenticate(request: FastifyRequest, _reply: FastifyReply) {
  try {
    await request.jwtVerify()
  } catch {
    throw unauthorized()
  }
}
