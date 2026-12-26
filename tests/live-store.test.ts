import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchLiveStore } from '../lib/live-store'
import type { CaseAxisApi } from '../lib/api'

const caseDetail = {
  case_id: 'c1', serial: 'AX-2026-128', title: '测试案件', cause: '民间借贷纠纷', procedure_stage: '一审',
  lifecycle_state: 'ACTIVE', owner_id: 'u_chen', owner_name: '陈予安', member_ids: ['u_chen', 'u_lin'], members: ['陈予安', '林知夏'],
  client: { display_name: '张明远' }, opponent: { display_name: '李文博' }, role: '原告', goal: '核清款项',
  goal_type: '结果目标', authorization_scope: '一般授权', version: 3, snapshot_version: 2, updated_at: '2026-12-23T10:00:00.000Z',
}

const fakeApi = {
  request: async (path: string) => {
    if (path.startsWith('/v1/cases?')) return { items: [caseDetail], next_cursor: undefined }
    if (path === '/v1/workbench') return { metrics: {}, cases: [], tasks: [], reviews: [], risks: [] }
    if (path === '/v1/workbench/events?limit=200') return { items: [{ id: 'audit-1', case_id: 'c1', actor_id: 'u_chen', action: 'CASE_CREATED', occurred_at: '2026-12-23T10:00:00.000Z' }] }
    if (path === '/v1/cases/c1') return caseDetail
    if (path === '/v1/cases/c1/sources?limit=200') return { items: [{ source_id: 'e1', case_id: 'c1', original_filename: '回单.pdf', review_status: 'APPROVED', version: 1, created_at: '2026-12-23T10:00:00.000Z' }] }
    if (path === '/v1/cases/c1/facts?limit=200') return { items: [{ fact_id: 'f1', case_id: 'c1', title: '转账 50 万', when: '2025-03-12', support_status: 'SUPPORTED', review_status: 'LAWYER_ACCEPTED', source_ids: ['e1'], contrary_source_ids: [], version: 1 }] }
    if (path === '/v1/cases/c1/risks?limit=200') return { items: [{ risk_id: 'r1', case_id: 'c1', title: '性质争议', level: 'HIGH', category: '证据', detail: '存在相反表述', advice: '补证', source_ids: ['e2'], acknowledged: false }] }
    if (path === '/v1/tasks?case_id=c1&limit=200') return { items: [{ task_id: 't1', case_id: 'c1', title: '核对凭证', owner_id: 'u_chen', status: 'IN_PROGRESS', priority: 'URGENT', reason: '核实', deliverable_standard: '列出回单', due_at: '2026-12-24T10:00:00.000Z' }] }
    if (path === '/v1/cases/c1/issues') return { items: [{ title: '款项性质' }, { title: '返还金额' }] }
    if (path === '/v1/cases/c1/audit-events?limit=100') return { items: [{ id: 'audit-1', case_id: 'c1', actor_id: 'u_chen', action: 'CASE_CREATED', occurred_at: '2026-12-23T10:00:00.000Z' }] }
    if (path === '/v1/cases/c1/mining-runs/latest') return { item: undefined }
    throw new Error(`unexpected path: ${path}`)
  },
} as unknown as CaseAxisApi

test('live store adapter maps backend /v1 responses into the workspace view model', async () => {
  const store = await fetchLiveStore(fakeApi)
  assert.equal(store.cases.length, 1)
  assert.equal(store.cases[0].title, '测试案件')
  assert.equal(store.cases[0].position, true)
  assert.equal(store.cases[0].snapshot, 2)
  assert.deepEqual(store.cases[0].issues, ['款项性质', '返还金额'])
  assert.equal(store.files[0].status, 'APPROVED')
  assert.equal(store.facts[0].support, 'SUPPORTED')
  assert.equal(store.risks[0].level, '高')
  assert.equal(store.tasks[0].urgent, true)
  assert.ok(store.events.some(e => e.what === 'CASE_CREATED'))
})
