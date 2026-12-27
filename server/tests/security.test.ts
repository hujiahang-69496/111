import test from 'node:test'
import assert from 'node:assert/strict'
import { assertProductionDataKeyConfigured, decryptBytes, encryptBytes, keyProvider, tenantObjectKey } from '../src/storage-security'
import { buildApp } from '../src/app'
import { PgStore } from '../src/pg-store'

test('tenant object keys and authenticated encryption are deterministic in scope and reversible', () => {
  const key = tenantObjectKey('tenant_demo', 'c1', 'source_1')
  assert.equal(key, 'tenants/tenant_demo/cases/c1/sources/source_1')
  const encrypted = encryptBytes(Buffer.from('caseaxis-sensitive-content'))
  assert.notEqual(encrypted.ciphertext.toString('utf8'), 'caseaxis-sensitive-content')
  assert.equal(decryptBytes(encrypted.ciphertext, encrypted.iv, encrypted.tag).toString('utf8'), 'caseaxis-sensitive-content')
  assert.throws(() => decryptBytes(encrypted.ciphertext, encrypted.iv, Buffer.alloc(16).toString('base64url')))
})

test('key provider keeps old envelopes decryptable across active-key rotation', () => {
  const previous = process.env.CASEAXIS_ACTIVE_DATA_KEY_ID
  keyProvider.rotate('rotation-old', 'old-secret-that-is-long-enough')
  keyProvider.rotate('rotation-new', 'new-secret-that-is-long-enough')
  const oldEnvelope = encryptBytes(Buffer.from('legacy-content'), { keyId: 'rotation-old' })
  process.env.CASEAXIS_ACTIVE_DATA_KEY_ID = 'rotation-new'
  const newEnvelope = encryptBytes(Buffer.from('new-content'))
  assert.equal(decryptBytes(oldEnvelope.ciphertext, oldEnvelope.iv, oldEnvelope.tag, oldEnvelope.keyId).toString(), 'legacy-content')
  assert.equal(decryptBytes(newEnvelope.ciphertext, newEnvelope.iv, newEnvelope.tag, newEnvelope.keyId).toString(), 'new-content')
  if (previous === undefined) delete process.env.CASEAXIS_ACTIVE_DATA_KEY_ID
  else process.env.CASEAXIS_ACTIVE_DATA_KEY_ID = previous
})

test('production requires an explicit data encryption key at startup', () => {
  const environment = process.env as Record<string, string | undefined>
  const previousNodeEnv = environment.NODE_ENV
  const previousDataKey = environment.CASEAXIS_DATA_KEY
  const previousKeys = environment.CASEAXIS_DATA_KEYS_JSON
  environment.NODE_ENV = 'production'
  delete environment.CASEAXIS_DATA_KEY
  delete environment.CASEAXIS_DATA_KEYS_JSON
  assert.throws(() => assertProductionDataKeyConfigured(), /CASEAXIS_DATA_KEY/)
  environment.CASEAXIS_DATA_KEY = 'production-data-key-long-enough'
  assert.doesNotThrow(() => assertProductionDataKeyConfigured())
  if (previousNodeEnv === undefined) delete environment.NODE_ENV
  else environment.NODE_ENV = previousNodeEnv
  if (previousDataKey === undefined) delete environment.CASEAXIS_DATA_KEY
  else environment.CASEAXIS_DATA_KEY = previousDataKey
  if (previousKeys === undefined) delete environment.CASEAXIS_DATA_KEYS_JSON
  else environment.CASEAXIS_DATA_KEYS_JSON = previousKeys
})

test('production app startup rejects missing data key after other required settings pass', async t => {
  const environment = process.env as Record<string, string | undefined>
  const previous = {
    NODE_ENV: environment.NODE_ENV,
    CASEAXIS_CORS_ORIGIN: environment.CASEAXIS_CORS_ORIGIN,
    CASEAXIS_S3_BUCKET: environment.CASEAXIS_S3_BUCKET,
    CASEAXIS_JWT_SECRET: environment.CASEAXIS_JWT_SECRET,
    CASEAXIS_DATA_KEY: environment.CASEAXIS_DATA_KEY,
    CASEAXIS_DATA_KEYS_JSON: environment.CASEAXIS_DATA_KEYS_JSON,
  }
  environment.NODE_ENV = 'production'
  environment.CASEAXIS_CORS_ORIGIN = 'https://app.example.com'
  environment.CASEAXIS_S3_BUCKET = 'caseaxis'
  environment.CASEAXIS_JWT_SECRET = 'production-jwt-secret-long-enough'
  delete environment.CASEAXIS_DATA_KEY
  delete environment.CASEAXIS_DATA_KEYS_JSON
  try {
    await assert.rejects(() => buildApp({ corsOrigin: ['https://app.example.com'], jwtSecret: environment.CASEAXIS_JWT_SECRET }), /CASEAXIS_DATA_KEY/)
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete environment[key]
      else environment[key] = value
    }
  }
})

