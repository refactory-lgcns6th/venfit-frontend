import type { ApiError } from './api'
import { day, NAMES, won } from './quote.ts'
import type { Stuck } from './useTask'

// U-052의 legalReview
export type Review = {
  reviewRating: string
  reasonText: string
  requiresRiskAck: boolean
  facts: { name: string; value: string }[]
  revisionSuggestion?: string | null
  missingInfo: string[]
  legalRefs: { legalChunkId: string; articleNo: string | null; docTitle: string; docVersion: string; effectiveDate: string | null; sourceUrl: string | null; excerpt: string }[]
}

// U-052
export type Mail = {
  draftVersionId: string
  kind: string
  versionNo: number
  payloadHash: string | null // 아직 쓰지 않은 초안에는 없음
  to: string[]
  recipientCheck: string | null
  subject: string
  body: string
  attachments: unknown[]
  status: string
  holdReason: string | null
  needsReapproval: boolean
  changesFromLastApproved: string[] | null
  isFallbackModel: boolean
  fallbackAckAt: string | null
  approvals: { decision: string; approvedPayloadHash: string }[]
  priceCutRequested: boolean
  legalReview: Review | null
}

// U-117의 발송 이력
export type Send = { executionId: string; approvalId: string; status: string; externalRef: string | null; startedAt: string }

// U-148에 쓸 값. 담당자가 직접 확인한 발송 결과
export type Found = { sent?: boolean; sentAt: string; messageId: string; closed: boolean; note: string }

// 고치는 중인 값. base는 고치기 시작한 판
export type Edit = { base: string | null; to: string; subject: string; body: string }

export const editOf = (m: Mail): Edit => ({ base: m.payloadHash, to: m.to[0] ?? '', subject: m.subject, body: m.body })

// 응답을 못 받았어도 저장됐는지 앎
export const isSaved = (m: Mail, e: Edit) => m.payloadHash !== e.base && (m.to[0] ?? '') === e.to && m.subject === e.subject && m.body === e.body

export const STATUS: Record<string, string> = {
  WRITING: '작성 중', CONDITION_WAIT: '조건 확인 대기', LEGAL_REVIEW: '법률 검토 중', ACK_WAIT: '사유 확인 대기', APPROVAL_WAIT: '승인 대기', HOLD: '보류', EXECUTING: '발송 중', DONE: '발송 완료', CLOSED: '종료', SUPERSEDED: '새 초안으로 바뀜',
}
const FIELD: Record<string, string> = { to: '받는 사람', subject: '제목', body: '본문', attachments: '첨부' }
const RECIPIENT: Record<string, string> = {
  VENDOR_NOT_REGISTERED: 'ERP에 없는 거래처예요. ERP에 거래처와 담당자 이메일을 등록해야 보낼 수 있어요.',
  EMAIL_NOT_MATCHED: 'ERP에 등록된 담당자 이메일과 달라요. 받는 사람을 고치거나 이 주소를 ERP에 등록해야 보낼 수 있어요.',
  CHECK_FAILED: 'ERP에 등록된 주소인지 확인하지 못했어요.',
}

export const notSent = (status: string) => ['FAILED', 'REJECTED', 'NOT_PROCESSED'].includes(status)

// 통지 메일은 ERP에서 견적요청을 취소하기 전에만 나감
export const unsentOfKind = (kind?: string) => kind === 'NOTICE_MAIL' ? ' ERP에서 견적요청을 이미 취소했다면 이 메일은 보낼 수 없어요. ERP에서 견적요청 상태를 확인해 주세요.' : ''

// U-054의 status. 보내지 못한 것이 확실할 때만 다시 승인하게 함
export const sentOf = (status: string, kind?: string) =>
  status === 'SUCCEEDED' ? { text: '승인했어요. 메일을 보냈어요.' }
    : notSent(status) ? { text: `메일을 보내지 못했어요.${unsentOfKind(kind)}`, error: true }
      : { text: '승인했지만 메일이 나갔는지 아직 확인하지 못했어요. 확인될 때까지 다시 보내지 않아요.' }

// U-058의 status
export const checkedOf = (status: string) =>
  status === 'SUCCEEDED' ? { text: '메일이 나간 것을 확인했어요.' }
    : notSent(status) ? { text: '메일이 나가지 않은 것을 확인했어요.', error: true }
      : { text: '아직 발송 결과를 확인하지 못했어요. 잠시 뒤 다시 확인해 주세요.' }

export const resolvePath = ({ executionId }: Send) => `/mail-sends/${encodeURIComponent(executionId)}/resolve`
export const seoulNow = (now = new Date()) => now.toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16).replace(' ', 'T')

export const earliestOf = ({ startedAt }: Pick<Send, 'startedAt'>) => seoulNow(new Date(Date.parse(startedAt) - 600_000)) // 서버끼리 시계가 다를 수 있어 10분은 봐줌

