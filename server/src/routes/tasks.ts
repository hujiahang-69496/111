import type { FastifyInstance } from 'fastify'
import { id, nowIso, cursorPage } from '../utils'
import { badRequest, conflict, notFound } from '../errors'
import { parse, assignmentSchema, createTaskSchema, taskTransitionSchema } from '../validation'
import { addAudit, addOutbox, auth, canAccessCase, ensureWritable, expectedVersion, getCase, touchCase } from '../context'
import { idempotencyKey, saveIdempotent, sendIdempotencyReplay } from '../idempotency'
import { ensureTaskTransition } from '../state'
import type { TaskRecord } from '../types'
import { MemoryStore } from '../store'

function taskView(store: MemoryStore, task: TaskRecord) {
  return {
    task_id: task.id, case_id: task.caseId, title: task.title, type: task.type, owner_id: task.ownerId, owner_name: store.users.get(task.ownerId)?.name,
    reviewer_id: task.reviewerId, due_at: task.dueAt, due_basis: task.dueBasis, reason: task.reason, deliverable_standard: task.deliverableStandard,
    priority: task.priority, status: task.status, source_ids: task.sourceIds, issue_id: task.issueId, result: task.result, version: task.version, history: task.history,
  }
}

export function registerTaskRoutes(app: FastifyInstance, store: MemoryStore) {
  app.get('/v1/tasks', async request => {
    const query = request.query as { cursor?: string; limit?: string; assignee?: string; case_id?: string; status?: string }
    const context = auth(request)
    const visibleCaseIds = new Set([...store.cases.values()]
      .filter(record => canAccessCase(store, request, record))
      .map(record => record.id))
    const all = [...store.tasks.values()]
      .filter(task => task.tenantId === context.tenantId && visibleCaseIds.has(task.caseId) && (query.assignee ? task.ownerId === query.assignee : true))
      .filter(task => query.case_id ? task.caseId === query.case_id : true)
      .filter(task => !query.status || task.status === query.status)
      .sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? ''))
    const page = cursorPage(all, query.cursor, Number(query.limit))
    return { items: page.items.map(task => taskView(store, task)), next_cursor: page.nextCursor, as_of: nowIso() }
  })

  app.post('/v1/cases/:caseId/tasks', async (request, reply) => {
    const { caseId } = request.params as { caseId: string }
    const record = getCase(store, request, caseId)
    ensureWritable(record)
    const body = parse(createTaskSchema, request.body)
    const context = auth(request)
    for (const memberId of [body.owner_id, body.reviewer_id].filter(Boolean) as string[]) {
      const member = store.users.get(memberId)
      if (!member || member.tenantId !== record.tenantId || (!record.memberIds.includes(memberId) && memberId !== record.ownerId)) throw badRequest('INVALID_ASSIGNEE', '任务负责人必须是案件成员')
    }
    for (const sourceId of body.source_ids) {
      const source = store.sources.get(sourceId)
      if (!source || source.caseId !== caseId) throw badRequest('INVALID_SOURCE_REFERENCE', '任务引用了不存在或不属于当前案件的材料', { source_id: sourceId })
    }
    if (body.issue_id) {
      const issue = store.issues.get(body.issue_id)
      if (!issue || issue.caseId !== caseId) throw badRequest('INVALID_ISSUE_REFERENCE', '任务引用了不存在或不属于当前案件的争议焦点', { issue_id: body.issue_id })
    }
    const token = idempotencyKey(request, context, store)
    const replay = sendIdempotencyReplay(reply, token)
    if (replay) return replay
    const task: TaskRecord = {
      id: id('task'), tenantId: record.tenantId, caseId, title: body.title, type: body.type, ownerId: body.owner_id, reviewerId: body.reviewer_id,
      dueAt: body.due_at, dueBasis: body.due_basis, reason: body.reason, deliverableStandard: body.deliverable_standard, priority: body.priority,
      status: 'DRAFT', sourceIds: body.source_ids, issueId: body.issue_id, version: 1, history: [],
    }
    store.tasks.set(task.id, task)
    touchCase(store, record, false)
    const response = taskView(store, task)
    saveIdempotent(store, context, request, token, 201, response)
    addAudit(store, request, 'TASK_CREATED', 'task', task.id, caseId, task.version)
    addOutbox(store, 'task.created', 'task', task.id, { tenant_id: record.tenantId, case_id: caseId, task_id: task.id })
    return reply.code(201).send(response)
  })

  app.get('/v1/tasks/:taskId', async request => {
    const { taskId } = request.params as { taskId: string }
    const task = store.tasks.get(taskId)
    if (!task) throw notFound()
    getCase(store, request, task.caseId)
    return taskView(store, task)
  })

  app.patch('/v1/tasks/:taskId/assignment', async (request, reply) => {
    const { taskId } = request.params as { taskId: string }
    const task = store.tasks.get(taskId)
    if (!task) throw notFound()
    const record = getCase(store, request, task.caseId)
    ensureWritable(record)
    expectedVersion(request, task.version)
    const body = parse(assignmentSchema, request.body)
    const owner = body.owner_id ? store.users.get(body.owner_id) : undefined
    if (!owner || owner.tenantId !== record.tenantId || !record.memberIds.includes(owner.id)) throw badRequest('INVALID_ASSIGNEE', '负责人必须是案件成员')
    const before = { ownerId: task.ownerId, reviewerId: task.reviewerId }
    task.ownerId = owner.id
    if (body.reviewer_id !== undefined) {
      const reviewer = store.users.get(body.reviewer_id)
      if (!reviewer || reviewer.tenantId !== record.tenantId || !record.memberIds.includes(reviewer.id)) throw badRequest('INVALID_REVIEWER', '复核人必须是案件成员')
      task.reviewerId = reviewer.id
    }
    task.version += 1
    touchCase(store, record, false)
    addAudit(store, request, 'TASK_REASSIGNED', 'task', task.id, task.caseId, task.version, undefined, before, { ownerId: task.ownerId, reviewerId: task.reviewerId })
    addOutbox(store, 'task.reassigned', 'task', task.id, { tenant_id: record.tenantId, case_id: record.id, task_id: task.id, owner_id: task.ownerId, reviewer_id: task.reviewerId })
    return reply.header('ETag', `"${task.version}"`).send(taskView(store, task))
  })

  app.post('/v1/tasks/:taskId/transitions', async (request, reply) => {
    const { taskId } = request.params as { taskId: string }
    const task = store.tasks.get(taskId)
    if (!task) throw notFound()
    const record = getCase(store, request, task.caseId)
    ensureWritable(record)
    expectedVersion(request, task.version)
    const body = parse(taskTransitionSchema, request.body)
    ensureTaskTransition(task.status, body.to)
    if (['BLOCKED', 'CANCELLED', 'PENDING_REVIEW', 'DRAFT'].includes(body.to) && !body.note.trim()) throw badRequest('TRANSITION_NOTE_REQUIRED', '该状态流转必须填写备注')
    if (task.status === 'PENDING_REVIEW' && body.to === 'IN_PROGRESS' && !body.note.trim()) throw badRequest('TRANSITION_NOTE_REQUIRED', '退回任务必须填写复查意见')
    const before = { status: task.status, version: task.version }
    task.history.unshift({ at: nowIso(), by: auth(request).userId, from: task.status, to: body.to, note: body.note || undefined })
    task.status = body.to
    if (body.to === 'PENDING_REVIEW') task.result = body.note
    task.version += 1
    touchCase(store, record, false)
    addAudit(store, request, 'TASK_TRANSITIONED', 'task', task.id, task.caseId, task.version, body.note, before, { status: task.status, version: task.version })
    addOutbox(store, 'task.transitioned', 'task', task.id, { tenant_id: record.tenantId, case_id: record.id, task_id: task.id, status: task.status })
    return reply.header('ETag', `"${task.version}"`).send(taskView(store, task))
  })

  app.get('/v1/tasks/:taskId/history', async request => {
    const { taskId } = request.params as { taskId: string }
    const task = store.tasks.get(taskId)
    if (!task) throw notFound()
    getCase(store, request, task.caseId)
    return { items: task.history }
  })
}

export { taskView }
