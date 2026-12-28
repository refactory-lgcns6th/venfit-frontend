import { api, type ApiError } from './api.ts'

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
  return { failed, now: await submissionOf(purchaseRequestId, every) }
}
