import { more } from './conversations.ts'

export const GROUPS = { OVERDUE: '기한 초과', DUE_TODAY: '오늘 마감', UPCOMING: '이후 마감', NO_DUE: '기한 미정' }
export type Task = { type: string; purchaseRequestId: string; purchaseRequestLineId?: string; vendorName?: string; dueAt?: string; onHold: boolean }
export type Briefing = { groups: Partial<Record<keyof typeof GROUPS, Task[]>>; asOf: string }
export type Row = Task & { group: keyof typeof GROUPS }
export type PurchaseRequest = { erpPrNo: string; lines: { purchaseRequestLineId: string; itemName: string; closedAt?: string }[] }

// 종류마다 [화면에 보일 이름, 누르면 벤핏에게 물을 말]. 보여 달라고만 하고 승인이나 발송은 시키지 않음
const TYPES: Record<string, [string, string]> = {
  NEW_PR: ['새 구매요청', '구매요청 내용을 보여 주세요'],
  RECOMMENDATION_IN_PROGRESS: ['추천 진행 중', '업체 추천이 어디까지 됐는지 알려 주세요'],
  RECOMMENDATION_DONE: ['추천 완료', '업체 추천 결과를 보여 주세요'],
  RECOMMENDATION_FAILED: ['추천 실패', '업체 추천이 왜 실패했는지 알려 주세요'],
  RECOMMENDATION_STOPPED: ['추천 중단', '업체 추천이 왜 중단됐는지 알려 주세요'],
  REPLY_ARRIVED: ['업체 회신 도착', '회신을 보여 주세요'],
  VENDOR_QUESTION: ['담당자 답변 필요', '질문을 보여 주세요'],
  APPROVAL_PENDING: ['승인 대기', '승인할 내용을 보여 주세요'],
  DEADLINE: ['회신 기한', '회신 현황을 알려 주세요'],
  VENDOR_SELECTION_PENDING: ['최종 업체 선정 대기', '견적 비교 결과를 보여 주세요'],
  HANDOFF_RESULT: ['ERP 전송 결과', 'ERP 전송 결과를 알려 주세요'],
}

export const rowsOf = (b: Briefing) => (Object.keys(GROUPS) as Row['group'][]).flatMap((group) => (b.groups[group] ?? []).map((t): Row => ({ ...t, group })))

// 어느 건인지 알 수 없으면 ask가 없음
export function describe(t: Task, pr?: PurchaseRequest | null) {
  const [label, ask] = TYPES[t.type] ?? ['확인할 일', '진행 상황을 알려 주세요']
  // 끝난 품목도 통지 메일 승인이 남을 수 있어, 구매요청 전체를 가리킬 때만 뺌
  const lines = pr?.lines.filter((l) => t.purchaseRequestLineId ? l.purchaseRequestLineId === t.purchaseRequestLineId : !l.closedAt) ?? []
  const item = more(lines.map((l) => l.itemName), '개')
  return {
    label,
    title: [item, t.vendorName].filter(Boolean).join(' · ') || label,
    ask: pr && item && [pr.erpPrNo, item, t.vendorName, ask].filter(Boolean).join(' '),
  }
}
