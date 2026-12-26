import test from 'node:test'
import assert from 'node:assert/strict'
import { makeStore } from '../lib/sample'
import { advanceTask, changeSource, miningBlock, parseHash, readonly, strategyBlocks, taskStates, type Task } from '../lib/model'

test('hash routes map to the expected workspace route', () => {
  assert.deepEqual(parseHash('#/case/c1/evidence'), { page: 'cases', caseId: 'c1', tab: 'evidence', filter: undefined })
  assert.deepEqual(parseHash('#/tasks/mine'), { page: 'tasks', filter: 'mine' })
  assert.deepEqual(parseHash('#/unknown'), { page: 'home', filter: undefined })
})

test('task transitions enforce the same note rules as the UI', () => {
  const task: Task = { id: 't', caseId: 'c1', title: '核查', owner: '陈予安', type: '证据收集', status: 'READY', due: '2026-12-22T10:00', urgent: false, reason: '核查来源', standard: '完成记录' }
  assert.equal(advanceTask(task, 'BLOCKED', ''), false)
  assert.equal(task.status, 'READY')
  assert.equal(advanceTask(task, 'IN_PROGRESS', ''), true)
  assert.equal(task.status, 'IN_PROGRESS')
  assert.equal(advanceTask(task, 'PENDING_REVIEW', '已完成初核'), true)
  assert.equal(task.status, 'PENDING_REVIEW')
  assert.equal(task.result, '已完成初核')
  assert.equal(taskStates.PENDING_REVIEW, '待复查')
})

test('source correction cascades accepted dependent facts to recheck', () => {
  const store = makeStore(new Date('2026-12-22T09:00:00'))
  const file = store.files.find(item => item.id === 'e3')!
  const fact = store.facts.find(item => item.id === 'f3')!
  assert.equal(fact.review, 'LAWYER_ACCEPTED')
  assert.equal(changeSource(store, file, 'APPROVED', '补充定位', '补充后的原文'), true)
  assert.equal(file.version, 2)
  assert.equal(file.status, 'APPROVED')
  assert.equal(fact.review, 'RECHECK')
  assert.equal(fact.version, 2)
})

test('mining is blocked until the case has position, target and approved evidence', () => {
  const store = makeStore(new Date('2026-12-22T09:00:00'))
  const caseRecord = store.cases.find(item => item.id === 'c1')!
  assert.equal(miningBlock(store, caseRecord), '')
  caseRecord.position = false
  assert.match(miningBlock(store, caseRecord), /当事人/) 
  caseRecord.position = true
  caseRecord.state = 'CLOSED'
  assert.match(miningBlock(store, caseRecord), /暂停或结束/)
  assert.equal(readonly(caseRecord), true)
})

test('strategy remains blocked when facts or reviews are stale', () => {
  const store = makeStore(new Date('2026-12-22T09:00:00'))
  const caseRecord = store.cases.find(item => item.id === 'c1')!
  store.facts.find(item => item.id === 'f1')!.review = 'RECHECK'
  const blocks = strategyBlocks(store, caseRecord)
  assert.ok(blocks.some(item => item.includes('事实待重核')))
  assert.ok(blocks.some(item => item.includes('法律分析待律师审查')))
})
