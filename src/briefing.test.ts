import assert from 'node:assert/strict'
import { test } from 'node:test'
import { describe, rowsOf, type Task } from './briefing.ts'

const task: Task = { type: 'REPLY_ARRIVED', purchaseRequestId: 'p', purchaseRequestLineId: 'b', vendorName: '한빛정밀', onHold: false }
const pr = { erpPrNo: 'PR-1', lines: [{ purchaseRequestLineId: 'a', itemName: '볼트' }, { purchaseRequestLineId: 'b', itemName: '베어링' }] }

test('기한이 급한 묶음부터 늘어놓고, 빠진 묶음은 건너뜀', () => {
  const rows = rowsOf({ asOf: '', groups: { NO_DUE: [task], OVERDUE: [{ ...task, type: 'DEADLINE' }] } })
  assert.deepEqual(rows.map((r) => [r.group, r.type]), [['OVERDUE', 'DEADLINE'], ['NO_DUE', 'REPLY_ARRIVED']])
})

test('해당 품목의 이름으로 묻는 문장을 만듦', () => {
  assert.deepEqual(describe(task, pr), { label: '업체 회신 도착', title: '베어링 · 한빛정밀', ask: 'PR-1 베어링 한빛정밀 회신을 보여 주세요' })
  assert.equal(describe({ ...task, type: 'NEW_PR', purchaseRequestLineId: undefined, vendorName: undefined }, pr).title, '볼트 외 1개')
})

test('구매요청 전체의 할 일에서는 삭제된 품목을 빼고, 그 품목의 할 일이면 이름을 보여 줌', () => {
  const some = { ...pr, lines: [{ ...pr.lines[0]!, closedAt: '2026-12-30T00:00:00Z' }, pr.lines[1]!] }
  assert.equal(describe({ ...task, type: 'NEW_PR', purchaseRequestLineId: undefined, vendorName: undefined }, some).ask, 'PR-1 베어링 구매요청 내용을 보여 주세요')
  assert.equal(describe({ ...task, purchaseRequestLineId: 'a' }, some).title, '볼트 · 한빛정밀')
})

test('구매요청을 불러오지 못하면 묻는 문장을 만들지 않음', () => {
  assert.equal(describe(task, null).ask, null)
  assert.equal(describe({ ...task, purchaseRequestLineId: 'x' }, pr).ask, undefined)
})

test('모르는 종류도 보여 줌', () => {
  assert.equal(describe({ ...task, type: 'NEW_KIND' }, pr).label, '확인할 일')
})
