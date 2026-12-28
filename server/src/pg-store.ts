import { readFile, readdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Pool, type PoolClient } from 'pg'
import { MemoryStore } from './store'
import type {
  AgentGrant, AuditEvent, CaseRecord, FactRecord, FindingRecord, IdempotencyRecord, Issue, JobRecord,
  Objective, OutboxEvent, Party, RefreshSession, Representation, RiskRecord, SourceRecord, TaskRecord,
  UploadSession, User, LegalReviewRecord, StrategyApprovalRecord, DocumentRecord, ConfirmationTokenRecord, Department, ClientSubmission,
} from './types'

type Row = Record<string, unknown>

const json = (value: unknown) => JSON.stringify(value ?? [])
const parseJson = <T>(value: unknown, fallback: T): T => {
  if (value === null || value === undefined) return fallback
  if (typeof value === 'string') return JSON.parse(value) as T
  return value as T
}
const ts = (value: unknown) => value instanceof Date ? value.toISOString() : String(value)
const iso = (value: number | string | Date | undefined) => value === undefined || value === null ? null : value instanceof Date ? value.toISOString() : typeof value === 'number' ? new Date(value).toISOString() : value
const epoch = (value: unknown) => value ? Date.parse(String(value)) : 0
const str = (value: unknown) => value === null || value === undefined ? undefined : value instanceof Date ? value.toISOString() : String(value)

const defaultUrl = 'postgres://caseaxis:caseaxis@127.0.0.1:54329/caseaxis'

export interface PgStoreOptions {
  connectionString?: string
  migrationConnectionString?: string
  seedIfEmpty?: boolean
  migrationDir?: string
}

/**
 * PostgreSQL 事实源仓储。
 * 内存集合作为请求内工作集；每个写请求在串行化事务中落库，
 * 业务数据、审计事件与 outbox 在同一事务提交，失败时内存与数据库一并回滚。
 */
export class PgStore extends MemoryStore {
  readonly pool: Pool
  private readonly options: PgStoreOptions
  private mutex: Promise<void> = Promise.resolve()
  private active?: { client: PoolClient; snapshot: StateSnapshot; release: () => void; tenantId: string }
  private closed = false

  private constructor(options: PgStoreOptions) {
    super()
    this.options = options
    this.pool = new Pool({
      connectionString: options.connectionString ?? process.env.CASEAXIS_DATABASE_URL ?? defaultUrl,
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      maxUses: 50,
    })
    // 空闲连接被服务端断开时 pg-pool 会以 'error' 事件广播；
    // 未监听会导致 Node 触发 unhandled 'error' 并直接退出进程。
    this.pool.on('error', (error: Error & { code?: string }) => {
      console.warn(`[pg] idle client disconnected (${error.code ?? 'unknown'}): ${error.message}`)
    })
  }

  static async open(options: PgStoreOptions = {}): Promise<PgStore> {
    if (process.env.NODE_ENV === 'production' && !options.connectionString && !process.env.CASEAXIS_DATABASE_URL) {
      throw new Error('CASEAXIS_DATABASE_URL must be set in production for the runtime database connection')
    }
    if (process.env.NODE_ENV === 'production' && !options.migrationConnectionString && !process.env.CASEAXIS_MIGRATION_DATABASE_URL) {
      throw new Error('CASEAXIS_MIGRATION_DATABASE_URL must be set in production so schema migrations do not run with the restricted runtime role')
    }
    const store = new PgStore(options)
    await store.migrate()
    await store.load()
    const role = await store.pool.query<{ rolsuper: boolean; rolbypassrls: boolean }>('SELECT r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user')
    if (process.env.NODE_ENV === 'production' && (role.rows[0]?.rolsuper || role.rows[0]?.rolbypassrls)) {
      await store.close()
      throw new Error('生产运行时数据库角色不得具备 SUPERUSER 或 BYPASSRLS，请使用 caseaxis_runtime')
    }
    return store
  }

  private async migrate() {
    const dir = this.options.migrationDir ?? resolve(dirname(fileURLToPath(import.meta.url)), '../migrations')
    const files = (await readdir(dir)).filter(f => f.endsWith('.sql')).sort()
    const migrationUrl = this.options.migrationConnectionString ?? process.env.CASEAXIS_MIGRATION_DATABASE_URL ?? this.options.connectionString ?? process.env.CASEAXIS_DATABASE_URL ?? defaultUrl
    const migrationPool = new Pool({ connectionString: migrationUrl, connectionTimeoutMillis: 10_000 })
    const client = await migrationPool.connect()
    try {
      await client.query("SELECT set_config('app.current_tenant_id', '__system__', false)")
      await client.query(`
        CREATE TABLE IF NOT EXISTS caseaxis_schema_migrations (
          version text PRIMARY KEY,
          applied_at timestamptz NOT NULL DEFAULT now()
        )
      `)
      const applied = new Set((await client.query<{ version: string }>('SELECT version FROM caseaxis_schema_migrations')).rows.map(row => row.version))
      for (const file of files) {
        if (applied.has(file)) continue
        const sql = await readFile(resolve(dir, file), 'utf8')
        await client.query('BEGIN')
        try {
          await client.query(sql)
          await client.query('INSERT INTO caseaxis_schema_migrations (version) VALUES ($1)', [file])
          await client.query('COMMIT')
        } catch (error) {
          await client.query('ROLLBACK').catch(() => {})
          throw new Error(`数据库迁移 ${file} 失败: ${error instanceof Error ? error.message : String(error)}`)
        }
      }
    } finally {
      client.release()
      await migrationPool.end()
    }
  }