test('production app rejects wildcard CORS even when passed as an option', async () => {
  const environment = process.env as Record<string, string | undefined>
  const previous = { NODE_ENV: environment.NODE_ENV, CASEAXIS_S3_BUCKET: environment.CASEAXIS_S3_BUCKET, CASEAXIS_JWT_SECRET: environment.CASEAXIS_JWT_SECRET, CASEAXIS_DATA_KEY: environment.CASEAXIS_DATA_KEY }
  environment.NODE_ENV = 'production'
  environment.CASEAXIS_S3_BUCKET = 'caseaxis'
  environment.CASEAXIS_JWT_SECRET = 'production-jwt-secret-long-enough'
  environment.CASEAXIS_DATA_KEY = 'production-data-key-long-enough'
  try {
    await assert.rejects(() => buildApp({ corsOrigin: ['*'], jwtSecret: environment.CASEAXIS_JWT_SECRET }), /CORS_ORIGIN cannot be wildcard/)
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete environment[key]
      else environment[key] = value
    }
  }
})

test('production app requires explicit CORS configuration instead of localhost defaults', async () => {
  const environment = process.env as Record<string, string | undefined>
  const previous = {
    NODE_ENV: environment.NODE_ENV,
    CASEAXIS_CORS_ORIGIN: environment.CASEAXIS_CORS_ORIGIN,
    CASEAXIS_S3_BUCKET: environment.CASEAXIS_S3_BUCKET,
    CASEAXIS_JWT_SECRET: environment.CASEAXIS_JWT_SECRET,
    CASEAXIS_DATA_KEY: environment.CASEAXIS_DATA_KEY,
  }
  environment.NODE_ENV = 'production'
  delete environment.CASEAXIS_CORS_ORIGIN
  environment.CASEAXIS_S3_BUCKET = 'caseaxis'
  environment.CASEAXIS_JWT_SECRET = 'production-jwt-secret-long-enough'
  environment.CASEAXIS_DATA_KEY = 'production-data-key-long-enough'
  try {
    await assert.rejects(() => buildApp({ jwtSecret: environment.CASEAXIS_JWT_SECRET }), /CASEAXIS_CORS_ORIGIN must be set/)
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete environment[key]
      else environment[key] = value
    }
  }
})

test('production app rejects a partially configured TLS pair', async () => {
  const environment = process.env as Record<string, string | undefined>
  const previous = {
    NODE_ENV: environment.NODE_ENV,
    CASEAXIS_CORS_ORIGIN: environment.CASEAXIS_CORS_ORIGIN,
    CASEAXIS_S3_BUCKET: environment.CASEAXIS_S3_BUCKET,
    CASEAXIS_JWT_SECRET: environment.CASEAXIS_JWT_SECRET,
    CASEAXIS_DATA_KEY: environment.CASEAXIS_DATA_KEY,
    CASEAXIS_TLS_CERT_PATH: environment.CASEAXIS_TLS_CERT_PATH,
    CASEAXIS_TLS_KEY_PATH: environment.CASEAXIS_TLS_KEY_PATH,
  }
  environment.NODE_ENV = 'production'
  environment.CASEAXIS_CORS_ORIGIN = 'https://app.example.com'
  environment.CASEAXIS_S3_BUCKET = 'caseaxis'
  environment.CASEAXIS_JWT_SECRET = 'production-jwt-secret-long-enough'
  environment.CASEAXIS_DATA_KEY = 'production-data-key-long-enough'
  environment.CASEAXIS_TLS_CERT_PATH = 'cert.pem'
  delete environment.CASEAXIS_TLS_KEY_PATH
  try {
    await assert.rejects(() => buildApp({ corsOrigin: ['https://app.example.com'], jwtSecret: environment.CASEAXIS_JWT_SECRET }), /TLS_CERT_PATH and CASEAXIS_TLS_KEY_PATH/)
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete environment[key]
      else environment[key] = value
    }
  }
})

test('production PostgreSQL startup requires a separate migration connection', async () => {
  const environment = process.env as Record<string, string | undefined>
  const previous = { NODE_ENV: environment.NODE_ENV, CASEAXIS_MIGRATION_DATABASE_URL: environment.CASEAXIS_MIGRATION_DATABASE_URL }
  environment.NODE_ENV = 'production'
  delete environment.CASEAXIS_MIGRATION_DATABASE_URL
  try {
    await assert.rejects(() => PgStore.open({ connectionString: 'postgres://unused' }), /CASEAXIS_MIGRATION_DATABASE_URL must be set/)
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete environment[key]
      else environment[key] = value
    }
  }
})

test('production PostgreSQL startup requires an explicit runtime connection', async () => {
  const environment = process.env as Record<string, string | undefined>
  const previous = { NODE_ENV: environment.NODE_ENV, CASEAXIS_DATABASE_URL: environment.CASEAXIS_DATABASE_URL, CASEAXIS_MIGRATION_DATABASE_URL: environment.CASEAXIS_MIGRATION_DATABASE_URL }
  environment.NODE_ENV = 'production'
  delete environment.CASEAXIS_DATABASE_URL
  environment.CASEAXIS_MIGRATION_DATABASE_URL = 'postgres://migration-only'
  try {
    await assert.rejects(() => PgStore.open(), /CASEAXIS_DATABASE_URL must be set/)
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete environment[key]
      else environment[key] = value
    }
  }
})
