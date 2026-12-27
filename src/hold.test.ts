import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isHold, keyFor, pathOf } from './hold.ts'

test('범위에 따라 품목행과 구매요청 API를 나눠 부름', () => {
  assert.equal(pathOf({ type: 'HOLD', target: 'a/1', scope: 'LINE' }, 'HOLD'), '/purchase-request-lines/a%2F1/hold')
  assert.equal(pathOf({ type: 'HOLD', target: 'p', scope: 'PR' }, 'RESUME'), '/purchase-requests/p/resume')
})

test('범위나 대상을 모르면 버튼을 만들지 않음', () => {
  assert.equal(isHold({ type: 'HOLD', target: 'a', scope: 'PR' }), true)
  assert.equal(isHold({ type: 'HOLD', target: 'a' }), false)
  assert.equal(isHold({ type: 'HOLD', target: { id: 'a' }, scope: 'LINE' }), false)
  assert.equal(isHold({ type: 'SUBMIT', target: 'a', scope: 'PR' }), false)
})

test('사유가 같을 때만 같은 중복 방지 키를 씀', () => {
  const first = keyFor(null, '예산 확인')
  assert.equal(keyFor(first, '예산 확인').key, first.key)
  assert.notEqual(keyFor(first, '일정 변경').key, first.key)
})
