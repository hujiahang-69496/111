export type ApiMode = 'demo' | 'live'

export type ApiClientOptions = {
  baseUrl?: string
  mode?: ApiMode
  storage?: Storage
  onUnauthorized?: () => void
}

export class ApiError extends Error {
  readonly status: number
  readonly code?: string
  readonly details: Record<string, unknown>

  constructor(status: number, body: unknown) {
    const value = body && typeof body === 'object' ? body as Record<string, unknown> : {}
    super(typeof value.message === 'string' ? value.message : `API request failed (${status})`)
    this.name = 'ApiError'
    this.status = status
    this.code = typeof value.code === 'string' ? value.code : undefined
    this.details = value
  }
}

type TokenSet = { access_token: string; refresh_token: string; expires_in?: number }

const TOKEN_KEY = 'caseaxis.auth.tokens.v1'

function randomKey() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

export class CaseAxisApi {
  readonly mode: ApiMode
  readonly baseUrl: string
  private readonly storage?: Storage
  private readonly onUnauthorized?: () => void
  private refreshing?: Promise<boolean>

  constructor(options: ApiClientOptions = {}) {
    this.mode = options.mode ?? ((typeof process !== 'undefined' && process.env.NEXT_PUBLIC_CASEAXIS_API_MODE === 'live') ? 'live' : 'demo')
    this.baseUrl = (options.baseUrl ?? (typeof process !== 'undefined' ? process.env.NEXT_PUBLIC_CASEAXIS_API_URL : undefined) ?? 'http://127.0.0.1:4100').replace(/\/$/, '')
    this.storage = options.storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined)
    this.onUnauthorized = options.onUnauthorized
  }

  isLive() { return this.mode === 'live' }

  private readTokens(): TokenSet | undefined {
    try {
      const raw = this.storage?.getItem(TOKEN_KEY)
      if (!raw) return undefined
      const parsed = JSON.parse(raw) as TokenSet
      return parsed.access_token && parsed.refresh_token ? parsed : undefined
    } catch { return undefined }
  }

  private writeTokens(tokens: TokenSet) {
    try { this.storage?.setItem(TOKEN_KEY, JSON.stringify(tokens)) } catch {}
  }

  clearTokens() {
    try { this.storage?.removeItem(TOKEN_KEY) } catch {}
  }

  async login(email: string, password: string) {
    const tokens = await this.request<TokenSet>('/v1/auth/login', { method: 'POST', body: { email, password }, skipAuth: true })
    this.writeTokens(tokens)
    return tokens
  }

  async logout() {
    const tokens = this.readTokens()
    if (tokens) {
      try { await this.request('/v1/auth/logout', { method: 'POST', body: { refresh_token: tokens.refresh_token } }) } catch {}
    }
    this.clearTokens()
  }

  async request<T>(path: string, options: { method?: string; body?: unknown; headers?: Record<string, string>; ifMatch?: number; idempotencyKey?: string; skipAuth?: boolean; signal?: AbortSignal } = {}): Promise<T> {
    const headers = new Headers(options.headers)
    headers.set('Accept', 'application/json')
    if (options.body !== undefined) headers.set('Content-Type', 'application/json')
    if (options.ifMatch !== undefined) headers.set('If-Match', `"${options.ifMatch}"`)
    if (options.method && ['POST', 'PUT', 'PATCH'].includes(options.method.toUpperCase()) && !headers.has('Idempotency-Key')) headers.set('Idempotency-Key', options.idempotencyKey ?? randomKey())
    const tokens = options.skipAuth ? undefined : this.readTokens()
    if (tokens?.access_token) headers.set('Authorization', `Bearer ${tokens.access_token}`)
    const response = await fetch(`${this.baseUrl}${path}`, { method: options.method ?? 'GET', headers, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: options.signal })
    if (response.status === 401 && !options.skipAuth && tokens?.refresh_token && !path.startsWith('/v1/auth/')) {
      const refreshed = await this.refresh()
      if (refreshed) return this.request<T>(path, { ...options, headers: Object.fromEntries(headers.entries()) })
      this.clearTokens()
      this.onUnauthorized?.()
    }
    const contentType = response.headers.get('content-type') ?? ''
    const body = response.status === 204 ? undefined : (contentType.includes('application/json') ? await response.json() : await response.text())
    if (!response.ok) throw new ApiError(response.status, body)
    return body as T
  }

  private async refresh() {
    if (this.refreshing) return this.refreshing
    const tokens = this.readTokens()
    if (!tokens?.refresh_token) return false
    this.refreshing = this.request<TokenSet>('/v1/auth/refresh', { method: 'POST', body: { refresh_token: tokens.refresh_token }, skipAuth: true })
      .then(next => { this.writeTokens(next); return true })
      .catch(() => false)
      .finally(() => { this.refreshing = undefined })
    return this.refreshing
  }

  async pollJob<T extends { status: string }>(jobPath: string, options: { intervalMs?: number; timeoutMs?: number; signal?: AbortSignal } = {}) {
    const intervalMs = options.intervalMs ?? 1000
    const timeoutAt = Date.now() + (options.timeoutMs ?? 120_000)
    while (Date.now() < timeoutAt) {
      let job: T
      try {
        job = await this.request<T>(jobPath, { signal: options.signal })
      } catch (error) {
        if (!(error instanceof ApiError) || error.status < 500) throw error
        await new Promise<void>((resolve, reject) => {
          const timer = setTimeout(resolve, intervalMs)
          options.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(options.signal?.reason ?? new DOMException('Aborted', 'AbortError')) }, { once: true })
        })
        continue
      }
      if (['SUCCEEDED', 'PARTIAL_SUCCESS', 'FAILED', 'CANCELLED'].includes(job.status)) return job
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, intervalMs)
        options.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(options.signal?.reason ?? new DOMException('Aborted', 'AbortError')) }, { once: true })
      })
    }
    throw new ApiError(408, { code: 'JOB_TIMEOUT', message: '异步任务等待超时' })
  }

  async createAgentGrant(caseId: string, payload: {
    agent_id?: string
    purpose: string
    source_ids: string[]
    allowed_tools?: string[]
    expires_in_seconds?: number
    sensitivity_max?: 'T1' | 'T2' | 'T3' | 'T4'
    budget_policy?: { max_tokens?: number; max_seconds?: number }
    tool_policies?: Record<string, unknown>
  }) {
    return this.request(`/v1/cases/${encodeURIComponent(caseId)}/agent-grants`, { method: 'POST', body: payload })
  }

  async listAgentGrants(caseId: string) {
    return this.request<{ items: Record<string, unknown>[] }>(`/v1/cases/${encodeURIComponent(caseId)}/agent-grants`)
  }

  async revokeAgentGrant(caseId: string, grantId: string) {
    return this.request(`/v1/cases/${encodeURIComponent(caseId)}/agent-grants/${encodeURIComponent(grantId)}/revoke`, { method: 'POST' })
  }

  async disposeFinding(caseId: string, findingId: string, disposition: 'ADOPTED' | 'DEFERRED' | 'NEEDS_MORE_EVIDENCE' | 'DISPUTED', note: string) {
    return this.request(`/v1/cases/${encodeURIComponent(caseId)}/findings/${encodeURIComponent(findingId)}/disposition`, {
      method: 'POST', body: { disposition, note },
    })
  }

  async verifyAuditChain(caseId: string) {
    return this.request<{ valid: boolean; checked: number; invalid_event?: { event_id: string; reason: string } }>(`/v1/cases/${encodeURIComponent(caseId)}/audit-events/verify`)
  }

  async createLegalReview(caseId: string, payload: { rule_package_id: string; source_policy: string; reasoning: string; note?: string; snapshot_id?: string }) {
    return this.request(`/v1/cases/${encodeURIComponent(caseId)}/legal-reviews`, { method: 'POST', body: payload })
  }

  async requestStrategyApproval(caseId: string, payload: { plan_key: string; note?: string; snapshot_id?: string }) {
    return this.request<{ approval_id: string }>(`/v1/cases/${encodeURIComponent(caseId)}/strategy-approvals`, { method: 'POST', body: payload })
  }

  async approveStrategy(caseId: string, approvalId: string, note: string) {
    return this.request(`/v1/cases/${encodeURIComponent(caseId)}/strategy-approvals/${encodeURIComponent(approvalId)}/approve`, { method: 'POST', body: { note } })
  }

  async createDocument(caseId: string, payload: { kind: 'EVIDENCE_INDEX'|'LEGAL_MEMO'|'CLIENT_LETTER'|'COURT_SUBMISSION'; title: string; content: string; snapshot_id?: string }) {
    return this.request<{ document_id: string }>(`/v1/cases/${encodeURIComponent(caseId)}/documents`, { method: 'POST', body: payload })
  }

  async issueConfirmation(caseId: string, action: 'DOCUMENT_PUBLISH'|'DOCUMENT_REVOKE'|'EXTERNAL_SHARE'|'DELETE'|'PERMISSION_CHANGE', resourceId: string) {
    return this.request<{ confirmation_token: string }>(`/v1/cases/${encodeURIComponent(caseId)}/confirmations`, { method: 'POST', body: { action, resource_id: resourceId } })
  }

  async startMining(caseId: string, payload: { purpose: string; grant_id?: string; source_ids?: string[]; issue_id?: string; mode?: 'FULL_CASE' | 'ISSUE' | 'SOURCE_SET'; budget_policy?: { max_tokens?: number; max_seconds?: number } }) {
    return this.request<{ run_id: string; job_id: string; status_url: string }>(`/v1/cases/${encodeURIComponent(caseId)}/mining-runs`, { method: 'POST', body: payload })
  }

  async streamWorkbench(options: { cursor?: string; signal?: AbortSignal; onActivity?: (event: Record<string, unknown>) => void; onCursor?: (cursor: string) => void; onStatus?: (status: 'connected' | 'closed') => void } = {}) {
    const tokens = this.readTokens()
    const headers = new Headers({ Accept: 'text/event-stream' })
    if (tokens?.access_token) headers.set('Authorization', `Bearer ${tokens.access_token}`)
    const query = options.cursor ? `?cursor=${encodeURIComponent(options.cursor)}` : ''
    const response = await fetch(`${this.baseUrl}/v1/workbench/stream${query}`, { headers, signal: options.signal })
    if (!response.ok || !response.body) throw new ApiError(response.status, { code: 'SSE_CONNECT_FAILED', message: '工作台事件流连接失败' })
    options.onStatus?.('connected')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    try {
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        buffer += decoder.decode(chunk.value, { stream: true })
        const packets = buffer.split('\n\n')
        buffer = packets.pop() ?? ''
        for (const packet of packets) {
          const lines = packet.split('\n')
          const eventName = lines.find(line => line.startsWith('event:'))?.slice(6).trim()
          const dataLine = lines.find(line => line.startsWith('data:'))?.slice(5).trim()
          if (!dataLine) continue
          try {
            const data = JSON.parse(dataLine) as Record<string, unknown>
            if (typeof data.cursor === 'string') options.onCursor?.(data.cursor)
            if (eventName === 'activity') options.onActivity?.(data)
          } catch {}
        }
      }
    } finally { reader.releaseLock(); options.onStatus?.('closed') }
  }
}

export const caseAxisApi = new CaseAxisApi()
