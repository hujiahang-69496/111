import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { S3ObjectStorage } from '../src/s3'

const require = createRequire(import.meta.url)
const S3rver = require('s3rver') as new (options: Record<string, unknown>) => { run(): Promise<unknown>; close(): Promise<unknown> }

test('S3-compatible multipart storage creates, uploads, completes and signs downloads', async t => {
  const port = 4599
  const server = new S3rver({
    port,
    address: '127.0.0.1',
    silent: true,
    resetOnClose: true,
    configureBuckets: [{ name: 'caseaxis-test' }],
  })
  try {
    await server.run()
  } catch {
    return t.skip('S3rver 无法启动，跳过本地对象存储验收')
  }
  t.after(async () => { await server.close() })

  const storage = new S3ObjectStorageForTest({ endpoint: `http://127.0.0.1:${port}`, bucket: 'caseaxis-test' })
  const first = Buffer.alloc(5 * 1024 * 1024, 7)
  const second = Buffer.from('caseaxis-last-part')
  const key = 'tenants/tenant_demo/cases/c1/sources/source_s3'
  const uploadId = await storage.createMultipart(key)
  const etag1 = await storage.uploadPart(key, uploadId, 1, first, createHash('sha256').update(first).digest('hex'))
  const etag2 = await storage.uploadPart(key, uploadId, 2, second, createHash('sha256').update(second).digest('hex'))
  await storage.completeMultipart(key, uploadId, [{ partNumber: 1, etag: etag1 }, { partNumber: 2, etag: etag2 }])
  const signed = await storage.signedDownload(key, 60)
  const response = await fetch(signed)
  assert.equal(response.status, 200)
  const content = Buffer.from(await response.arrayBuffer())
  assert.equal(content.length, first.length + second.length)
  assert.equal(content.subarray(0, first.length)[0], 7)
  assert.equal(content.subarray(first.length).toString(), second.toString())
})

class S3ObjectStorageForTest extends S3ObjectStorage {
  constructor(config: { endpoint: string; bucket: string }) {
    const previous = { endpoint: process.env.CASEAXIS_S3_ENDPOINT, bucket: process.env.CASEAXIS_S3_BUCKET, access: process.env.CASEAXIS_S3_ACCESS_KEY_ID, secret: process.env.CASEAXIS_S3_SECRET_ACCESS_KEY }
    process.env.CASEAXIS_S3_ENDPOINT = config.endpoint
    process.env.CASEAXIS_S3_BUCKET = config.bucket
    process.env.CASEAXIS_S3_ACCESS_KEY_ID = 'S3RVER'
    process.env.CASEAXIS_S3_SECRET_ACCESS_KEY = 'S3RVER'
    super()
    process.env.CASEAXIS_S3_ENDPOINT = previous.endpoint
    process.env.CASEAXIS_S3_BUCKET = previous.bucket
    process.env.CASEAXIS_S3_ACCESS_KEY_ID = previous.access
    process.env.CASEAXIS_S3_SECRET_ACCESS_KEY = previous.secret
  }
}
