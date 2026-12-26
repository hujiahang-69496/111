import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import { activeEncryptionKeyId } from './storage-security'

export interface MultipartPart {
  partNumber: number
  etag: string
}

export interface ObjectStorage {
  readonly enabled: boolean
  createMultipart(key: string, contentType?: string): Promise<string>
  uploadPart(key: string, uploadId: string, partNumber: number, body: Uint8Array, sha256: string): Promise<string>
  completeMultipart(key: string, uploadId: string, parts: MultipartPart[]): Promise<void>
  abortMultipart(key: string, uploadId: string): Promise<void>
  signedDownload(key: string, expiresInSeconds?: number): Promise<string>
}

const configured = () => Boolean(process.env.CASEAXIS_S3_BUCKET)

export class S3ObjectStorage implements ObjectStorage {
  readonly enabled = true
  private readonly client: S3Client
  private readonly bucket: string

  constructor() {
    this.bucket = process.env.CASEAXIS_S3_BUCKET!
    this.client = new S3Client({
      region: process.env.CASEAXIS_S3_REGION ?? 'us-east-1',
      endpoint: process.env.CASEAXIS_S3_ENDPOINT || undefined,
      forcePathStyle: process.env.CASEAXIS_S3_FORCE_PATH_STYLE !== 'false',
      credentials: process.env.CASEAXIS_S3_ACCESS_KEY_ID
        ? { accessKeyId: process.env.CASEAXIS_S3_ACCESS_KEY_ID, secretAccessKey: process.env.CASEAXIS_S3_SECRET_ACCESS_KEY ?? '' }
        : undefined,
    })
  }

  private encryptionHeaders() {
    const kmsKey = process.env.CASEAXIS_S3_SSE_KMS_KEY_ID ?? (process.env.CASEAXIS_S3_SSE === 'aws:kms' ? activeEncryptionKeyId() : undefined)
    return kmsKey
      ? { ServerSideEncryption: 'aws:kms' as const, SSEKMSKeyId: kmsKey }
      : process.env.CASEAXIS_S3_SSE !== 'NONE'
        ? { ServerSideEncryption: 'AES256' as const }
        : {}
  }

  async createMultipart(key: string, contentType = 'application/octet-stream') {
    const result = await this.client.send(new CreateMultipartUploadCommand({ Bucket: this.bucket, Key: key, ContentType: contentType, ...this.encryptionHeaders() }))
    if (!result.UploadId) throw new Error('S3 did not return multipart upload id')
    return result.UploadId
  }

  async uploadPart(key: string, uploadId: string, partNumber: number, body: Uint8Array, sha256: string) {
    // 分片哈希在 API 层由服务端复算。S3 端再用 ETag 绑定具体分片，避免依赖兼容存储是否实现 checksum 扩展头。
    void sha256
    const result = await this.client.send(new UploadPartCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId, PartNumber: partNumber, Body: body }))
    if (!result.ETag) throw new Error('S3 did not return part ETag')
    return result.ETag
  }

  async completeMultipart(key: string, uploadId: string, parts: MultipartPart[]) {
    await this.client.send(new CompleteMultipartUploadCommand({
      Bucket: this.bucket,
      Key: key,
      UploadId: uploadId,
      MultipartUpload: { Parts: parts.sort((a, b) => a.partNumber - b.partNumber).map(part => ({ PartNumber: part.partNumber, ETag: part.etag })) },
    }))
  }

  async abortMultipart(key: string, uploadId: string) {
    await this.client.send(new AbortMultipartUploadCommand({ Bucket: this.bucket, Key: key, UploadId: uploadId }))
  }

  async signedDownload(key: string, expiresInSeconds = 300) {
    return getSignedUrl(this.client, new GetObjectCommand({ Bucket: this.bucket, Key: key }), { expiresIn: expiresInSeconds })
  }
}

class DisabledObjectStorage implements ObjectStorage {
  readonly enabled = false
  async createMultipart(_key: string, _contentType?: string): Promise<string> { throw new Error('Object storage is not configured') }
  async uploadPart(_key: string, _uploadId: string, _partNumber: number, _body: Uint8Array, _sha256: string): Promise<string> { throw new Error('Object storage is not configured') }
  async completeMultipart() { throw new Error('Object storage is not configured') }
  async abortMultipart() { return undefined }
  async signedDownload(_key: string, _expiresInSeconds?: number): Promise<string> { throw new Error('Object storage is not configured') }
}

export const objectStorage: ObjectStorage = configured() ? new S3ObjectStorage() : new DisabledObjectStorage()

export function storageEncryptionKeyId(tenantId?: string) {
  if (!configured()) return activeEncryptionKeyId(tenantId)
  if (process.env.CASEAXIS_S3_SSE === 'NONE') return activeEncryptionKeyId(tenantId)
  if (process.env.CASEAXIS_S3_SSE === 'aws:kms') return process.env.CASEAXIS_S3_SSE_KMS_KEY_ID ?? activeEncryptionKeyId(tenantId)
  return 's3-sse:aes256'
}