  private async load() {
    const client = await this.pool.connect()
    try {
      await client.query("SELECT set_config('app.current_tenant_id', '__system__', false)")
      const q = async <T extends Row>(sql: string) => (await client.query<T>(sql)).rows
      const queries = [
        'SELECT * FROM users', 'SELECT * FROM departments', 'SELECT * FROM client_submissions', 'SELECT * FROM cases', 'SELECT * FROM parties', 'SELECT * FROM representations',
        'SELECT * FROM objectives', 'SELECT * FROM issues', 'SELECT * FROM sources', 'SELECT * FROM upload_sessions',
        'SELECT * FROM upload_parts', 'SELECT * FROM facts', 'SELECT * FROM fact_sources', 'SELECT * FROM risks',
        'SELECT * FROM tasks', 'SELECT * FROM jobs', 'SELECT * FROM findings', 'SELECT * FROM agent_grants', 'SELECT * FROM legal_reviews', 'SELECT * FROM strategy_approvals', 'SELECT * FROM documents', 'SELECT * FROM confirmation_tokens',
        'SELECT * FROM audit_events ORDER BY occurred_at, id', 'SELECT * FROM outbox_events ORDER BY created_at, id',
        'SELECT * FROM idempotency_records', 'SELECT * FROM refresh_sessions', 'SELECT * FROM login_attempts',
        'SELECT * FROM notifications_read',
      ]
      const rows: Row[][] = []
      for (const sql of queries) rows.push(await q(sql))
      const [users, departments, clientSubmissions, cases, parties, representations, objectives, issues, sources, uploads, uploadParts, facts, factSources, risks, tasks, jobs, findings, grants, legalReviews, strategyApprovals, documents, confirmations, audits, outbox, idempotency, refreshSessions, loginAttempts, notifications] = rows

      this.clearAll()
      for (const r of users) this.users.set(str(r.id)!, { id: str(r.id)!, tenantId: str(r.tenant_id)!, name: str(r.name)!, email: str(r.email)!, passwordHash: str(r.password_hash)!, role: r.role as User['role'], team: str(r.team)!, departmentId: str(r.department_id), clientCaseIds: parseJson<string[]>(r.client_case_ids, []), active: Boolean(r.active) })
      for (const r of departments) this.departments.set(str(r.id)!, { id: str(r.id)!, tenantId: str(r.tenant_id)!, name: str(r.name)!, active: Boolean(r.active), createdAt: ts(r.created_at) })
      for (const r of clientSubmissions) this.clientSubmissions.set(str(r.id)!, { id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, submittedBy: str(r.submitted_by)!, title: str(r.title)!, description: str(r.description)!, status: r.status as ClientSubmission['status'], createdAt: ts(r.created_at), updatedAt: ts(r.updated_at) })
      for (const r of parties) this.parties.set(str(r.id)!, { id: str(r.id)!, tenantId: str(r.tenant_id)!, displayName: str(r.display_name)!, partyType: r.party_type as Party['partyType'], createdAt: ts(r.created_at) })
      for (const r of representations) this.representations.set(str(r.id)!, { id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, partyId: str(r.party_id)!, litigationRole: str(r.litigation_role)!, authorizationScope: str(r.authorization_scope)!, effectiveFrom: ts(r.effective_from), effectiveTo: str(r.effective_to), confirmedBy: str(r.confirmed_by), confirmedAt: str(r.confirmed_at), version: Number(r.version) })
      for (const r of objectives) this.objectives.set(str(r.id)!, { id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, goal: str(r.goal)!, goalType: str(r.goal_type)!, constraintType: str(r.constraint_type), issueIds: parseJson<string[]>(r.issue_ids, []), version: Number(r.version) })
      for (const r of issues) this.issues.set(str(r.id)!, { id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, title: str(r.title)!, position: Number(r.position) })
      for (const r of cases) this.cases.set(str(r.id)!, {
        id: str(r.id)!, tenantId: str(r.tenant_id)!, serial: str(r.serial)!, title: str(r.title)!, cause: str(r.cause)!,
        procedureStage: str(r.procedure_stage)!, source: str(r.source), externalRef: str(r.external_ref),
        state: r.lifecycle_state as CaseRecord['state'], ownerId: str(r.owner_id)!, memberIds: parseJson<string[]>(r.member_ids, []),
        clientPartyId: str(r.client_party_id), opponentPartyId: str(r.opponent_party_id), role: str(r.role),
        goal: str(r.goal), goalType: str(r.goal_type), authorizationScope: str(r.authorization_scope),
        issueIds: parseJson<string[]>(r.issue_ids, []), version: Number(r.version), snapshotId: str(r.snapshot_id)!,
        snapshotVersion: Number(r.snapshot_version), createdAt: ts(r.created_at), updatedAt: ts(r.updated_at),
        closedAt: str(r.closed_at), outcomes: str(r.outcomes), memo: str(r.memo), summary: str(r.summary),
      })
      for (const r of sources) this.sources.set(str(r.id)!, {
        id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, originalFilename: str(r.original_filename)!,
        sha256: str(r.sha256), bytes: Number(r.bytes), sourceType: str(r.source_type)! as SourceRecord['sourceType'], submitterId: str(r.submitter_id)!,
        category: str(r.category), formedAt: str(r.formed_at), carrier: str(r.carrier), locatorSummary: str(r.locator_summary),
        quote: str(r.quote), parseStatus: r.parse_status as SourceRecord['parseStatus'], reviewStatus: r.review_status as SourceRecord['reviewStatus'],
        securityStatus: r.security_status as SourceRecord['securityStatus'], version: Number(r.version),
        previousVersionId: str(r.previous_version_id), supersededBy: str(r.superseded_by), correctionText: str(r.correction_text),
        correctionLocator: str(r.correction_locator), reviewReason: str(r.review_reason), objectKey: str(r.object_key), encryptionKeyId: str(r.encryption_key_id), sensitivity: (str(r.sensitivity) ?? 'T2') as SourceRecord['sensitivity'], externalShareDisabled: r.external_share_disabled !== false, createdAt: ts(r.created_at), updatedAt: ts(r.updated_at),
      })
      const partsByUpload = new Map<string, Map<number, { bytes: number; sha256: string; etag?: string }>>()
      for (const r of uploadParts) {
        const uploadId = str(r.upload_id)!
        if (!partsByUpload.has(uploadId)) partsByUpload.set(uploadId, new Map())
        partsByUpload.get(uploadId)!.set(Number(r.part_no), { bytes: Number(r.bytes), sha256: str(r.sha256)!, etag: str(r.etag) })
      }
      for (const r of uploads) this.uploads.set(str(r.id)!, {
        id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, sourceId: str(r.source_id)!,
        filename: str(r.filename)!, expectedBytes: Number(r.expected_bytes), partSize: Number(r.part_size),
        status: r.status as UploadSession['status'], parts: partsByUpload.get(str(r.id)!) ?? new Map(), storageUploadId: str(r.storage_upload_id),
        expiresAt: ts(r.expires_at), createdAt: ts(r.created_at),
      })
      for (const r of facts) this.facts.set(str(r.id)!, {
        id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, title: str(r.title)!,
        when: str(r.event_time), note: str(r.note), sourceIds: parseJson<string[]>(r.source_ids, []),
        contrarySourceIds: parseJson<string[]>(r.contrary_source_ids, []), review: r.review_status as FactRecord['review'],
        support: r.support_status as FactRecord['support'], version: Number(r.version),
      })
      for (const r of factSources) {
        const fact = this.facts.get(str(r.fact_id)!)
        if (fact && r.relation === 'SUPPORT' && !fact.sourceIds.includes(str(r.source_id)!)) fact.sourceIds.push(str(r.source_id)!)
        if (fact && r.relation === 'CONTRARY' && !fact.contrarySourceIds.includes(str(r.source_id)!)) fact.contrarySourceIds.push(str(r.source_id)!)
      }
      for (const r of risks) this.risks.set(str(r.id)!, {
        id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, title: str(r.title)!,
        level: r.level as RiskRecord['level'], category: str(r.category)!, sourceIds: parseJson<string[]>(r.source_ids, []),
        detail: str(r.detail)!, advice: str(r.advice), acknowledged: Boolean(r.acknowledged), version: Number(r.version),
      })
      for (const r of tasks) this.tasks.set(str(r.id)!, {
        id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, title: str(r.title)!, type: str(r.type)!,
        ownerId: str(r.owner_id)!, reviewerId: str(r.reviewer_id), dueAt: str(r.due_at), dueBasis: str(r.due_basis),
        reason: str(r.reason)!, deliverableStandard: str(r.deliverable_standard)!, priority: r.priority as TaskRecord['priority'],
        status: r.status as TaskRecord['status'], sourceIds: parseJson<string[]>(r.source_ids, []), issueId: str(r.issue_id),
        result: str(r.result), version: Number(r.version), history: parseJson<TaskRecord['history']>(r.history, []),
      })
      for (const r of jobs) this.jobs.set(str(r.id)!, {
        id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id), kind: str(r.kind)!,
        status: r.status as JobRecord['status'], attempts: Number(r.attempts), maxAttempts: Number(r.max_attempts),
        leaseUntil: str(r.lease_until), lastError: str(r.last_error), payload: parseJson<Record<string, unknown>>(r.payload, {}),
        createdAt: ts(r.created_at), updatedAt: ts(r.updated_at),
      })
      for (const r of findings) this.findings.set(str(r.id)!, {
        id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, runId: str(r.run_id)!,
        category: r.category as FindingRecord['category'], title: str(r.title)!, reasoningSummary: str(r.reasoning_summary)!,
        sourceIds: parseJson<string[]>(r.source_ids, []), factIds: parseJson<string[]>(r.fact_ids, []),
        reviewStatus: r.review_status as FindingRecord['reviewStatus'], snapshotId: str(r.snapshot_id)!, createdAt: ts(r.created_at),
      })
      for (const r of grants) this.grants.set(str(r.id)!, {
        id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, grantedBy: str(r.granted_by)!,
        agentId: str(r.agent_id) ?? 'mock-agent', status: (str(r.status) ?? 'ACTIVE') as AgentGrant['status'],
        purpose: str(r.purpose)!, allowedSourceIds: parseJson<string[]>(r.allowed_source_ids, []),
        allowedTools: parseJson<string[]>(r.allowed_tools, []), toolPolicies: parseJson<Record<string, unknown>>(r.tool_policies, {}),
        sensitivityMax: (str(r.sensitivity_max) ?? 'T2') as AgentGrant['sensitivityMax'],
        maxTokens: r.max_tokens == null ? undefined : Number(r.max_tokens), usedTokens: Number(r.used_tokens ?? 0), maxSeconds: r.max_seconds == null ? undefined : Number(r.max_seconds),
        runId: str(r.run_id), expiresAt: ts(r.expires_at), revokedAt: str(r.revoked_at), lastCheckedAt: str(r.last_checked_at), createdAt: ts(r.created_at),
      })
      for (const r of legalReviews) this.legalReviews.set(str(r.id)!, {
        id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, reviewerId: str(r.reviewer_id)!, snapshotId: str(r.snapshot_id)!,
        status: r.status as LegalReviewRecord['status'], rulePackageId: str(r.rule_package_id)!, sourcePolicy: str(r.source_policy)!, reasoning: str(r.reasoning)!, note: str(r.note), version: Number(r.version), createdAt: ts(r.created_at), updatedAt: ts(r.updated_at),
      })
      for (const r of strategyApprovals) this.strategyApprovals.set(str(r.id)!, {
        id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, planKey: str(r.plan_key)!, snapshotId: str(r.snapshot_id)!,
        status: r.status as StrategyApprovalRecord['status'], requestedBy: str(r.requested_by)!, approvedBy: str(r.approved_by), note: str(r.note), version: Number(r.version), createdAt: ts(r.created_at), updatedAt: ts(r.updated_at),
      })
      for (const r of documents) this.documents.set(str(r.id)!, {
        id: str(r.id)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, kind: r.kind as DocumentRecord['kind'], title: str(r.title)!, status: r.status as DocumentRecord['status'], snapshotId: str(r.snapshot_id)!, content: str(r.content)!, contentHash: str(r.content_hash)!, createdBy: str(r.created_by)!, publishedAt: str(r.published_at), version: Number(r.version), createdAt: ts(r.created_at), updatedAt: ts(r.updated_at),
      })
      for (const r of confirmations) this.confirmations.set(str(r.token)!, {
        token: str(r.token)!, tenantId: str(r.tenant_id)!, caseId: str(r.case_id)!, userId: str(r.user_id)!, action: str(r.action)!, resourceId: str(r.resource_id)!, expiresAt: ts(r.expires_at), usedAt: str(r.used_at), createdAt: ts(r.created_at),
      })
      for (const r of audits) this.audits.push({
        id: str(r.id)!, tenantId: str(r.tenant_id)!, actorId: str(r.actor_id)!, caseId: str(r.case_id),
        resourceType: str(r.resource_type)!, resourceId: str(r.resource_id), resourceVersion: r.resource_version === null ? undefined : Number(r.resource_version),
        action: str(r.action)!, reason: str(r.reason), requestId: str(r.request_id)!, traceId: str(r.trace_id)!,
        occurredAt: ts(r.occurred_at), beforeHash: str(r.before_hash), afterHash: str(r.after_hash), previousHash: str(r.previous_hash), chainHash: str(r.chain_hash),
      })
      for (const r of outbox) this.outbox.push({
        id: str(r.id)!, tenantId: str(r.tenant_id)!, topic: str(r.topic)!, aggregateType: str(r.aggregate_type)!,
        aggregateId: str(r.aggregate_id)!, payload: parseJson<Record<string, unknown>>(r.payload, {}),
        createdAt: ts(r.created_at), publishedAt: str(r.published_at),
      })
      for (const r of idempotency) this.idempotency.set(str(r.key)!, {
        key: str(r.key)!, tenantId: str(r.tenant_id)!, userId: str(r.user_id)!, route: str(r.route)!,
        requestHash: str(r.request_hash)!, statusCode: Number(r.status_code), response: parseJson(r.response, null),
        expiresAt: epoch(r.expires_at),
      })
      for (const r of refreshSessions) this.refreshSessions.set(str(r.token_hash)!, {
        tokenHash: str(r.token_hash)!, userId: str(r.user_id)!, tenantId: str(r.tenant_id)!,
        expiresAt: epoch(r.expires_at), used: r.used_at !== null, createdAt: ts(r.created_at),
      })
      for (const r of loginAttempts) this.loginAttempts.set(str(r.attempt_key)!, { count: Number(r.count), windowStartedAt: Number(r.window_started_at) })
      for (const r of notifications) this.notificationsRead.add(`${str(r.tenant_id)}:${str(r.user_id)}:${str(r.notification_id)}`)

      if (this.users.size === 0 && this.options.seedIfEmpty !== false) {
        this.seed()
        await this.flushAll(client)
      }
    } finally {
      client.release()
    }
  }

  /**
   * Refresh the in-process working set from PostgreSQL.
   *
   * The API and worker run in separate processes. The worker must reload
   * committed jobs before claiming them, otherwise it only sees the snapshot
   * that existed when it started.
   */
  async reload() {
    const previous = this.mutex
    let release!: () => void
    this.mutex = new Promise<void>(resolve => { release = resolve })
    await previous
    try {
      await this.load()
    } finally {
      release()
    }
  }

  private clearAll() {
    this.users.clear(); this.departments.clear(); this.clientSubmissions.clear(); this.parties.clear(); this.representations.clear(); this.objectives.clear()
    this.cases.clear(); this.sources.clear(); this.uploads.clear(); this.facts.clear(); this.risks.clear()
    this.tasks.clear(); this.jobs.clear(); this.issues.clear(); this.findings.clear(); this.grants.clear(); this.legalReviews.clear(); this.strategyApprovals.clear(); this.documents.clear(); this.confirmations.clear()
    this.audits.length = 0; this.outbox.length = 0; this.idempotency.clear(); this.notificationsRead.clear()
    this.refreshSessions.clear(); this.loginAttempts.clear()
  }

  private snapshot(): StateSnapshot {
    const clone = <V>(map: Map<string, V>) => new Map(structuredClone([...map.entries()]))
    return {
      users: clone(this.users), departments: clone(this.departments), clientSubmissions: clone(this.clientSubmissions), parties: clone(this.parties), representations: clone(this.representations),
      objectives: clone(this.objectives), cases: clone(this.cases), sources: clone(this.sources),
      uploads: clone(this.uploads), facts: clone(this.facts), risks: clone(this.risks), tasks: clone(this.tasks),
      jobs: clone(this.jobs), issues: clone(this.issues), findings: clone(this.findings), grants: clone(this.grants), legalReviews: clone(this.legalReviews), strategyApprovals: clone(this.strategyApprovals), documents: clone(this.documents), confirmations: clone(this.confirmations),
      audits: structuredClone(this.audits), outbox: structuredClone(this.outbox),
      idempotency: clone(this.idempotency), notificationsRead: new Set([...this.notificationsRead]),
      refreshSessions: clone(this.refreshSessions), loginAttempts: clone(this.loginAttempts),
    }
  }

  private restore(s: StateSnapshot) {
    this.clearAll()
    for (const [k, v] of s.users) this.users.set(k, v)
    for (const [k, v] of s.departments) this.departments.set(k, v)
    for (const [k, v] of s.clientSubmissions) this.clientSubmissions.set(k, v)
    for (const [k, v] of s.parties) this.parties.set(k, v)
    for (const [k, v] of s.representations) this.representations.set(k, v)
    for (const [k, v] of s.objectives) this.objectives.set(k, v)
    for (const [k, v] of s.cases) this.cases.set(k, v)
    for (const [k, v] of s.sources) this.sources.set(k, v)
    for (const [k, v] of s.uploads) this.uploads.set(k, v)
    for (const [k, v] of s.facts) this.facts.set(k, v)
    for (const [k, v] of s.risks) this.risks.set(k, v)
    for (const [k, v] of s.tasks) this.tasks.set(k, v)
    for (const [k, v] of s.jobs) this.jobs.set(k, v)
    for (const [k, v] of s.issues) this.issues.set(k, v)
    for (const [k, v] of s.findings) this.findings.set(k, v)
    for (const [k, v] of s.grants) this.grants.set(k, v)
    for (const [k, v] of s.legalReviews) this.legalReviews.set(k, v)
    for (const [k, v] of s.strategyApprovals) this.strategyApprovals.set(k, v)
    for (const [k, v] of s.documents) this.documents.set(k, v)
    for (const [k, v] of s.confirmations) this.confirmations.set(k, v)
    this.audits.push(...s.audits)
    this.outbox.push(...s.outbox)
    for (const [k, v] of s.idempotency) this.idempotency.set(k, v)
    for (const v of s.notificationsRead) this.notificationsRead.add(v)
    for (const [k, v] of s.refreshSessions) this.refreshSessions.set(k, v)
    for (const [k, v] of s.loginAttempts) this.loginAttempts.set(k, v)
  }

  hasActiveTransaction() { return this.active !== undefined }

  async beginRequest() {
    const previous = this.mutex
    let release!: () => void
    this.mutex = new Promise<void>(resolve => { release = resolve })
    await previous
    try {
      const client = await this.pool.connect()
      await client.query('BEGIN')
      await client.query("SELECT set_config('app.current_tenant_id', '__system__', true)")
      this.active = { client, snapshot: this.snapshot(), release, tenantId: '__system__' }
    } catch (error) {
      release()
      throw error
    }
  }

  async commitRequest(statusCode: number): Promise<void> {
    if (!this.active) return
    if (statusCode >= 400) return this.rollbackRequest()
    const { client } = this.active
    try {
      await this.flushAll(client)
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {})
      this.restore(this.active.snapshot)
      throw error
    } finally {
      client.release()
      this.active.release()
      this.active = undefined
    }
  }

  async rollbackRequest(): Promise<void> {
    if (!this.active) return
    const { client, snapshot, release } = this.active
    this.active = undefined
    try {
      await client.query('ROLLBACK')
      this.restore(snapshot)
    } finally {
      client.release()
      release()
    }
  }

  async withTransaction<T>(fn: () => T | Promise<T>): Promise<T> {
    await this.beginRequest()
    try {
      const result = await fn()
      await this.commitRequest(200)
      return result
    } catch (error) {
      await this.rollbackRequest()
      throw error
    }
  }

  private async flushAll(client: PoolClient) {
    const tenantId = this.active?.tenantId ?? '__system__'
    const isSystem = tenantId === '__system__'
    const scoped = <T extends { tenantId: string }>(values: Iterable<T>) => {
      const items = [...values]
      return isSystem ? items : items.filter(value => value.tenantId === tenantId)
    }
    const scopedCaseIds = new Set(scoped(this.cases.values()).map(record => record.id))
    const scopedFactIds = new Set(scoped(this.facts.values()).map(fact => fact.id))
    const scopedUploadIds = new Set(scoped(this.uploads.values()).map(upload => upload.id))
    const upsert = async (table: string, pk: string | string[], rows: Row[], appendOnly = false) => {
      if (!rows.length) return
      const keys = Object.keys(rows[0])
      const pks = Array.isArray(pk) ? pk : [pk]
      const cols = keys.map(k => `"${k}"`).join(', ')
      const placeholders = rows.map((_, i) => '(' + keys.map(k => `$${i * keys.length + keys.indexOf(k) + 1}`).join(', ') + ')').join(', ')
      const updates = keys.filter(k => !pks.includes(k))
      const conflict = appendOnly || updates.length === 0
        ? `ON CONFLICT (${pks.map(k => `"${k}"`).join(', ')}) DO NOTHING`
        : `ON CONFLICT (${pks.map(k => `"${k}"`).join(', ')}) DO UPDATE SET ${updates.map(k => `"${k}" = EXCLUDED."${k}"`).join(', ')}`
      const values = rows.flatMap(row => keys.map(k => row[k]))
      await client.query(`INSERT INTO ${table} (${cols}) VALUES ${placeholders} ${conflict}`, values)
    }
    const replaceChildren = async (table: string, ownerCol: string, ownerIds: string[], rows: Row[], pk: string[]) => {
      if (!ownerIds.length) return
      await client.query(`DELETE FROM ${table} WHERE ${ownerCol} = ANY($1::text[])`, [ownerIds])
      if (rows.length) await upsert(table, pk, rows)
    }

    await upsert('users', 'id', scoped(this.users.values()).map(u => ({ id: u.id, tenant_id: u.tenantId, name: u.name, email: u.email, password_hash: u.passwordHash, role: u.role, team: u.team, department_id: u.departmentId ?? null, client_case_ids: json(u.clientCaseIds ?? []), active: u.active })))
    await upsert('departments', 'id', scoped(this.departments.values()).map(d => ({ id: d.id, tenant_id: d.tenantId, name: d.name, active: d.active, created_at: d.createdAt })))
    await upsert('client_submissions', 'id', scoped(this.clientSubmissions.values()).map(s => ({ id: s.id, tenant_id: s.tenantId, case_id: s.caseId, submitted_by: s.submittedBy, title: s.title, description: s.description, status: s.status, created_at: s.createdAt, updated_at: s.updatedAt })))
    await upsert('parties', 'id', scoped(this.parties.values()).map(p => ({ id: p.id, tenant_id: p.tenantId, display_name: p.displayName, party_type: p.partyType, created_at: p.createdAt })))
    await upsert('cases', 'id', scoped(this.cases.values()).map(c => ({
      id: c.id, tenant_id: c.tenantId, serial: c.serial, title: c.title, cause: c.cause, procedure_stage: c.procedureStage,
      lifecycle_state: c.state, owner_id: c.ownerId, version: c.version, snapshot_id: c.snapshotId,
      snapshot_version: c.snapshotVersion, closed_at: iso(c.closedAt), outcomes: c.outcomes ?? null, memo: c.memo ?? null, summary: c.summary ?? null,
      created_at: c.createdAt, updated_at: c.updatedAt, member_ids: json(c.memberIds), issue_ids: json(c.issueIds),
      client_party_id: c.clientPartyId ?? null, opponent_party_id: c.opponentPartyId ?? null, role: c.role ?? null,
      goal: c.goal ?? null, goal_type: c.goalType ?? null, authorization_scope: c.authorizationScope ?? null,
    })))
    await replaceChildren('case_members', 'case_id', [...scopedCaseIds], scoped(this.cases.values()).flatMap(c => c.memberIds.map(user_id => ({ tenant_id: c.tenantId, case_id: c.id, user_id }))), ['case_id', 'user_id'])
    const partyLinks: Row[] = []
    for (const c of scoped(this.cases.values())) {
      if (c.clientPartyId) partyLinks.push({ tenant_id: c.tenantId, case_id: c.id, party_id: c.clientPartyId, relation: 'CLIENT' })
      if (c.opponentPartyId) partyLinks.push({ tenant_id: c.tenantId, case_id: c.id, party_id: c.opponentPartyId, relation: 'OPPONENT' })
    }
    await replaceChildren('case_parties', 'case_id', [...scopedCaseIds], partyLinks, ['case_id', 'party_id', 'relation'])
    await upsert('issues', 'id', scoped(this.issues.values()).map(i => ({ id: i.id, tenant_id: i.tenantId, case_id: i.caseId, title: i.title, position: i.position, version: 1 })))
    await upsert('objectives', 'id', scoped(this.objectives.values()).map(o => ({ id: o.id, tenant_id: o.tenantId, case_id: o.caseId, goal: o.goal, goal_type: o.goalType, constraint_type: o.constraintType ?? null, issue_ids: json(o.issueIds), version: o.version })))
    await upsert('representations', 'id', scoped(this.representations.values()).map(r => ({ id: r.id, tenant_id: r.tenantId, case_id: r.caseId, party_id: r.partyId, litigation_role: r.litigationRole, authorization_scope: r.authorizationScope, effective_from: r.effectiveFrom, effective_to: iso(r.effectiveTo), confirmed_by: r.confirmedBy ?? null, confirmed_at: iso(r.confirmedAt), version: r.version })))

    await upsert('sources', 'id', scoped(this.sources.values()).map(s => ({
      id: s.id, tenant_id: s.tenantId, case_id: s.caseId, original_filename: s.originalFilename, sha256: s.sha256 ?? null,
      bytes: s.bytes, source_type: s.sourceType, submitter_id: s.submitterId, category: s.category ?? null,
      formed_at: iso(s.formedAt), carrier: s.carrier ?? null, locator_summary: s.locatorSummary ?? null, quote: s.quote ?? null,
      parse_status: s.parseStatus, review_status: s.reviewStatus, security_status: s.securityStatus, version: s.version,
      previous_version_id: s.previousVersionId ?? null, superseded_by: s.supersededBy ?? null,
      correction_text: s.correctionText ?? null, correction_locator: s.correctionLocator ?? null, review_reason: s.reviewReason ?? null,
      object_key: s.objectKey ?? null, encryption_key_id: s.encryptionKeyId ?? null, sensitivity: s.sensitivity ?? 'T2', external_share_disabled: s.externalShareDisabled !== false,
      created_at: s.createdAt, updated_at: s.updatedAt,
    })))
    await upsert('upload_sessions', 'id', scoped(this.uploads.values()).map(u => ({ id: u.id, tenant_id: u.tenantId, case_id: u.caseId, source_id: u.sourceId, filename: u.filename, expected_bytes: u.expectedBytes, part_size: u.partSize, status: u.status, expires_at: u.expiresAt, created_at: u.createdAt, storage_upload_id: u.storageUploadId ?? null })))
    await replaceChildren('upload_parts', 'upload_id', [...scopedUploadIds], scoped(this.uploads.values()).flatMap(u => [...u.parts.entries()].map(([part_no, p]) => ({ upload_id: u.id, part_no, bytes: p.bytes, sha256: p.sha256, etag: p.etag ?? null }))), ['upload_id', 'part_no'])

    await upsert('facts', 'id', scoped(this.facts.values()).map(f => ({ id: f.id, tenant_id: f.tenantId, case_id: f.caseId, title: f.title, event_time: f.when ?? null, note: f.note ?? null, review_status: f.review, support_status: f.support, version: f.version, source_ids: json(f.sourceIds), contrary_source_ids: json(f.contrarySourceIds) })))
    await replaceChildren('fact_sources', 'fact_id', [...scopedFactIds], scoped(this.facts.values()).flatMap(f => [...f.sourceIds.map(source_id => ({ fact_id: f.id, source_id, relation: 'SUPPORT' })), ...f.contrarySourceIds.map(source_id => ({ fact_id: f.id, source_id, relation: 'CONTRARY' }))]), ['fact_id', 'source_id', 'relation'])
    await upsert('risks', 'id', scoped(this.risks.values()).map(r => ({ id: r.id, tenant_id: r.tenantId, case_id: r.caseId, title: r.title, level: r.level, category: r.category, source_ids: json(r.sourceIds), detail: r.detail, advice: r.advice ?? null, acknowledged: r.acknowledged, version: r.version })))
    await upsert('tasks', 'id', scoped(this.tasks.values()).map(t => ({ id: t.id, tenant_id: t.tenantId, case_id: t.caseId, title: t.title, type: t.type, owner_id: t.ownerId, reviewer_id: t.reviewerId ?? null, due_at: iso(t.dueAt), due_basis: t.dueBasis ?? null, reason: t.reason, deliverable_standard: t.deliverableStandard, priority: t.priority, status: t.status, source_ids: json(t.sourceIds), issue_id: t.issueId ?? null, result: t.result ?? null, version: t.version, history: json(t.history) })))
    await upsert('jobs', 'id', scoped(this.jobs.values()).map(j => ({ id: j.id, tenant_id: j.tenantId, case_id: j.caseId ?? null, kind: j.kind, status: j.status, attempts: j.attempts, max_attempts: j.maxAttempts, lease_until: iso(j.leaseUntil), last_error: j.lastError ?? null, payload: json(j.payload), created_at: j.createdAt, updated_at: j.updatedAt })))
    await upsert('findings', 'id', scoped(this.findings.values()).map(f => ({ id: f.id, tenant_id: f.tenantId, case_id: f.caseId, run_id: f.runId, category: f.category, title: f.title, reasoning_summary: f.reasoningSummary, source_ids: json(f.sourceIds), fact_ids: json(f.factIds), review_status: f.reviewStatus, snapshot_id: f.snapshotId, created_at: f.createdAt })))
    await upsert('agent_grants', 'id', scoped(this.grants.values()).map(g => ({
      id: g.id, tenant_id: g.tenantId, case_id: g.caseId, agent_id: g.agentId, status: g.status, granted_by: g.grantedBy, purpose: g.purpose,
      allowed_source_ids: json(g.allowedSourceIds), allowed_tools: json(g.allowedTools), tool_policies: json(g.toolPolicies), sensitivity_max: g.sensitivityMax,
      max_tokens: g.maxTokens ?? null, used_tokens: g.usedTokens, max_seconds: g.maxSeconds ?? null, run_id: g.runId ?? null, expires_at: g.expiresAt,
      revoked_at: iso(g.revokedAt), last_checked_at: iso(g.lastCheckedAt), created_at: g.createdAt,
    })))
    await upsert('legal_reviews', 'id', scoped(this.legalReviews.values()).map(r => ({ id: r.id, tenant_id: r.tenantId, case_id: r.caseId, reviewer_id: r.reviewerId, snapshot_id: r.snapshotId, status: r.status, rule_package_id: r.rulePackageId, source_policy: r.sourcePolicy, reasoning: r.reasoning, note: r.note ?? null, version: r.version, created_at: r.createdAt, updated_at: r.updatedAt })))
    await upsert('strategy_approvals', 'id', scoped(this.strategyApprovals.values()).map(r => ({ id: r.id, tenant_id: r.tenantId, case_id: r.caseId, plan_key: r.planKey, snapshot_id: r.snapshotId, status: r.status, requested_by: r.requestedBy, approved_by: r.approvedBy ?? null, note: r.note ?? null, version: r.version, created_at: r.createdAt, updated_at: r.updatedAt })))
    await upsert('documents', 'id', scoped(this.documents.values()).map(d => ({ id: d.id, tenant_id: d.tenantId, case_id: d.caseId, kind: d.kind, title: d.title, status: d.status, snapshot_id: d.snapshotId, content: d.content, content_hash: d.contentHash, created_by: d.createdBy, published_at: iso(d.publishedAt), version: d.version, created_at: d.createdAt, updated_at: d.updatedAt })))
    await upsert('confirmation_tokens', 'token', scoped(this.confirmations.values()).map(c => ({ token: c.token, tenant_id: c.tenantId, case_id: c.caseId, user_id: c.userId, action: c.action, resource_id: c.resourceId, expires_at: c.expiresAt, used_at: iso(c.usedAt), created_at: c.createdAt })))

    await upsert('audit_events', 'id', (isSystem ? this.audits : this.audits.filter(a => a.tenantId === tenantId)).map(a => ({ id: a.id, tenant_id: a.tenantId, actor_id: a.actorId, case_id: a.caseId ?? null, resource_type: a.resourceType, resource_id: a.resourceId ?? null, resource_version: a.resourceVersion ?? null, action: a.action, reason: a.reason ?? null, request_id: a.requestId, trace_id: a.traceId, occurred_at: a.occurredAt, before_hash: a.beforeHash ?? null, after_hash: a.afterHash ?? null, previous_hash: a.previousHash ?? null, chain_hash: a.chainHash ?? null })), true)
    await upsert('outbox_events', 'id', (isSystem ? this.outbox : this.outbox.filter(o => o.tenantId === tenantId)).map(o => ({ id: o.id, tenant_id: o.tenantId, topic: o.topic, aggregate_type: o.aggregateType, aggregate_id: o.aggregateId, payload: json(o.payload), created_at: o.createdAt, published_at: iso(o.publishedAt) })), true)
    await upsert('idempotency_records', 'key', scoped(this.idempotency.values()).map(r => ({ key: r.key, tenant_id: r.tenantId, user_id: r.userId, route: r.route, request_hash: r.requestHash, status_code: r.statusCode, response: json(r.response), expires_at: new Date(r.expiresAt).toISOString() })))
    await upsert('refresh_sessions', 'token_hash', scoped(this.refreshSessions.values()).map(s => ({ token_hash: s.tokenHash, tenant_id: s.tenantId, user_id: s.userId, expires_at: new Date(s.expiresAt).toISOString(), used_at: s.used ? new Date().toISOString() : null, created_at: s.createdAt })), true)
    await upsert('login_attempts', 'attempt_key', [...this.loginAttempts.entries()].map(([attempt_key, a]) => ({ attempt_key, count: a.count, window_started_at: a.windowStartedAt })))
    if (this.notificationsRead.size) {
      const rows = [...this.notificationsRead].filter(value => isSystem || value.startsWith(`${tenantId}:`)).map(value => {
        const [tenant_id, user_id, ...rest] = value.split(':')
        return { tenant_id, user_id, notification_id: rest.join(':') }
      }).filter(row => row.tenant_id && row.user_id && row.notification_id)
      if (rows.length) await upsert('notifications_read', ['tenant_id', 'user_id', 'notification_id'], rows, true)
    }
  }

  async close() {
    if (this.closed) return
    this.closed = true
    await this.pool.end()
  }

  async ping() {
    await this.pool.query('SELECT 1')
    return true
  }

  async setTenantContext(tenantId: string) {
    if (this.active) {
      this.active.tenantId = tenantId
      await this.active.client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId])
    }
  }
}

type StateSnapshot = {
  users: Map<string, User>; departments: Map<string, Department>; clientSubmissions: Map<string, ClientSubmission>; parties: Map<string, Party>; representations: Map<string, Representation>
  objectives: Map<string, Objective>; cases: Map<string, CaseRecord>; sources: Map<string, SourceRecord>
  uploads: Map<string, UploadSession>; facts: Map<string, FactRecord>; risks: Map<string, RiskRecord>
  tasks: Map<string, TaskRecord>; jobs: Map<string, JobRecord>; issues: Map<string, Issue>
  findings: Map<string, FindingRecord>; grants: Map<string, AgentGrant>; legalReviews: Map<string, LegalReviewRecord>; strategyApprovals: Map<string, StrategyApprovalRecord>; documents: Map<string, DocumentRecord>; confirmations: Map<string, ConfirmationTokenRecord>; audits: AuditEvent[]
  outbox: OutboxEvent[]; idempotency: Map<string, IdempotencyRecord>; notificationsRead: Set<string>
  refreshSessions: Map<string, RefreshSession>; loginAttempts: Map<string, { count: number; windowStartedAt: number }>
}
