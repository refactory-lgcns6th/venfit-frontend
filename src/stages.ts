import { goneOf, type Channel, type Gone } from './api.ts'

export type RequestRow = { erpPrNo: string; status: string; stage: string | null; onHold: boolean; deletedAt?: string; asOf: string }
export type LineStage = Pick<RequestRow, 'stage' | 'onHold'>
export type StageRead = { prNo: string; row?: RequestRow; failed?: boolean; gone?: Gone } // failed인데 row가 있으면 앞서 읽은 것

// U-020의 단계는 가장 늦은 품목의 것이라, 품목을 알면 U-022의 단계와 보류로 바꿈
export const lineRowOf = (row?: RequestRow, line?: LineStage) => row && line ? { ...row, stage: line.stage, onHold: line.onHold } : row

// 다시 읽지 못했을 때 같은 구매요청의 앞 결과를 남김. 볼 수 없게 됐으면 남기지 않음
export const missedOf = (old: StageRead | undefined, prNo: string, code = ''): StageRead => {
  const gone = goneOf({ code }, '진행 단계를')
  return { prNo, row: !gone && old?.prNo === prNo ? old.row : undefined, failed: true, gone }
}

const BUYING = { RECOMMEND: '업체 추천', RFQ: '견적 요청', REPLY: '업체 회신', COMPARE: '견적 비교', ERP_TRANSFER: 'ERP 전송' }

// U-021의 stage는 마지막으로 끝낸 단계. 추천이 끝나기 전에는 실행 상태를 함께 봄.
export function lineProgress({ stage, evalRunStatus }: { stage?: string | null; evalRunStatus?: string | null }) {
  if (stage === null) {
    if (evalRunStatus === 'FAILED') return '업체 추천 실패'
    if (evalRunStatus === 'STOPPED') return '업체 추천 중단'
    if (evalRunStatus === 'DONE') return '업체 추천 완료'
    if (evalRunStatus) return '업체 추천 진행 중'
    return '업체 추천 완료 전'
  }
  const label = BUYING[stage as keyof typeof BUYING]
  return label ? `${label} 완료` : '진행 단계를 확인할 수 없어요.'
}
// 구매요청 상태마다 끝낸 단계 수
const REQUESTING: Record<string, number> = { DRAFTING: 0, ANSWER_WAIT: 0, CONFIRM_WAIT: 1, CORRECTION_WAIT: 1, SUBMITTING: 2, RESULT_WAIT: 2, REGISTERED: 3 }

// 요청자에게는 ERP 등록까지만 보여 줌. 그 뒤의 진행은 채팅으로 물어봄
export function stagesOf(channel: Channel, status: string, stage: string | null = null) {
  if (channel === 'REQUESTER') return status in REQUESTING ? { steps: ['요청 정리', '등록 확인', 'ERP 등록'], done: REQUESTING[status] } : undefined
  // stage는 끝난 단계. 추천이 끝나기 전에는 null
  return status === 'REGISTERED' ? { steps: Object.values(BUYING), done: Object.keys(BUYING).indexOf(stage!) + 1 } : undefined
}

type At = { status: string; versionNo: number }
export const FINAL = ['REGISTERED', 'CANCELLED', 'DELETED']
export const EDITABLE = ['DRAFTING', 'ANSWER_WAIT', 'CONFIRM_WAIT', 'CORRECTION_WAIT'] // 등록 전이라 고치거나 취소할 수 있음
export const WAITING = ['SUBMITTING', 'RESULT_WAIT']

// 등록을 누른 뒤의 상태(seen)는 초안을 다시 읽기 전에 먼저 알게 됨. 끝난 상태가 아니면 같은 버전에만 맞음
export const statusNow = (draft?: At, seen?: At) => {
  if (draft && FINAL.includes(draft.status)) return draft.status
  if (draft && WAITING.includes(draft.status) && seen?.status === 'CORRECTION_WAIT') return draft.status // 거절된 뒤 다른 창에서 다시 등록함
  return seen && (FINAL.includes(seen.status) || seen.versionNo === draft?.versionNo) ? seen.status : draft?.status
}
