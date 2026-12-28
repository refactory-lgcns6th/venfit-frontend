import { api, type ApiError } from './api.ts'
import type { Draft } from './draft.ts'

export type Submission = { status: string; erpPrNo?: string | null; rejectReason?: string | null; rejectedLines?: { purchaseRequestLineId: string; reason: string }[]; lastCheckedAt?: string | null }

const pathOf = (purchaseRequestId: string) => `/purchase-requests/${encodeURIComponent(purchaseRequestId)}`

// U-018. 등록한 적이 없으면 undefined, 확인하지 못했으면 RESULT_WAIT
export async function submissionOf(purchaseRequestId: string, every = 2000): Promise<Submission | undefined> {
  try {
    for (let left = 5; ; left--) {
      const now = await api<Submission>('GET', `${pathOf(purchaseRequestId)}/submission`)
      if (now.status !== 'SUBMITTING' || !left) return now
      await new Promise((r) => setTimeout(r, every))
    }
  } catch (e) {
    const { code } = e as ApiError
    if (code === 'AUTH_REQUIRED') throw e
    return code === 'NOT_FOUND' ? undefined : { status: 'RESULT_WAIT' }
  }
}

// U-017. 오류가 나도 이미 등록됐을 수 있어 다시 보내지 않고 결과를 확인함
export async function submitDraft(purchaseRequestId: string, confirmedVersionNo: number, idempotencyKey: string, every?: number): Promise<{ failed?: ApiError; now?: Submission }> {
  let failed: ApiError | undefined
  await api('POST', `${pathOf(purchaseRequestId)}/submit`, { body: { confirmedVersionNo }, idempotencyKey }).catch((e: ApiError) => { failed = e })
  if (failed?.code === 'AUTH_REQUIRED') throw failed
  const now = await submissionOf(purchaseRequestId, every)
  // 권한이 없으면 등록 기록을 만들기 전에 거절되기도 함. 다시 보내지 않게 거절로 봄
  if (failed?.code === 'ERP_FORBIDDEN' && (!now || now.status === 'CORRECTION_WAIT')) return { failed, now: { status: 'CORRECTION_WAIT', rejectReason: failed.message } }
  return { failed, now }
}

// 다른 창에서 고치거나 등록한 내용까지 조회됐는지. 읽기 DB가 늦으면 화면의 옛 초안과 같은 것이 옴
export const caughtUp = (next: Draft, shown: Draft, now?: Submission) =>
  now?.status === 'REGISTERED' ? next.status === 'REGISTERED' || next.status === 'DELETED'
    : next.versionNo > shown.versionNo || next.status !== shown.status || (!!now && next.status !== 'CONFIRM_WAIT')
