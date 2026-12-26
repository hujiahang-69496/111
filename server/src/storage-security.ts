import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

export interface EncryptionEnvelope {
  ciphertext: Buffer
  iv: string
  tag: string
  keyId: string
  algorithm: 'AES-256-GCM'
}

export interface KeyProvider {
  currentKeyId(tenantId?: string): string
  keyFor(keyId: string, tenantId?: string): Buffer
  rotate(keyId: string, secret: string): void
}

function configuredKeyRing() {
  const raw = process.env.CASEAXIS_DATA_KEYS_JSON
  if (!raw) return {} as Record<string, string>
  try {
    const value = JSON.parse(raw) as Record<string, string>
    return Object.fromEntries(Object.entries(value).filter(([key, secret]) => key && typeof secret === 'string' && secret.length >= 16))
  } catch {
    throw new Error('CASEAXIS_DATA_KEYS_JSON must be valid JSON object')
  }
}

class EnvironmentKeyProvider implements KeyProvider {
  private readonly keys = configuredKeyRing()

  currentKeyId() {
    return process.env.CASEAXIS_ACTIVE_DATA_KEY_ID ?? process.env.CASEAXIS_KMS_KEY_ID ?? 'local-dev-key'
  }

  keyFor(keyId: string) {
    const configured = process.env.CASEAXIS_DATA_KEY
    const fallback = process.env.NODE_ENV === 'production' ? undefined : 'caseaxis-dev-data-key-change-me'
    const secret = this.keys[keyId] ?? (keyId === this.currentKeyId() ? configured ?? fallback : undefined)
    if (!secret) throw new Error(`encryption key ${keyId} is not configured`)
    return createHash('sha256').update(secret).digest()
  }

  rotate(keyId: string, secret: string) {
    if (!keyId || secret.length < 16) throw new Error('rotated encryption key must have an id and at least 16 characters')
    this.keys[keyId] = secret
  }
}

export const keyProvider: KeyProvider = new EnvironmentKeyProvider()

export function assertProductionDataKeyConfigured() {
  if (process.env.NODE_ENV !== 'production') return
  const activeKeyId = process.env.CASEAXIS_ACTIVE_DATA_KEY_ID ?? process.env.CASEAXIS_KMS_KEY_ID ?? 'local-dev-key'
  const directKey = process.env.CASEAXIS_DATA_KEY
  if (directKey && directKey.length >= 16) return
  const raw = process.env.CASEAXIS_DATA_KEYS_JSON
  if (raw) {
    try {
      const ring = JSON.parse(raw) as Record<string, unknown>
      const value = ring[activeKeyId]
      if (typeof value === 'string' && value.length >= 16) return
    } catch {
      throw new Error('CASEAXIS_DATA_KEYS_JSON must be valid JSON object')
    }
  }
  throw new Error('CASEAXIS_DATA_KEY or CASEAXIS_DATA_KEYS_JSON active key must be configured in production')
}

export function tenantObjectKey(tenantId: string, caseId: string, sourceId: string) {
  return `tenants/${tenantId}/cases/${caseId}/sources/${sourceId}`
}

export function activeEncryptionKeyId(tenantId?: string) {
  return keyProvider.currentKeyId(tenantId)
}

export function encryptBytes(input: Uint8Array, options: { tenantId?: string; keyId?: string } = {}): EncryptionEnvelope {
  const keyId = options.keyId ?? keyProvider.currentKeyId(options.tenantId)
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyProvider.keyFor(keyId, options.tenantId), iv)
  const ciphertext = Buffer.concat([cipher.update(input), cipher.final()])
  return { ciphertext, iv: iv.toString('base64url'), tag: cipher.getAuthTag().toString('base64url'), keyId, algorithm: 'AES-256-GCM' }
}

export function decryptBytes(input: Uint8Array, iv: string, tag: string, keyId?: string, tenantId?: string) {
  const resolvedKeyId = keyId ?? keyProvider.currentKeyId(tenantId)
  const decipher = createDecipheriv('aes-256-gcm', keyProvider.keyFor(resolvedKeyId, tenantId), Buffer.from(iv, 'base64url'))
  decipher.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([decipher.update(input), decipher.final()])
}
