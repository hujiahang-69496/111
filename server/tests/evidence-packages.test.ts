import test from 'node:test'
import assert from 'node:assert/strict'
import { buildApp } from '../src/app'

test('evidence package preview binds approved sources to the current snapshot', async t => {
  const { app, store } = await buildApp({ jwtSecret: 'test-secret', corsOrigin: [] })
  await app.ready()
  t.after(() => app.close())
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'chen@example.local', password: 'demo-password' } })
  const token = JSON.parse(login.body).access_token as string
  const response = await app.inject({ method: 'POST', url: '/v1/cases/c1/evidence-packages/preview', headers: { authorization: `Bearer ${token}` }, payload: { purpose: 'INTERNAL_REVIEW', source_ids: ['e1', 'e2'] } })
  assert.equal(response.statusCode, 200)
  const body = JSON.parse(response.body)
  assert.equal(body.status, 'PREVIEW_ONLY')
  assert.equal(body.manifest.snapshot_id, store.cases.get('c1')?.snapshotId)
  assert.equal(body.manifest.source_versions.length, 2)
  assert.ok(body.checksums['sources.json'])
  assert.ok(body.package_hash)
})

test('evidence package preview blocks unapproved sources', async t => {
  const { app } = await buildApp({ jwtSecret: 'test-secret', corsOrigin: [] })
  await app.ready()
  t.after(() => app.close())
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'chen@example.local', password: 'demo-password' } })
  const token = JSON.parse(login.body).access_token as string
  const response = await app.inject({ method: 'POST', url: '/v1/cases/c1/evidence-packages/preview', headers: { authorization: `Bearer ${token}` }, payload: { purpose: 'INTERNAL_REVIEW', source_ids: ['e3'] } })
  assert.equal(response.statusCode, 409)
  assert.equal(JSON.parse(response.body).code, 'EVIDENCE_PACKAGE_BLOCKED')
})

test('client evidence package cannot expose internal analysis', async t => {
  const { app } = await buildApp({ jwtSecret: 'test-secret', corsOrigin: [] })
  await app.ready()
  t.after(() => app.close())
  const clientLogin = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'client@example.local', password: 'demo-password' } })
  const clientToken = JSON.parse(clientLogin.body).access_token as string
  const internal = await app.inject({ method: 'POST', url: '/v1/cases/c1/evidence-packages/preview', headers: { authorization: `Bearer ${clientToken}` }, payload: { purpose: 'INTERNAL_REVIEW' } })
  assert.equal(internal.statusCode, 403)

  const lawyerLogin = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'chen@example.local', password: 'demo-password' } })
  const lawyerToken = JSON.parse(lawyerLogin.body).access_token as string
  const document = await app.inject({ method: 'POST', url: '/v1/cases/c1/documents', headers: { authorization: `Bearer ${lawyerToken}` }, payload: { kind: 'LEGAL_MEMO', title: '内部备忘录', content: '只供律师使用' } })
  assert.equal(document.statusCode, 201)
  const confirmation = await app.inject({ method: 'POST', url: '/v1/cases/c1/confirmations', headers: { authorization: `Bearer ${lawyerToken}` }, payload: { action: 'EXTERNAL_SHARE', resource_id: 'e1' } })
  const confirmationToken = JSON.parse(confirmation.body).confirmation_token as string
  const enabled = await app.inject({ method: 'POST', url: '/v1/cases/c1/sources/e1/external-share', headers: { authorization: `Bearer ${lawyerToken}`, 'if-match': '"1"' }, payload: { external_share_disabled: false, confirmation_token: confirmationToken, reason: '允许客户查看已审核转账回单摘要' } })
  assert.equal(enabled.statusCode, 200)

  const external = await app.inject({ method: 'POST', url: '/v1/cases/c1/evidence-packages/preview', headers: { authorization: `Bearer ${clientToken}` }, payload: { purpose: 'CLIENT_SHARE', source_ids: ['e1'] } })
  assert.equal(external.statusCode, 200)
  const externalBody = JSON.parse(external.body)
  assert.equal(externalBody.entries.issues.length, 0)
  assert.equal(externalBody.entries.risks.length, 0)
  assert.equal(externalBody.entries.findings.length, 0)
  assert.equal(externalBody.entries.legal_reviews.length, 0)
  assert.equal(externalBody.entries.strategies.length, 0)
  assert.equal(externalBody.entries.documents.length, 0)
  assert.equal(externalBody.entries.sources[0].original_included, false)
  assert.equal(externalBody.manifest.redaction_policy, 'EXTERNAL_V2_ALL_SENSITIVITIES_RULE_REDACTION')
  assert.match(externalBody.entries.sources[0].quote, /已脱敏/)
  assert.ok(externalBody.entries.facts.every((fact: { review: string }) => fact.review === 'LAWYER_ACCEPTED'))
  assert.ok(externalBody.entries.facts.every((fact: { source_ids: string[] }) => fact.source_ids.every(sourceId => sourceId === 'e1')))
  assert.equal(externalBody.entries.facts.some((fact: { id: string }) => fact.id === 'f1'), false)

  const blocked = await app.inject({ method: 'POST', url: '/v1/cases/c1/evidence-packages/preview', headers: { authorization: `Bearer ${clientToken}` }, payload: { purpose: 'CLIENT_SHARE' } })
  assert.equal(blocked.statusCode, 200)
  assert.equal(JSON.parse(blocked.body).entries.sources.length, 1)
})

