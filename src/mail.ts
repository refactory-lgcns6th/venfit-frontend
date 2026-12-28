// U-052
export type Mail = {
  versionNo: number
  payloadHash: string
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
}

// 고치는 중인 값. base는 고치기 시작한 판
export type Edit = { base: string; to: string; subject: string; body: string }

export const editOf = (m: Mail): Edit => ({ base: m.payloadHash, to: m.to[0] ?? '', subject: m.subject, body: m.body })

// 응답을 못 받았어도 저장됐는지 앎
export const isSaved = (m: Mail, e: Edit) => m.payloadHash !== e.base && (m.to[0] ?? '') === e.to && m.subject === e.subject && m.body === e.body

const STATUS: Record<string, string> = {
  WRITING: '작성 중', CONDITION_WAIT: '조건 확인 대기', LEGAL_REVIEW: '법률 검토 중', ACK_WAIT: '사유 확인 대기', APPROVAL_WAIT: '승인 대기', HOLD: '보류', EXECUTING: '발송 중', DONE: '발송 완료', CLOSED: '종료', SUPERSEDED: '새 초안으로 바뀜',
}
const FIELD: Record<string, string> = { to: '받는 사람', subject: '제목', body: '본문', attachments: '첨부' }
const RECIPIENT: Record<string, string> = {
  VENDOR_NOT_REGISTERED: 'ERP에 없는 거래처예요. ERP에 거래처와 담당자 이메일을 등록해야 보낼 수 있어요.',
  EMAIL_NOT_MATCHED: 'ERP에 등록된 담당자 이메일과 달라요. 받는 사람을 고치거나 이 주소를 ERP에 등록해야 보낼 수 있어요.',
  CHECK_FAILED: 'ERP에 등록된 주소인지 확인하지 못했어요.',
}

export function noticeOf(m: Mail) {
  const unsent = !['EXECUTING', 'DONE', 'CLOSED', 'SUPERSEDED'].includes(m.status)
  return {
    status: STATUS[m.status] ?? '확인 안 됨',
    unsent,
    editable: ['WRITING', 'APPROVAL_WAIT', 'LEGAL_REVIEW', 'ACK_WAIT'].includes(m.status),
    // 보낸 뒤에는 ERP 주소가 바뀌어도 할 일이 없음
    recipient: !unsent ? undefined : !m.to.length && m.recipientCheck !== 'VENDOR_NOT_REGISTERED' ? '등록된 업체 주소가 없어요. 받는 사람을 넣어야 보낼 수 있어요.' : RECIPIENT[m.recipientCheck ?? ''],
    uncertain: unsent && m.recipientCheck === 'CHECK_FAILED',
    reapproval: m.needsReapproval ? `승인한 뒤 내용이 바뀌어 다시 승인해야 해요.${m.changesFromLastApproved?.length ? ` 바뀐 곳: ${m.changesFromLastApproved.map((f) => FIELD[f] ?? f).join(', ')}` : ''}` : undefined,
    fallback: !m.isFallbackModel ? undefined : m.fallbackAckAt ? '대체 모델이 쓴 초안이에요. 담당자가 내용을 확인했어요.' : `대체 모델이 쓴 초안이에요.${unsent ? ' 승인하기 전에 내용을 확인해야 해요.' : ''}`,
  }
}
