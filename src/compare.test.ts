import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cellsOf, summaryOf, type CompareRow } from './compare.ts'

const row: CompareRow = {
  quoteComparisonRowId: 'r', rfqVendorId: 'rv', vendorName: '동서볼트', quoteId: 'q', inclusion: 'INCLUDED', finalAmount: '182000.00', unitPrice: '1820.00', moq: '100.000', priceTerms: '부가세 별도', validUntil: '2026-12-29',
  expectedArrivalDate: '2027-01-13', arrivalBasis: { kind: 'BUSINESS_DAYS', leadTimeDays: 10 }, meetsRequestedDate: true,
}
const cells = (more: Partial<CompareRow>, today = '2026-12-29') => cellsOf({ ...row, ...more }, 'EA', today)

test('유효한 견적의 금액, 입고일과 계산 근거를 보여 줌', () => {
  assert.deepEqual(cells({}), {
    standing: '유효한 견적', amount: '182,000원', unitPrice: '단가 1,820원', arrival: '2027년 1월 13일', basis: '가정 발주일부터 영업일 10일', meets: '희망 입고일에 맞아요',
    terms: ['최소 주문 100 EA', '가격 부가세 별도', '유효기한 2026년 12월 29일'],
  })
  assert.equal(cells({ arrivalBasis: { kind: 'FIXED_DATE' } }).basis, '업체가 정한 날짜')
  assert.equal(cells({ meetsRequestedDate: false }).meets, '희망 입고일보다 늦어요')
  assert.equal(cells({ meetsRequestedDate: null }).meets, undefined)
  assert.equal(cells({}, '2026-12-30').terms.at(-1), '유효기한 2026년 12월 29일 · 기한이 지났어요')
})

test('확인하지 못한 값과 견적이 없는 업체를 구분하고 이유를 붙임', () => {
  const partial = cells({ inclusion: 'REFERENCE_ONLY', inclusionReason: '최종 금액 미확인', finalAmount: null })
  assert.deepEqual([partial.standing, partial.amount, partial.terms[0]], ['참고만 · 최종 금액 미확인', '확인 안 됨', '최소 주문 100 (단위 확인 안 됨)'])
  const unclear = cells({ inclusion: 'HOLD', expectedArrivalDate: null, arrivalBasis: { kind: 'UNKNOWN', deliveryRaw: '협의' } })
  assert.deepEqual([unclear.arrival, unclear.basis], ['확인 안 됨', '원문: 협의'])
  const silent = cellsOf({ quoteComparisonRowId: 'r', rfqVendorId: 'rv', vendorName: null, inclusion: 'NO_REPLY' }, 'EA', '2026-12-29')
  assert.deepEqual([silent.standing, silent.amount, silent.arrival, silent.terms], ['회신 없음', '-', '-', []])
})

test('유효한 견적 수를 세고, 없으면 참고용임을 알림', () => {
  assert.equal(summaryOf([row, { ...row, inclusion: 'HOLD' }]), '업체 2곳 중 1곳의 견적이 유효해요.')
  assert.match(summaryOf([{ ...row, inclusion: 'REFERENCE_ONLY' }]), /^아직 유효한 견적이 없어요/)
})
