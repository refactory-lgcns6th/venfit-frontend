import assert from 'node:assert/strict'
import { test } from 'node:test'
import { afterOf, changesOf, undecidedOf } from './after.ts'

test('바뀐 값을 앞선 값과 함께 읽기 쉽게 보임', () => {
  assert.deepEqual(changesOf({ prevQuoteId: 'p', changes: [
    { name: 'finalAmount', previousValue: '208000.00', value: '200000.00' },
    { name: 'validUntil', previousValue: null, value: '2027-02-28' },
    { name: 'leadTimeDays', previousValue: 14, value: 10 },
  ] }), ['최종 금액: 208,000원 → 200,000원', '유효기한: 없음 → 2027년 2월 28일', '납기 일수: 14일 → 10일'])
})

test('앞선 견적이 없는 것과 바뀐 값을 모르는 것을 구분함', () => {
  assert.match(changesOf({ prevQuoteId: null, changes: [] })[0], /처음 받은/)
  assert.match(changesOf({ prevQuoteId: 'p', changes: [] })[0], /아직 확인되지 않았어요/)
})

test('결정과 진행 중인 전송에 따라 안내가 다름', () => {
  assert.match(afterOf({ rehandoffDecision: 'REAPPLY' }, true), /다시 보내기로/)
  assert.match(afterOf({ rehandoffDecision: 'KEEP' }, false), /보내지 않기로/)
  assert.match(afterOf({}, true), /끝나지 않은 전송/)
  assert.doesNotMatch(afterOf({}, false), /끝나지 않은 전송/)
})

test('응답을 잃으면 저장하지 않았다고 하지 않음', () => {
  assert.match(undecidedOf({ code: 'NETWORK', message: 'x' }), /확인하지 못했어요/)
  assert.match(undecidedOf({ code: 'NO_VALID_QUOTE', message: 'x' }), /저장하지 않았어요/)
})
