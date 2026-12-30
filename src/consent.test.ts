import assert from 'node:assert/strict'
import { test } from 'node:test'
import { qtyText } from './consent.ts'

test('모르는 수량과 단위는 확인이 필요하다고 표시함', () => {
  assert.equal(qtyText({ requestedQty: '1200.000', requestedUom: 'EA' }), '1,200 EA')
  assert.equal(qtyText({ requestedQty: 100, requestedUom: null }), '100 (단위 확인 필요)')
  assert.equal(qtyText({ requestedQty: null, requestedUom: 'BOX' }), '수량 확인 필요 (단위 BOX)')
  assert.equal(qtyText({ requestedQty: null, requestedUom: null }), '수량과 단위 확인 필요')
})
