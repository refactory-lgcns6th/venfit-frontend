import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openOf, receiptOf, recheckedOf, stateOf, type Receipt } from './transfer.ts'

const of = (r: Partial<Receipt>): Receipt => ({ handoffReceiptId: 'a', vendorName: '가', status: 'RECEIVED', ...r })

test('접수 결과를 구분하고, 확인하지 못한 것을 접수나 거절로 말하지 않음', () => {
  assert.equal(receiptOf(of({ matched: true, receiptNo: '8017', revision: 1 })), 'ERP가 접수했어요 · 접수번호 8017 · ERP 견적 1판')
  assert.match(receiptOf(of({ matched: true })), /접수번호는 확인하지 못했어요/)
  assert.match(receiptOf(of({ matched: false })), /다르게 접수/)
  assert.match(receiptOf(of({ matched: null })), /같은지는 확인하지 못했어요/)
  assert.equal(receiptOf(of({ status: 'REJECTED', rejectReason: '견적 기간 종료' })), 'ERP가 거절했어요 · 견적 기간 종료')
  assert.equal(receiptOf(of({ status: 'REJECTED', rejectReason: 'RFQ_NOT_PUBLISHED' })), 'ERP가 거절했어요 · ERP에 견적요청이 없음')
  assert.equal(receiptOf(of({ status: 'REJECTED' })), 'ERP가 거절했어요')
  assert.match(receiptOf(of({ status: 'REJECTED', rejectReason: 'QUOTE_VERSION_CHANGED' })), /^ERP로 보내지 않았어요/)
  assert.match(receiptOf(of({ status: 'FAILED', rejectReason: 'MANUAL_CONFIRMED_NOT_RECEIVED' })), /담당자가/)
  assert.doesNotMatch(receiptOf(of({ status: 'UNKNOWN' })), /거절|접수했어요/)
})

test('결과를 모르는 견적이 남은 전송만 다시 확인하게 함', () => {
  const open = (r: Partial<Receipt>) => openOf({ receipts: [of({ matched: true }), of(r)] })
  assert.deepEqual([{ status: 'UNKNOWN' }, { status: 'PENDING' }, { matched: null }, { matched: false }, { status: 'REJECTED' }, { status: 'FAILED' }].map(open), [true, true, true, false, false, false])
  const t = { draftId: 'd', status: 'EXECUTING', excluded: [], receipts: [of({ status: 'UNKNOWN' })] }
  assert.match(recheckedOf(t), /다시 보내지는 않았어요/)
  assert.doesNotMatch(stateOf(t), /모두/)
})
