export type Vendor = {
  evalCandidateId: string
  vendorId: number
  vendorName: string | null
  isExistingSupplier: boolean
  erpTradingStatus: string | null
  rank: number | null
  reason: string | null
  specMatch: 'VERIFIED' | 'PARTIAL' | 'NOT_MATCHED' | 'PENDING' | null
  matchedSpecCount: number | null
  totalSpecCount: number | null
  judgments: { verdict: 'MET' | 'UNMET' | 'UNKNOWN' }[]
}
export type Run = {
  evalRunId: string
  status: string
  result: 'RECOMMENDED' | 'NONE' | 'LOOKUP_FAILED' | null
  noneReason: string | null
  exclusions: { reason: string; count: number }[]
  hasMore: boolean
  isFallbackModel: boolean
  fallbackAckAt: string | null
  vendors: Vendor[]
}

const NONE: Record<string, string> = {
  NO_CANDIDATE: '이 품목을 다루는 업체를 찾지 못했어요.',
  ELIGIBILITY_UNMET: '기본 자격을 갖춘 업체가 없어요.',
  REQUIRED_UNKNOWN: '필수 조건을 확인할 수 있는 업체가 없어요.',
  ERP_RESTRICTED: '찾은 업체가 모두 ERP에서 거래 제한 상태예요.',
}
const EXCLUDED: Record<string, string> = {
  ITEM_NOT_HANDLED: '품목·규격 미취급', BIZ_NO_INVALID: '사업자번호 오류', SUSPENDED: '휴업', CLOSED: '폐업', STATUS_UNKNOWN: '영업 상태 미확인',
  ERP_RESTRICTED: 'ERP 거래 제한', ERP_LOOKUP_FAILED: 'ERP 조회 실패', REQUIRED_UNMET: '필수 조건 미충족', REQUIRED_UNKNOWN: '필수 조건 미확인', SPEC_PENDING: '스펙 검증 보류',
}
const SPEC = { VERIFIED: '모두 일치', PARTIAL: '일부 일치', NOT_MATCHED: '불일치', PENDING: '스펙 검증 보류' }

// 표 위에 보일 안내. wait면 다시 확인하면 달라질 수 있음
export function stateOf(run?: Run): { text: string; wait?: true } | undefined {
  if (!run) return { text: '아직 추천 결과가 없어요.', wait: true }
  if (run.result === 'LOOKUP_FAILED') return { text: '업체를 조회하지 못했어요. 맞는 업체가 없다는 뜻은 아니에요.', wait: true }
  if (run.status === 'FAILED') return { text: '추천을 마치지 못했어요. 맞는 업체가 없다는 뜻은 아니에요.', wait: true }
  if (run.status === 'STOPPED') return { text: '정해진 한도에 닿아 추천을 끝까지 마치지 못했어요.' }
  if (run.status !== 'DONE') return { text: '업체를 찾고 있어요.', wait: true }
  if (run.result === 'NONE') return { text: NONE[run.noneReason ?? ''] ?? '추천할 수 있는 업체가 없어요.' } // 사유가 비면 확인하지 못해 빠진 업체일 수도 있음
  if (!run.vendors.length) return { text: '아직 추천 결과가 없어요.', wait: true }
}

// 추천이 끝난 결과에 나온 업체만 견적요청 대상으로 고를 수 있음
export const choosable = (run: Run) => run.status === 'DONE' && run.result === 'RECOMMENDED'
export const needsAck = (run: Run) => run.isFallbackModel && !run.fallbackAckAt

const REFUSED: Record<string, string> = {
  RFQ_ALREADY_SENT: '견적요청을 보내는 중이거나 이미 보낸 업체라 바꿀 수 없어요.',
  FALLBACK_ACK_REQUIRED: '대체 모델이 만든 결과예요. 추천 이유를 먼저 확인해 주세요.',
  VENDOR_NOT_ELIGIBLE: '지금은 고를 수 없는 업체예요. 바뀐 추천 결과를 확인해 주세요.',
  LINE_CLOSED: '끝난 업무라 업체를 바꿀 수 없어요.',
}
// 응답을 받지 못하면 저장됐을 수도 있어 다시 누르라고 하지 않음. 시간 초과는 ApiError가 아니라 code가 문자열이 아님
export const refusedOf = ({ code, message }: { code: unknown; message: string }) =>
  typeof code !== 'string' || code === 'NETWORK' || code === 'UNKNOWN' ? '저장됐는지 확인하지 못했어요. 지금 표시된 상태를 확인해 주세요.' : REFUSED[code] ?? message

export const excludedOf = (run: Run) => run.vendors.length < 5 && run.exclusions.length
  ? run.exclusions.map((e) => `${EXCLUDED[e.reason] ?? '기타'} ${e.count}곳`).join(' · ')
  : undefined

export const specOf = (v: Vendor) => ({
  text: v.specMatch ? SPEC[v.specMatch] : '확인 전',
  sub: v.specMatch && v.specMatch !== 'PENDING' && v.totalSpecCount ? `${v.totalSpecCount}개 중 ${v.matchedSpecCount ?? 0}개` : undefined,
})

export function judgedOf({ judgments }: Vendor) {
  if (!judgments.length) return { text: '판정 없음' }
  const count = (verdict: string) => judgments.filter((j) => j.verdict === verdict).length
  const rest = [['미충족', count('UNMET')], ['미확인', count('UNKNOWN')]].filter(([, n]) => n).map(([name, n]) => `${name} ${n}개`)
  return { text: `${judgments.length}개 중 ${count('MET')}개 충족`, sub: rest.join(' · ') || undefined }
}
