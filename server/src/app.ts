import Fastify, { type FastifyInstance } from 'fastify'
import cors from '@fastify/cors'
import jwt from '@fastify/jwt'
import { registerAuth, authenticate } from './auth'
import { errorBody, AppError } from './errors'
import { MemoryStore } from './store'
import { PgStore } from './pg-store'
import { requestId, traceId } from './utils'
import { registerCaseRoutes } from './routes/cases'
import { registerPartyRoutes } from './routes/parties'
import { registerSourceRoutes } from './routes/sources'
import { registerTaskRoutes } from './routes/tasks'
import { registerFactRoutes } from './routes/facts'
import { registerWorkbenchRoutes } from './routes/workbench'
import { registerMiningRoutes } from './routes/mining'
import { registerAgentGrantRoutes } from './routes/agent-grants'
import { registerLegalRoutes } from './routes/legal'
import { registerStrategyRoutes } from './routes/strategy'
import { registerDocumentRoutes } from './routes/documents'
import { registerOrganizationRoutes } from './routes/organization'
import { registerEvidencePackageRoutes } from './routes/evidence-packages'
import { assertProductionDataKeyConfigured } from './storage-security'
import { readFileSync } from 'node:fs'

export interface AppOptions {
  store?: MemoryStore
  jwtSecret?: string
  corsOrigin?: string | string[]
}

export async function buildApp(options: AppOptions = {}): Promise<{ app: FastifyInstance; store: MemoryStore }> {
  const store = options.store ?? new MemoryStore()
  const configuredCors = process.env.CASEAXIS_CORS_ORIGIN?.split(',').map(value => value.trim()).filter(Boolean)
  const effectiveCors = options.corsOrigin ?? configuredCors ?? ['http://127.0.0.1:3000', 'http://localhost:3000']
  const effectiveCorsList = Array.isArray(effectiveCors) ? effectiveCors : [effectiveCors]
  if (process.env.NODE_ENV === 'production' && !options.corsOrigin && !configuredCors?.length) throw new Error('CASEAXIS_CORS_ORIGIN must be set in production')
  if (process.env.NODE_ENV === 'production' && effectiveCorsList.length === 0) throw new Error('CASEAXIS_CORS_ORIGIN must be set in production')
  if (process.env.NODE_ENV === 'production' && effectiveCorsList.some(origin => origin === '*')) throw new Error('CASEAXIS_CORS_ORIGIN cannot be wildcard in production')
  if (process.env.NODE_ENV === 'production' && !process.env.CASEAXIS_S3_BUCKET) throw new Error('CASEAXIS_S3_BUCKET must be set in production')
  if (process.env.NODE_ENV === 'production') assertProductionDataKeyConfigured()
  const tlsCert = process.env.CASEAXIS_TLS_CERT_PATH
  const tlsKey = process.env.CASEAXIS_TLS_KEY_PATH
  if ((tlsCert && !tlsKey) || (!tlsCert && tlsKey)) throw new Error('CASEAXIS_TLS_CERT_PATH and CASEAXIS_TLS_KEY_PATH must be configured together')
  const https = tlsCert && tlsKey ? { https: { cert: readFileSync(tlsCert), key: readFileSync(tlsKey) } } : {}
  const app = Fastify({ logger: false, requestIdHeader: 'x-request-id', ...https })
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer' }, (_request, body, done) => done(null, body))
  await app.register(cors, { origin: effectiveCors, credentials: false })
  const jwtSecret = options.jwtSecret ?? process.env.CASEAXIS_JWT_SECRET
  if (!jwtSecret && process.env.NODE_ENV === 'production') throw new Error('CASEAXIS_JWT_SECRET must be set in production')
  await app.register(jwt, { secret: jwtSecret ?? 'caseaxis-dev-secret-change-me' })

  app.addHook('onRequest', async (request, reply) => {
    const idValue = String(request.headers['x-request-id'] || request.id || requestId())
    const trace = String(request.headers['x-trace-id'] || traceId())
    reply.header('x-request-id', idValue).header('x-trace-id', trace)
  })

  app.addHook('preHandler', async (request, reply) => {
    if (!request.url.startsWith('/v1/')) return
    if (request.url.startsWith('/v1/auth/login') || request.url.startsWith('/v1/auth/refresh') || request.url.startsWith('/v1/auth/logout')) return
    await authenticate(request, reply)
    if (store instanceof PgStore && request.user?.tenantId) await store.setTenantContext(request.user.tenantId)
    if (store instanceof PgStore && request.method === 'GET') await store.reload()
  })

  if (store instanceof PgStore) {
    app.addHook('onRequest', async request => {
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method.toUpperCase())) await store.beginRequest()
    })
    app.addHook('onError', async () => {
      if (store.hasActiveTransaction()) await store.rollbackRequest()
    })
    app.addHook('onSend', async (_request, reply, payload) => {
      if (store.hasActiveTransaction()) await store.commitRequest(reply.statusCode)
      return payload
    })
    app.addHook('onResponse', async () => {
      if (store.hasActiveTransaction()) await store.rollbackRequest()
    })
  }

  app.get('/health/live', async () => ({ status: 'ok', service: 'caseaxis-api', time: new Date().toISOString() }))
  app.get('/health/ready', async (_request, reply) => {
    if (store instanceof PgStore) {
      try {
        await store.ping()
        return { status: 'ready', dependencies: { postgres: 'ok', mode: 'postgres' }, time: new Date().toISOString() }
      } catch (error) {
        return reply.code(503).send({ status: 'not_ready', dependencies: { postgres: 'error', mode: 'postgres' }, detail: error instanceof Error ? error.message : String(error), time: new Date().toISOString() })
      }
    }
    return { status: 'ready', dependencies: { memory_store: 'ok', mode: 'memory' }, time: new Date().toISOString() }
  })

  app.get('/', async () => ({
    service: 'caseaxis-api',
    status: 'ok',
    api_base: '/v1',
    health: {
      live: '/health/live',
      ready: '/health/ready',
    },
  }))

  await registerAuth(app, store)
  registerCaseRoutes(app, store)
  registerPartyRoutes(app, store)
  registerSourceRoutes(app, store)
  registerTaskRoutes(app, store)
  registerFactRoutes(app, store)
  registerWorkbenchRoutes(app, store)
  registerMiningRoutes(app, store)
  registerAgentGrantRoutes(app, store)
  registerLegalRoutes(app, store)
  registerStrategyRoutes(app, store)
  registerDocumentRoutes(app, store)
  registerOrganizationRoutes(app, store)
  registerEvidencePackageRoutes(app, store)

  app.setNotFoundHandler((request, reply) => reply.code(404).send(errorBody(new AppError(404, 'NOT_FOUND', '资源不存在'), String(request.id))))
  app.setErrorHandler((error, request, reply) => {
    const requestIdentifier = String(request.headers['x-request-id'] || request.id)
    if ((error as { name?: string }).name === 'ZodError' || (error as { message?: string }).message === 'VALIDATION_ERROR') {
      const fieldErrors = (error as { fieldErrors?: Record<string, string[]> }).fieldErrors ?? {}
      return reply.code(400).send({ code: 'VALIDATION_ERROR', message: '请求参数不符合要求', request_id: requestIdentifier, retryable: false, field_errors: fieldErrors })
    }
    const statusCode = error instanceof AppError ? error.statusCode : 500
    if (statusCode >= 500) request.log.error(error)
    return reply.code(statusCode).send(errorBody(error, requestIdentifier))
  })

  return { app, store }
}
