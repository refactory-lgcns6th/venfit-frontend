import { amount } from './draft.ts'
import { BASIS, day, won } from './quote.ts'

// U-072와 U-082에서 쓰는 값
export type CompareRow = {
  quoteComparisonRowId: string
  rfqVendorId: string
  vendorName: string | null
  quoteId?: string | null
  rawItemText?: string | null
  inclusion: string
  inclusionReason?: string | null
  finalAmount?: string | null
  unitPrice?: string | null
  moq?: string | null
  priceTerms?: string | null
  paymentTerms?: string | null
  validUntil?: string | null
  expectedArrivalDate?: string | null
  arrivalBasis?: { kind?: string; leadTimeDays?: number; deliveryRaw?: string } | null
  meetsRequestedDate?: boolean | null
}
export type Comparison = {
  quoteComparisonId: string
  item: { erpItemCode: string | null; itemName: string | null; specs?: unknown }
  basisQty: string
  basisUom: string
  requestedDeliveryDate: string | null
  assumedOrderDate: string
  calendarKey: string
  rows: CompareRow[]
  createdAt: string
}

export const INCLUSION: Record<string, string> = { INCLUDED: '유효한 견적', REFERENCE_ONLY: '참고만', EXCLUDED: '비교에서 제외', HOLD: '비교 보류', NO_REPLY: '회신 없음' }

function basisOf({ kind, leadTimeDays, deliveryRaw }: NonNullable<CompareRow['arrivalBasis']>) {
  if (kind === 'FIXED_DATE') return '업체가 정한 날짜'
  if (leadTimeDays != null) return `가정 발주일부터 ${BASIS[kind ?? ''] ?? ''} ${leadTimeDays}일`
  return deliveryRaw && `원문: ${deliveryRaw}`
}

const meetsOf = (met?: boolean | null) => met == null ? undefined : met ? '희망 입고일에 맞아요' : '희망 입고일보다 늦어요'
export const arrivalOf = (r: Pick<CompareRow, 'expectedArrivalDate' | 'meetsRequestedDate'>) => [r.expectedArrivalDate && day(r.expectedArrivalDate), meetsOf(r.meetsRequestedDate)]

// 견적이 없는 업체는 값을 비우고, 견적은 있는데 확인하지 못한 값은 확인 안 됨으로 남김
export function cellsOf(r: CompareRow, uom: string, today: string) {
  const none = r.quoteId ? '확인 안 됨' : '-'
  return {
    standing: [INCLUSION[r.inclusion] ?? '확인 필요', r.inclusionReason].filter(Boolean).join(' · '),
    amount: r.finalAmount ? won(r.finalAmount) : none,
    unitPrice: r.unitPrice && `단가 ${won(r.unitPrice)}`,
    arrival: r.expectedArrivalDate ? day(r.expectedArrivalDate) : none,
    basis: r.arrivalBasis && basisOf(r.arrivalBasis),
    meets: meetsOf(r.meetsRequestedDate),
    terms: [
      r.moq && `최소 주문 ${r.inclusion === 'INCLUDED' ? amount(r.moq, uom) : `${amount(r.moq)} (단위 확인 안 됨)`}`, // 유효한 견적만 요청한 단위와 같은 것이 확인됨
      r.priceTerms && `가격 ${r.priceTerms}`,
      r.paymentTerms && `결제 ${r.paymentTerms}`,
      r.validUntil && `유효기한 ${day(r.validUntil)}${r.validUntil < today ? ' · 기한이 지났어요' : ''}`,
    ].filter((t) => !!t) as string[],
  }
}

export function summaryOf(rows: CompareRow[]) {
  const n = rows.filter((r) => r.inclusion === 'INCLUDED').length
  return n ? `업체 ${rows.length}곳 중 ${n}곳의 견적이 유효해요.` : '아직 유효한 견적이 없어요. 확인된 값만 참고로 보여 드려요.'
}
