import assert from 'node:assert/strict'
import { test } from 'node:test'
import { stagesOf, statusNow } from './stages.ts'

test('구매 담당자는 끝난 단계의 다음이 지금 단계임', () => {
  assert.equal(stagesOf('BUYER', 'REGISTERED', null)!.done, 0)
  assert.equal(stagesOf('BUYER', 'REGISTERED', 'RFQ')!.done, 2)
  assert.equal(stagesOf('BUYER', 'REGISTERED', 'ERP_TRANSFER')!.done, 5)
})

test('요청자는 ERP 등록까지만 보임', () => {
  assert.deepEqual(['ANSWER_WAIT', 'CONFIRM_WAIT', 'CORRECTION_WAIT', 'RESULT_WAIT', 'REGISTERED'].map((s) => stagesOf('REQUESTER', s, 'RFQ')!.done), [0, 1, 1, 2, 3])
})

test('취소되거나 삭제되면 단계가 없음', () => {
  assert.equal(stagesOf('REQUESTER', 'CANCELLED'), undefined)
  assert.equal(stagesOf('BUYER', 'DELETED', 'RFQ'), undefined)
})

test('등록을 누른 뒤에는 확인한 상태를, 거절된 뒤에는 초안의 상태를 씀', () => {
  assert.equal(statusNow('CONFIRM_WAIT', 'REGISTERED'), 'REGISTERED')
  assert.equal(statusNow('REGISTERED', 'RESULT_WAIT'), 'REGISTERED')
  assert.equal(statusNow('ANSWER_WAIT', 'CORRECTION_WAIT'), 'ANSWER_WAIT')
  assert.equal(statusNow('CONFIRM_WAIT'), 'CONFIRM_WAIT')
})