test('lawyer external share excludes internal analysis, redacts all sensitivities, and never includes originals', async t => {
  const { app, store } = await buildApp({ jwtSecret: 'test-secret', corsOrigin: [] })
  await app.ready()
  t.after(() => app.close())
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'chen@example.local', password: 'demo-password' } })
  const token = JSON.parse(login.body).access_token as string
  const source = store.sources.get('e1')!
  source.sensitivity = 'T1'
  source.quote = '张明远身份证号 110101199001011234，手机号 13812345678，银行卡 6222021234567890123，金额 ¥500,000.00 元。'
  source.originalFilename = '张明远银行卡_500000.pdf'
  source.externalShareDisabled = false

  const response = await app.inject({
    method: 'POST',
    url: '/v1/cases/c1/evidence-packages/preview',
    headers: { authorization: `Bearer ${token}` },
    payload: { purpose: 'CLIENT_SHARE', source_ids: ['e1'], include_originals: true },
  })
  assert.equal(response.statusCode, 200)
  const body = JSON.parse(response.body)
  assert.deepEqual(body.entries.issues, [])
  assert.deepEqual(body.entries.risks, [])
  assert.deepEqual(body.entries.findings, [])
  assert.deepEqual(body.entries.legal_reviews, [])
  assert.deepEqual(body.entries.strategies, [])
  assert.deepEqual(body.entries.documents, [])
  assert.equal(body.entries.sources[0].original_included, false)
  assert.equal(body.entries.sources[0].filename, '[已脱敏].pdf')
  assert.equal(body.entries.sources[0].quote.includes('110101199001011234'), false)
  assert.equal(body.entries.sources[0].quote.includes('13812345678'), false)
  assert.equal(body.entries.sources[0].quote.includes('6222021234567890123'), false)
  assert.equal(body.entries.sources[0].quote.includes('500,000'), false)
  assert.ok(body.warnings.includes('外发证据包始终不包含原件'))
})

test('external package rejects a source that has not been explicitly enabled', async t => {
  const { app } = await buildApp({ jwtSecret: 'test-secret', corsOrigin: [] })
  await app.ready()
  t.after(() => app.close())
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'chen@example.local', password: 'demo-password' } })
  const token = JSON.parse(login.body).access_token as string
  const response = await app.inject({ method: 'POST', url: '/v1/cases/c1/evidence-packages/preview', headers: { authorization: `Bearer ${token}` }, payload: { purpose: 'CLIENT_SHARE', source_ids: ['e2'] } })
  assert.equal(response.statusCode, 409)
  assert.equal(JSON.parse(response.body).code, 'EXTERNAL_SHARE_BLOCKED')
})

test('evidence package preview rejects an explicit empty source list', async t => {
  const { app } = await buildApp({ jwtSecret: 'test-secret', corsOrigin: [] })
  await app.ready()
  t.after(() => app.close())
  const login = await app.inject({ method: 'POST', url: '/v1/auth/login', payload: { email: 'chen@example.local', password: 'demo-password' } })
  const token = JSON.parse(login.body).access_token as string
  const external = await app.inject({ method: 'POST', url: '/v1/cases/c1/evidence-packages/preview', headers: { authorization: `Bearer ${token}` }, payload: { purpose: 'INTERNAL_REVIEW', source_ids: [] } })
  assert.equal(external.statusCode, 409)
  assert.equal(JSON.parse(external.body).code, 'EVIDENCE_PACKAGE_BLOCKED')
})
