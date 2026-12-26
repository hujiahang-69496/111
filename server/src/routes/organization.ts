import type { FastifyInstance } from 'fastify'
import { id, nowIso } from '../utils'
import { badRequest, forbidden, notFound } from '../errors'
import { parse, clientSubmissionReviewSchema, clientSubmissionSchema, departmentMemberSchema, departmentSchema } from '../validation'
import { addAudit, addOutbox, auth, ensureWritable, getCase } from '../context'
import { MemoryStore } from '../store'

const departmentView = (department: import('../types').Department) => ({ department_id: department.id, name: department.name, active: department.active, created_at: department.createdAt })
const submissionView = (submission: import('../types').ClientSubmission) => ({ submission_id: submission.id, case_id: submission.caseId, submitted_by: submission.submittedBy, title: submission.title, description: submission.description, status: submission.status, created_at: submission.createdAt, updated_at: submission.updatedAt })

function requireOrgAdmin(request: Parameters<typeof auth>[0]) {
  if (auth(request).role !== 'ORG_ADMIN') throw forbidden('只有组织管理员可以管理律所部门和成员')
}

export function registerOrganizationRoutes(app: FastifyInstance, store: MemoryStore) {
  app.get('/v1/departments', async request => {
    const context = auth(request)
    return { items: [...store.departments.values()].filter(item => item.tenantId === context.tenantId).map(departmentView) }
  })

  app.post('/v1/departments', async (request, reply) => {
    requireOrgAdmin(request)
    const body = parse(departmentSchema, request.body)
    const context = auth(request)
    if ([...store.departments.values()].some(item => item.tenantId === context.tenantId && item.name === body.name)) throw badRequest('DEPARTMENT_EXISTS', '同名部门已存在')
    const department: import('../types').Department = { id: id('dept'), tenantId: context.tenantId, name: body.name, active: true, createdAt: nowIso() }
    store.departments.set(department.id, department)
    addAudit(store, request, 'DEPARTMENT_CREATED', 'department', department.id, undefined, undefined, department.name)
    addOutbox(store, 'department.created', 'department', department.id, { tenant_id: context.tenantId, department_id: department.id })
    return reply.code(201).send(departmentView(department))
  })

  app.post('/v1/departments/:departmentId/members', async request => {
    requireOrgAdmin(request)
    const { departmentId } = request.params as { departmentId: string }
    const department = store.departments.get(departmentId)
    const context = auth(request)
    if (!department || department.tenantId !== context.tenantId) throw notFound()
    const body = parse(departmentMemberSchema, request.body)
    const member = store.users.get(body.user_id)
    if (!member || member.tenantId !== context.tenantId) throw badRequest('INVALID_MEMBER', '成员不存在或不属于当前租户')
    member.departmentId = department.id
    addAudit(store, request, 'DEPARTMENT_MEMBER_ASSIGNED', 'user', member.id, undefined, undefined, department.name)
    return { user_id: member.id, department_id: department.id }
  })

  app.post('/v1/cases/:caseId/client-submissions', async (request, reply) => {
    const context = auth(request)
    if (context.role !== 'CLIENT') throw forbidden('仅客户账号可以提交客户材料说明')
    const record = getCase(store, request, (request.params as { caseId: string }).caseId, { allowClient: true })
    ensureWritable(record)
    const body = parse(clientSubmissionSchema, request.body)
    const submission: import('../types').ClientSubmission = { id: id('submission'), tenantId: context.tenantId, caseId: record.id, submittedBy: context.userId, title: body.title, description: body.description, status: 'RECEIVED', createdAt: nowIso(), updatedAt: nowIso() }
    store.clientSubmissions.set(submission.id, submission)
    addAudit(store, request, 'CLIENT_SUBMISSION_CREATED', 'client_submission', submission.id, record.id, undefined, body.title)
    addOutbox(store, 'client.submission.created', 'client_submission', submission.id, { tenant_id: context.tenantId, case_id: record.id, submission_id: submission.id })
    return reply.code(201).send(submissionView(submission))
  })

  app.get('/v1/cases/:caseId/client-submissions', async request => {
    const { caseId } = request.params as { caseId: string }
    getCase(store, request, caseId, { allowClient: true })
    return { items: [...store.clientSubmissions.values()].filter(item => item.caseId === caseId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(submissionView) }
  })

  app.post('/v1/cases/:caseId/client-submissions/:submissionId/review', async request => {
    const { caseId, submissionId } = request.params as { caseId: string; submissionId: string }
    const record = getCase(store, request, caseId)
    if (['CLIENT', 'ASSISTANT'].includes(auth(request).role)) throw forbidden('当前身份不能审核客户提交')
    const submission = store.clientSubmissions.get(submissionId)
    if (!submission || submission.caseId !== caseId || submission.tenantId !== record.tenantId) throw notFound()
    const body = parse(clientSubmissionReviewSchema, request.body)
    submission.status = body.status
    submission.updatedAt = nowIso()
    addAudit(store, request, 'CLIENT_SUBMISSION_REVIEWED', 'client_submission', submission.id, caseId, undefined, body.note)
    addOutbox(store, 'client.submission.reviewed', 'client_submission', submission.id, { tenant_id: record.tenantId, case_id: caseId, submission_id: submission.id, status: submission.status })
    return submissionView(submission)
  })
}