export const missingOf = (f: Found, { externalRef, startedAt }: Pick<Send, 'externalRef' | 'startedAt'>, now?: Date) =>
  f.sent === undefined ? '메일이 나갔는지 골라 주세요.'
    : f.sent && !f.sentAt ? '보낸 시각을 넣어 주세요.'
      : f.sent && f.sentAt > seoulNow(now) ? '보낸 시각은 지금보다 늦을 수 없어요.'
        : f.sent && f.sentAt < earliestOf({ startedAt }) ? '보낸 시각이 메일을 승인한 시각보다 빨라요. 다시 확인해 주세요.'
          : f.sent && !externalRef && !f.messageId.trim() ? '메일 번호를 넣어 주세요. 번호가 없으면 업체의 회신을 연결할 수 없어요.'
            : !f.sent && !f.closed ? 'ERP에 남은 메일이 없는지 확인해 주세요.'
              : f.note.trim().length < 10 ? '확인한 근거를 10자 이상 써 주세요.' : undefined

// 고른 쪽의 값만 보냄. 시각은 한국 시간으로 넣은 값
export const resolutionOf = (f: Found, { externalRef }: Pick<Send, 'externalRef'>) => ({
  resolution: f.sent ? 'CONFIRMED_SENT' : 'CONFIRMED_NOT_SENT',
  ...(f.sent ? { sentAt: `${f.sentAt}:00+09:00`, ...(!externalRef && { messageId: f.messageId.trim() }) } : { documentClosed: f.closed }),
  evidenceNote: f.note.trim(),
})

// 고른 값과 달라도 ERP에서 확인된 결과가 저장됨
export const resolvedOf = (status: string, sent?: boolean, erpLookupStatus?: string, closed?: boolean) =>
  status === 'SUCCEEDED' ? { text: sent ? '메일이 나간 것으로 정했어요.' : 'ERP에서 메일이 나간 것이 확인돼서 나간 것으로 저장했어요.' }
    : notSent(status) && !sent && erpLookupStatus === 'QUEUED' ? { text: `메일이 나가지 않은 것으로 정했지만, ERP에 보내기 전인 메일이 남아 있어요. ${closed ? '나가지 않게 ERP에서 닫아 주세요.' : '두 번 나가지 않게 ERP에서 닫은 뒤에 다시 승인해 주세요.'}`, error: true }
      : notSent(status) ? { text: sent ? 'ERP에서 메일이 나가지 않은 것이 확인돼서 나가지 않은 것으로 저장했어요.' : '메일이 나가지 않은 것으로 정했어요.', error: sent }
        : checkedOf(status)

const REFUSED: Record<string, string> = {
  VERSION_MISMATCH: '그사이 메일이 바뀌어 보내지 않았어요. 지금 내용을 확인해 주세요.',
  RECIPIENT_NOT_ALLOWED: '보낼 수 없는 주소라 보내지 않았어요. 받는 사람을 확인해 주세요.',
  BUYER_HOLD: '보류 중인 업무라 보내지 않았어요. 재개한 뒤 다시 승인해 주세요.',
  LINE_CLOSED: '끝난 업무라 보내지 않았어요.',
  LEGAL_REVIEW_REQUIRED: '법률 근거를 아직 검토하지 않아 보내지 않았어요.',
  LEGAL_ACK_REQUIRED: '검토 결과의 사유를 아직 확인하지 않아 보내지 않았어요.',
  TARGET_NOT_APPROVED: '협상 목표가 바뀌었거나 협상이 끝나서 보내지 않았어요.',
  SEND_LIMIT_REACHED: '이 업체에 보낼 수 있는 횟수를 모두 써서 보내지 않았어요.',
  ERP_NOT_READY: 'ERP에서 구매요청이 아직 승인되지 않아 메일을 보내지 않았어요. ERP 승인이 끝나면 이 메일을 다시 승인해 주세요.',
}
export const unsure = ({ code }: Pick<ApiError, 'code'>) => code === 'NETWORK' || code === 'UNKNOWN' // 서버가 받았는지 모름
// 나가지 않은 것이 확실해 다음 승인을 새 요청으로 보내도 됨. 키가 충돌하면 앞 요청의 결과를 모르므로 키를 바꾸지 않음
export const renewable = (e: Pick<ApiError, 'code'>) => !unsure(e) && e.code !== 'IDEMPOTENCY_CONFLICT'
export const isEnded = ({ code, details }: Pick<ApiError, 'code' | 'details'>) => code === 'ERP_NOT_READY' && details.includes('CLOSED')
export const refusedOf = (e: Pick<ApiError, 'code' | 'message' | 'details'>) => unsure(e) ? '승인이 전해졌는지 확인하지 못했어요. 지금 표시된 상태를 확인해 주세요.'
  : isEnded(e) ? 'ERP에서 종결된 구매요청이라 메일을 보내지 않았어요.'
    : e.code === 'VENDOR_NOT_ELIGIBLE' ? `메일을 보내지 않았어요. 사유: ${e.message}` // 거래 중지, 대상 해제 같은 까닭은 서버 문장으로만 구분됨
      : REFUSED[e.code] ?? e.message

