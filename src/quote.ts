import { amount } from './draft.ts'

export type Mismatch = { name: string; mailValue: string | null; mailLocation: string | null; pdfValue: string | null; pdfLocation: string | null }
// U-070에서 쓰는 값
export type Quote = {
  quoteId: string
  versionNo: number
  relation: string
  convertStatus: string
  status: string
  isLatest: boolean
  isFirstValid: boolean
  sourceDocId?: string | null
  sourceSelectionRequired: boolean
  sourceCandidates: { rawDocId: string; name: string }[]
  vendorQuoteNo?: string | null
  rawItemText: string | null
  quotedQty: string | null
  uom: string | null
  finalAmount: string | null
  unitPrice?: string | null
  deliveryDate?: string | null
  leadTimeDays?: number | null
  leadTimeBasis?: string | null
  deliveryRaw?: string | null
  moq?: string | null
  priceTerms?: string | null
  paymentTerms?: string | null
  validUntil?: string | null
  fieldStatus: Record<string, { status?: string } | undefined>
  sourceLocations: Record<string, string | { mail?: string; pdf?: string } | undefined>
  missingFields: string[] | null
  mismatches: Mismatch[]
}

const RELATIONS: Record<string, string> = { ORIGINAL: '최초 견적', SUPPLEMENT: '보완 견적', REVISED: '수정 견적' }
const BASIS: Record<string, string> = { BUSINESS_DAYS: '영업일', CALENDAR_DAYS: '달력일', UNKNOWN: '영업일인지 달력일인지 확인 안 됨' }
const MISSING: Record<string, string> = { itemMatch: '요청한 품목과 같은지', quotedQty: '수량', uom: '단위', finalAmount: '최종 금액', delivery: '납기', leadTimeBasis: '납기가 영업일인지 달력일인지' }

export const titleOf = (q: Pick<Quote, 'versionNo' | 'relation'>) => `${RELATIONS[q.relation] ?? '견적'} · ${q.versionNo}번째`

// 유효한 견적만 비교와 ERP 전송에 쓰임
export function standingOf(q: Pick<Quote, 'status' | 'convertStatus' | 'sourceSelectionRequired' | 'isLatest' | 'isFirstValid' | 'missingFields'>) {
  if (q.status === 'VALID') return !q.isLatest ? '유효한 견적이지만 최신 견적은 따로 있어요.' : `최종 금액과 납기를 확인한 유효한 견적이에요.${q.isFirstValid ? ' 이 업체의 첫 유효 견적이에요.' : ''}`
  if (q.status === 'SUPERSEDED') return '이전 견적이에요. 새 견적으로 바뀌었어요.'
  if (q.status === 'VERSION_CONFIRM_WAIT') return '어느 견적이 최신인지 확인이 필요해요. 확인할 때까지 비교에 넣지 않아요.'
  if (q.convertStatus === 'BLOCKED') return '첨부가 막혀 견적을 읽지 않았어요.'
  if (q.status === 'EXTRACT_FAILED' || q.convertStatus === 'FAILED') return '견적서를 읽지 못했어요. 첨부를 직접 확인해 주세요.'
  if (q.sourceSelectionRequired) return 'PDF가 여러 개라 어느 것이 견적서인지 정해야 읽을 수 있어요.'
  if (q.status === 'REVIEWING') return '벤핏이 견적 내용을 확인하고 있어요.'
  const missing = [...new Set(q.missingFields ?? [])].map((f) => MISSING[f] ?? f)
  return `아직 유효한 견적이 아니에요.${missing.length ? ` 확인이 필요한 항목: ${missing.join(', ')}` : ''}`
}

const won = (v?: string | null) => v == null ? undefined : `${Number(v).toLocaleString('ko-KR')}원`
const day = (v: string) => new Date(`${v}T00:00:00Z`).toLocaleDateString('ko-KR', { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' })
const place = (at: Quote['sourceLocations'][string]) => typeof at === 'string' ? at : at && [at.mail && `본문 ${at.mail}`, at.pdf && `PDF ${at.pdf}`].filter(Boolean).join(', ')
const side = (from: string, value: string | null, at: string | null) => `${from}: ${BASIS[value ?? ''] ?? value ?? '없음'}${at ? ` (${at})` : ''}`

export type Row = { label: string; value: string; notes: string[] }

// 견적서에 없어도 되는 값은 없으면 줄을 만들지 않고, 꼭 봐야 하는 값은 확인 안 됨으로 남김
export function rowsOf(q: Quote, today: string): Row[] {
  const delivery = [q.deliveryDate && day(q.deliveryDate), q.leadTimeDays != null && `${q.leadTimeDays}일 (${BASIS[q.leadTimeBasis ?? 'UNKNOWN'] ?? q.leadTimeBasis})`].filter(Boolean).join(' · ')
  const rows: [string, string[], string | null | undefined, boolean, (string | false | null | undefined)?][] = [
    ['품목', ['rawItemText', 'itemMatch'], q.rawItemText, true],
    ['수량', ['quotedQty', 'uom'], amount(q.quotedQty, q.uom), true],
    ['최종 금액', ['finalAmount'], won(q.finalAmount), true],
    ['단가', ['unitPrice'], won(q.unitPrice), false],
    ['납기', ['deliveryDate', 'leadTimeDays', 'leadTimeBasis'], delivery, true, q.deliveryRaw && `원문: ${q.deliveryRaw}`],
    ['최소 주문', ['moq'], amount(q.moq, q.uom), false],
    ['가격 조건', ['priceTerms'], q.priceTerms, true],
    ['결제 조건', ['paymentTerms'], q.paymentTerms, true],
    ['유효기한', ['validUntil'], q.validUntil && day(q.validUntil), false, !!q.validUntil && q.validUntil < today && '기한이 지났어요.'],
    ['견적번호', ['vendorQuoteNo'], q.vendorQuoteNo, false],
  ]
  return rows.flatMap(([label, names, value, always, extra]) => {
    const differs = q.mismatches.filter((m) => names.includes(m.name))
    if (!value && !always && !differs.length) return []
    const at = [...new Set(names.map((n) => place(q.sourceLocations[n])).filter(Boolean))].join(', ')
    return [{ label, value: differs.length ? '본문과 PDF가 달라요' : value || '확인 안 됨', notes: [
      ...differs.flatMap((m) => [side('메일 본문', m.mailValue, m.mailLocation), side('PDF', m.pdfValue, m.pdfLocation)]),
      extra,
      names.some((n) => q.fieldStatus[n]?.status === 'BUYER_CONFIRMED') && '담당자가 확인한 값이에요.',
      !differs.length && !!value && at && `위치: ${at}`,
    ].filter((n) => !!n) as string[] }]
  })
}
