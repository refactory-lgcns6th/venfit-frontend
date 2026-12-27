import assert from 'node:assert/strict'
import { test } from 'node:test'
import { missingOf, nameOf, resultOf } from './draft.ts'

test('모르는 항목 이름은 빼고 보여 줌', () => {
  assert.equal(missingOf(['requestedQty', 'somethingNew', 'requestedDeliveryDate']), '수량, 희망 입고일')
})

test('품목명이 같은 행도 원문으로 구분함', () => {
  assert.equal(nameOf({ rawText: '육각볼트 M8 100개', itemName: '육각볼트' }), '육각볼트 M8 100개')
  assert.equal(nameOf(undefined), undefined)
})

test('고른 뒤 보류와 미등록을 등록 수량과 구분함', () => {
  assert.equal(resultOf({ lineStatus: 'READY', erpQty: '1200.500', erpUom: 'EA' }), 'ERP 등록 수량 1,200.5 EA')
  assert.equal(resultOf({ lineStatus: 'NEEDS_ANSWER' }), '')
  assert.match(resultOf({ lineStatus: 'QTY_HOLD', erpQty: '2.000' }), /보류/)
  assert.match(resultOf({ lineStatus: 'ITEM_UNREGISTERED' }), /ERP에 없는 품목/)
})
