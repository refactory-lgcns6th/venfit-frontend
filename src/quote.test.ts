import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rowsOf, standingOf, titleOf, type Quote } from './quote.ts'

const quote: Quote = {
  quoteId: 'q', versionNo: 1, relation: 'ORIGINAL', convertStatus: 'CONVERTED', status: 'VALID', isLatest: true, isFirstValid: false, sourceSelectionRequired: false, sourceCandidates: [],
  rawItemText: '육각볼트 M8', quotedQty: '100.000', uom: 'EA', finalAmount: '182000.00', leadTimeDays: 10, leadTimeBasis: 'BUSINESS_DAYS', priceTerms: '부가세 별도', paymentTerms: '월말 현금',
  fieldStatus: {}, sourceLocations: {}, missingFields: [], mismatches: [],
}
const row = (more: Partial<Quote>, label: string, today = '2026-12-29') => rowsOf({ ...quote, ...more }, today).find((r) => r.label === label)

test('유효한 견적과 쓸 수 없는 견적을 이유와 함께 구분함', () => {
  assert.equal(standingOf(quote), '최종 금액과 납기를 확인한 유효한 견적이에요.')
  assert.equal(standingOf({ ...quote, isLatest: false }), '유효한 견적이지만 최신 견적은 따로 있어요.')
  assert.equal(standingOf({ ...quote, status: 'INCOMPLETE', missingFields: ['finalAmount', 'delivery', 'delivery'] }), '아직 유효한 견적이 아니에요. 확인이 필요한 항목: 최종 금액, 납기')
  assert.equal(standingOf({ ...quote, status: 'INCOMPLETE', missingFields: null }), '아직 유효한 견적이 아니에요.')
  assert.equal(standingOf({ ...quote, status: 'REVIEWING', convertStatus: 'PENDING', sourceSelectionRequired: true }), 'PDF가 여러 개라 어느 것이 견적서인지 정해야 읽을 수 있어요.')
  assert.equal(standingOf({ ...quote, status: 'REVIEWING', convertStatus: 'BLOCKED' }), '첨부가 막혀 견적을 읽지 않았어요.')
  assert.equal(new Set(['VALID', 'SUPERSEDED', 'VERSION_CONFIRM_WAIT', 'EXTRACT_FAILED', 'REVIEWING', 'INCOMPLETE'].map((status) => standingOf({ ...quote, status }))).size, 6)
  assert.equal(titleOf({ versionNo: 2, relation: 'REVISED' }), '수정 견적 · 2번째')
})

test('확인하지 못한 값은 남기고, 견적서에 없어도 되는 값은 뺌', () => {
  assert.equal(row({}, '최종 금액')?.value, '182,000원')
  assert.equal(row({ finalAmount: null }, '최종 금액')?.value, '확인 안 됨')
  assert.equal(row({}, '납기')?.value, '10일 (영업일)')
  assert.equal(row({ deliveryDate: '2027-01-15', leadTimeDays: null }, '납기')?.value, '2027년 1월 15일')
  assert.deepEqual(row({ leadTimeDays: null, deliveryRaw: '협의' }, '납기'), { label: '납기', value: '확인 안 됨', notes: ['원문: 협의'] })
  assert.equal(row({}, '단가'), undefined)
})

test('본문과 PDF가 다르면 고르지 않고 양쪽 값과 위치를 보임', () => {
  const mismatches = [{ name: 'finalAmount', mailValue: '205,000원', mailLocation: '4번째 줄', pdfValue: '208,000원', pdfLocation: null }]
  assert.deepEqual(row({ finalAmount: null, mismatches }, '최종 금액'), { label: '최종 금액', value: '본문과 PDF가 달라요', notes: ['메일 본문: 205,000원 (4번째 줄)', 'PDF: 208,000원'] })
  assert.equal(row({ mismatches: [{ ...mismatches[0]!, name: 'unitPrice' }] }, '단가')?.value, '본문과 PDF가 달라요')
})

test('기한이 지난 견적과 담당자가 확인한 값, 원문 위치를 알림', () => {
  assert.deepEqual(row({ validUntil: '2026-12-28' }, '유효기한')?.notes, ['기한이 지났어요.'])
  assert.deepEqual(row({ validUntil: '2026-12-29' }, '유효기한')?.notes, [])
  assert.deepEqual(row({ fieldStatus: { finalAmount: { status: 'BUYER_CONFIRMED' } }, sourceLocations: { finalAmount: { mail: '3번째 줄', pdf: '1쪽' } } }, '최종 금액')?.notes, ['담당자가 확인한 값이에요.', '위치: 본문 3번째 줄, PDF 1쪽'])
})
