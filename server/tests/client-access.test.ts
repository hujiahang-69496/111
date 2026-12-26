import test from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app'

test('client views expose only case summary and no internal workbench data', async t => {
  const { app } = await buildApp({ jwtSecret: 'test-secret', corsOrigin: [] })
  await app.ready()
  t.after(() => app.close())

  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'client@example.local', password: 'demo-password' } })
  const token = JSON.parse(login.body).access_token as string
  const headers = { authorization: `Bearer ${token}` }

  const list = await app.inject({ method: 'GET', url: '/v1/cases', headers })
  assert.equal(list.statusCode, 200)
  const listed = JSON.parse(list.body).items[0]
  assert.equal(listed.case_id, 'c1')
  assert.equal('member_ids' in listed, false)
  assert.equal('members' in listed, false)
  assert.equal('goal' in listed, false)
  assert.equal('authorization_scope' in listed, false)
  assert.equal('snapshot_id' in listed, false)
  assert.equal('memo' in listed, false)
  assert.equal('summary' in listed, false)
  assert.equal('outcomes' in listed, false)
  assert.equal(listed.permissions.can_edit, false)

  const detail = await app.inject({ method: 'GET', url: '/v1/cases/c1', headers })
  assert.equal(detail.statusCode, 200)
  const caseView = JSON.parse(detail.body)
  assert.equal('member_ids' in caseView, false)
  assert.equal('goal' in caseView, false)
  assert.equal('authorization_scope' in caseView, false)
  assert.equal('snapshot_id' in caseView, false)
  assert.equal('memo' in caseView, false)
  assert.equal('summary' in caseView, false)
  assert.equal('outcomes' in caseView, false)

  const workbench = await app.inject({ method: 'GET', url: '/v1/workbench', headers })
  assert.equal(workbench.statusCode, 200)
  const workbenchBody = JSON.parse(workbench.body)
  assert.deepEqual(workbenchBody.reviews, [])
  assert.deepEqual(workbenchBody.risks, [])
  assert.deepEqual(workbenchBody.tasks, [])

  const calendar = await app.inject({ method: 'GET', url: '/v1/workbench/calendar', headers })
  assert.equal(calendar.statusCode, 200)
  assert.deepEqual(JSON.parse(calendar.body).items, [])

  const events = await app.inject({ method: 'GET', url: '/v1/workbench/events', headers })
  assert.equal(events.statusCode, 200)
  assert.deepEqual(JSON.parse(events.body).items, [])
})