export function noticeOf(m: Mail) {
  const unsent = !['EXECUTING', 'DONE', 'CLOSED', 'SUPERSEDED'].includes(m.status)
  const hold = m.kind === 'NOTICE_MAIL' ? null : m.holdReason // 보류한 채 삭제돼도 통지 메일은 보낼 수 있음
  const needsAck = unsent && m.isFallbackModel && !m.fallbackAckAt
  return {
    status: STATUS[m.status] ?? '확인 안 됨',
    unsent,
    waiting: m.status === 'EXECUTING',
    needsAck,
    hold,
    rejected: m.status === 'WRITING' && m.approvals.some((a) => a.decision === 'REJECTED' && a.approvedPayloadHash === m.payloadHash),
    rejectable: ['APPROVAL_WAIT', 'LEGAL_REVIEW', 'ACK_WAIT'].includes(m.status),
    sendable: m.status === 'APPROVAL_WAIT' && !!m.to.length && ['MATCHED', 'NOT_APPLICABLE'].includes(m.recipientCheck ?? '') && !hold && !needsAck && !(m.priceCutRequested && !m.legalReview),
    empty: !m.payloadHash,
    editable: !!m.payloadHash && ['WRITING', 'APPROVAL_WAIT', 'LEGAL_REVIEW', 'ACK_WAIT'].includes(m.status),
    // 보낸 뒤에는 ERP 주소가 바뀌어도 할 일이 없음
    recipient: !unsent ? undefined : !m.to.length && m.recipientCheck !== 'VENDOR_NOT_REGISTERED' ? `${m.recipientCheck === 'CHECK_FAILED' ? 'ERP에 등록된 업체 주소를 확인하지 못했어요.' : '등록된 업체 주소가 없어요.'} 받는 사람을 넣어야 보낼 수 있어요.` : RECIPIENT[m.recipientCheck ?? ''],
    uncertain: unsent && m.recipientCheck === 'CHECK_FAILED',
    reapproval: m.needsReapproval ? `승인한 뒤 내용이 바뀌어 다시 승인해야 해요.${m.changesFromLastApproved?.length ? ` 바뀐 곳: ${m.changesFromLastApproved.map((f) => FIELD[f] ?? f).join(', ')}` : ''}` : undefined,
    fallback: !m.isFallbackModel ? undefined : m.fallbackAckAt ? '대체 모델이 쓴 초안이에요. 담당자가 내용을 확인했어요.' : `대체 모델이 쓴 초안이에요.${unsent ? ' 승인하기 전에 내용을 확인해야 해요.' : ''}`,
  }
}

const RATING: Record<string, string> = { OK: '문제를 찾지 못했어요', CAUTION: '주의할 점이 있어요', RISK: '위험할 수 있어요', UNDETERMINED: '근거가 부족해 판단하지 못했어요' }

// U-079, U-080. 고치면 새 판이 돼 검토도 다시 받음
export function legalOf(m: Mail) {
  const unsent = ['APPROVAL_WAIT', 'LEGAL_REVIEW', 'ACK_WAIT'].includes(m.status)
  const review = m.legalReview
  return {
    shown: !!review || (m.priceCutRequested && unsent),
    review,
    rating: review && (RATING[review.reviewRating] ?? '확인 안 됨'),
    asking: unsent && m.priceCutRequested && !review,
    elsewhere: m.status === 'LEGAL_REVIEW' && !review, // 다른 화면에서 요청했거나 검토가 멈췄을 수 있음
    again: unsent && m.priceCutRequested && !!review, // 요청하면 서버가 앞 결과와 사유 확인을 지움
    needsAck: m.status === 'ACK_WAIT' && !!review?.requiresRiskAck,
    acked: !!review?.requiresRiskAck && ['APPROVAL_WAIT', 'EXECUTING', 'DONE'].includes(m.status), // 확인한 시각은 응답에 없음
  }
}

const FACTS: Record<string, string> = { ...NAMES, targetAmount: '목표 금액', targetDeliveryDate: '목표 납기일', targetLeadDays: '목표 납기 일수' }
export const factsOf = (facts: Review['facts']) => facts.map(({ name, value }) => ({
  label: FACTS[name] ?? name,
  value: /Amount$|^unitPrice$/.test(name) ? won(value) : /Date$/.test(name) ? day(value) : /Days$/.test(name) ? `${value}일` : name === 'quotedQty' ? Number(value).toLocaleString('ko-KR') : value,
}))

const LEGAL_REFUSED: Record<string, string> = {
  NO_PRICE_CUT_REQUEST: '단가를 낮춰 달라는 내용이 없어서 법률 근거를 검토하지 않아도 돼요.',
  VERSION_MISMATCH: '그사이 메일이 바뀌었어요. 지금 내용을 확인해 주세요.',
}
export const legalRefusedOf = (e: { code: unknown; message: string }): Stuck =>
  typeof e.code !== 'string' || e.code === 'NETWORK' || e.code === 'UNKNOWN' ? { text: '검토 요청이 전해졌는지 확인하지 못했어요.', lost: true, recheck: true } : { text: LEGAL_REFUSED[e.code] ?? e.message }
