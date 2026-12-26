import test from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app'

test('organization departments and client restricted submissions work end to end', async t => {
  const { app, store } = await buildApp({ jwtSecret: 'organization-secret', corsOrigin: [] })
  await app.ready()
  t.after(() => app.close())
  const login = async (email: string) => {
    const response = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email, password: 'demo-password' } })
    assert.equal(response.statusCode, 200)
    return JSON.parse(response.body).access_token as string
  }
  const orgToken = await login('cheng@example.local')
  const clientToken = await login('client@example.local')
  const headers = (token: string) => ({ authorization: `Bearer ${token}` })

  const clientCases = await app.inject({ method: 'GET', url: '/v1/cases', headers: headers(clientToken) })
  assert.equal(clientCases.statusCode, 200)
  assert.ok(JSON.parse(clientCases.body).items.some((item: { case_id: string }) => item.case_id === 'c1'))
  const clientCase = await app.inject({ method: 'GET', url: '/v1/cases/c1', headers: headers(clientToken) })
  assert.equal(clientCase.statusCode, 200)
  const clientPatch = await app.inject({ method: 'PATCH', url: '/v1/cases/c1', headers: { ...headers(clientToken), 'if-match': '1' }, payload: { memo: '客户越权修改' } })
  assert.equal(clientPatch.statusCode, 404)

  const department = await app.inject({ method: 'POST', url: '/v1/departments', headers: headers(orgToken), payload: { name: '客户支持部' } })
  assert.equal(department.statusCode, 201)
  const departmentId = JSON.parse(department.body).department_id as string
  const assigned = await app.inject({ method: 'POST', url: `/v1/departments/${departmentId}/members`, headers: headers(orgToken), payload: { user_id: 'u_lu' } })
  assert.equal(assigned.statusCode, 200)
  assert.equal(store.users.get('u_lu')?.departmentId, departmentId)

  const submitted = await app.inject({ method: 'POST', url: '/v1/cases/c1/client-submissions', headers: headers(clientToken), payload: { title: '补充付款说明', description: '请核对 2025 年 3 月的付款记录。' } })
  assert.equal(submitted.statusCode, 201)
  const submissionId = JSON.parse(submitted.body).submission_id as string
  const reviewed = await app.inject({ method: 'POST', url: `/v1/cases/c1/client-submissions/${submissionId}/review`, headers: headers(orgToken), payload: { status: 'IN_REVIEW', note: '已转交案件团队' } })
  assert.equal(reviewed.statusCode, 200)
  assert.equal(JSON.parse(reviewed.body).status, 'IN_REVIEW')

  const clientCannotCreateDepartment = await app.inject({ method: 'POST', url: '/v1/departments', headers: headers(clientToken), payload: { name: '越权部门' } })
  assert.equal(clientCannotCreateDepartment.statusCode, 403)
})
