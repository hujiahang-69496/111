import test from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app'

test('legal review, strategy approval and document publication enforce snapshot gates', async t => {
  const { app, store } = await buildApp({ jwtSecret: 'test-secret', corsOrigin: [] })
  await app.ready()
  t.after(() => app.close())
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'chen@example.local', password: 'demo-password' } })
  const token = JSON.parse(login.body).access_token as string
  const headers = { authorization: `Bearer ${token}` }

  const legal = await app.inject({ method: 'POST', url: '/v1/cases/c1/legal-reviews', headers, payload: { rule_package_id: 'civil-loan-v1', source_policy: '仅引用已审核材料和律师确认事实', reasoning: '当前快照已完成事实与材料核对。' } })
  assert.equal(legal.statusCode, 201)
  const legalBody = JSON.parse(legal.body)
  assert.equal(legalBody.status, 'APPROVED')

  const requested = await app.inject({ method: 'POST', url: '/v1/cases/c1/strategy-approvals', headers, payload: { plan_key: '主方案', note: '请求审批当前主方案' } })
  assert.equal(requested.statusCode, 201)
  const approvalId = JSON.parse(requested.body).approval_id as string

  const blocked = await app.inject({ method: 'POST', url: `/v1/cases/c1/strategy-approvals/${approvalId}/approve`, headers, payload: { note: '尝试审批' } })
  assert.equal(blocked.statusCode, 409)
  assert.equal(JSON.parse(blocked.body).code, 'STRATEGY_APPROVAL_BLOCKED')

  store.facts.get('f3')!.review = 'LAWYER_ACCEPTED'
  store.risks.get('r1')!.acknowledged = true
  const approved = await app.inject({ method: 'POST', url: `/v1/cases/c1/strategy-approvals/${approvalId}/approve`, headers, payload: { note: '已完成复核' } })
  assert.equal(approved.statusCode, 200)

  const draft = await app.inject({ method: 'POST', url: '/v1/cases/c1/documents', headers, payload: { kind: 'LEGAL_MEMO', title: '内部法律分析稿', content: '仅供内部复核' } })
  assert.equal(draft.statusCode, 201)
  const documentId = JSON.parse(draft.body).document_id as string
  const issued = await app.inject({ method: 'POST', url: '/v1/cases/c1/confirmations', headers, payload: { action: 'DOCUMENT_PUBLISH', resource_id: documentId } })
  assert.equal(issued.statusCode, 201)
  const confirmationToken = JSON.parse(issued.body).confirmation_token as string
  const publish = await app.inject({ method: 'POST', url: `/v1/cases/c1/documents/${documentId}/publish`, headers, payload: { confirmation_token: confirmationToken, note: '主办律师确认发布' } })
  assert.equal(publish.statusCode, 200)
  assert.equal(JSON.parse(publish.body).status, 'PUBLISHED')

  const audit = await app.inject({ method: 'GET', url: '/v1/cases/c1/audit-events', headers })
  const actions = JSON.parse(audit.body).items.map((item: { action: string }) => item.action)
  assert.ok(actions.includes('LEGAL_REVIEW_APPROVED'))
  assert.ok(actions.includes('STRATEGY_APPROVED'))
  assert.ok(actions.includes('DOCUMENT_PUBLISHED'))
})

test('document revoke requires a same-user, same-case, unexpired confirmation token', async t => {
  const { app, store } = await buildApp({ jwtSecret: 'test-secret', corsOrigin: [] })
  await app.ready()
  t.after(() => app.close())
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'chen@example.local', password: 'demo-password' } })
  const token = JSON.parse(login.body).access_token as string
  const headers = { authorization: `Bearer ${token}` }

  const legal = await app.inject({ method: 'POST', url: '/v1/cases/c1/legal-reviews', headers, payload: { rule_package_id: 'civil-loan-v1', source_policy: '仅引用已审核材料和律师确认事实', reasoning: '当前快照已完成事实与材料核对。' } })
  assert.equal(legal.statusCode, 201)
  const requested = await app.inject({ method: 'POST', url: '/v1/cases/c1/strategy-approvals', headers, payload: { plan_key: '主方案', note: '请求审批当前主方案' } })
  const approvalId = JSON.parse(requested.body).approval_id as string
  store.facts.get('f3')!.review = 'LAWYER_ACCEPTED'
  store.risks.get('r1')!.acknowledged = true
  assert.equal((await app.inject({ method: 'POST', url: `/v1/cases/c1/strategy-approvals/${approvalId}/approve`, headers, payload: { note: '已完成复核' } })).statusCode, 200)

  const draft = await app.inject({ method: 'POST', url: '/v1/cases/c1/documents', headers, payload: { kind: 'LEGAL_MEMO', title: '内部法律分析稿', content: '仅供内部复核' } })
  const documentId = JSON.parse(draft.body).document_id as string
  const publishConfirmation = await app.inject({ method: 'POST', url: '/v1/cases/c1/confirmations', headers, payload: { action: 'DOCUMENT_PUBLISH', resource_id: documentId } })
  assert.equal((await app.inject({ method: 'POST', url: `/v1/cases/c1/documents/${documentId}/publish`, headers, payload: { confirmation_token: JSON.parse(publishConfirmation.body).confirmation_token, note: '主办律师确认发布' } })).statusCode, 200)

  const wrongAction = await app.inject({ method: 'POST', url: '/v1/cases/c1/confirmations', headers, payload: { action: 'DOCUMENT_PUBLISH', resource_id: documentId } })
  const wrongActionToken = JSON.parse(wrongAction.body).confirmation_token as string
  const rejected = await app.inject({ method: 'POST', url: `/v1/cases/c1/documents/${documentId}/revoke`, headers, payload: { confirmation_token: wrongActionToken } })
  assert.equal(rejected.statusCode, 409)

  const revokeConfirmation = await app.inject({ method: 'POST', url: '/v1/cases/c1/confirmations', headers, payload: { action: 'DOCUMENT_REVOKE', resource_id: documentId } })
  const revokeToken = JSON.parse(revokeConfirmation.body).confirmation_token as string
  const revoked = await app.inject({ method: 'POST', url: `/v1/cases/c1/documents/${documentId}/revoke`, headers, payload: { confirmation_token: revokeToken } })
  assert.equal(revoked.statusCode, 200)
  assert.equal(JSON.parse(revoked.body).status, 'REVOKED')
  assert.ok(store.confirmations.get(revokeToken)?.usedAt)
})
