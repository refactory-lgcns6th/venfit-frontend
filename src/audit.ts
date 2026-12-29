import { receivedOf } from './reply.ts'
import { NAMES } from './quote.ts'
import type { Rfq } from './rfq'

// U-023. detail은 백엔드가 허용한 항목만 저장된 이름 그대로 옴
export type AuditRecord = {
  createdAt: string
  purchaseRequestLineId?: string
  kind: string
  actorKind: string
  actor: string | null
  targetType: string
  targetId: string
  toStatus?: string
  detail?: Detail
}
type Detail = {
  action?: string; decision?: string; late_decision?: string; deadline_action?: string; revoke_requested?: boolean; needs_buyer_reply?: boolean; resolution?: string; code?: string
  reason?: string; evidence_note?: string; new_deadline?: string; version_no?: number; receipt_no?: string
  vendor_id?: number; vendor_ids?: number[]; rfq_vendor_id?: string
  fields?: { name: string }[]
  receipts?: { rfq_vendor_id: string; receipt_no?: string }[]
}

const KIND: Record<string, string> = {
  PR_REGISTERED: 'ERP에 구매요청 등록', RECOMMEND_DONE: '업체 추천 완료', RFQ_TARGET_CONFIRMED: '견적요청 업체 확정', DRAFT_CREATED: '메일 초안 작성', APPROVED: '승인',
  MAIL_SENT: '메일 발송', REPLY_RECEIVED: '업체 회신 연결', QUOTE_EXTRACTED: '견적 내용 추출', COMPARISON_CREATED: '견적 비교표 작성', VENDOR_SELECTED: '업체 선정',
  ERP_TRANSFERRED: 'ERP 전송 완료', HOLD: '보류', RESUME: '재개',
}
const ACTION: Record<string, string> = { LATEST_QUOTE_CONFIRMED: '최신 견적 확정', SOURCE_SELECTED: '견적 PDF 선택', FIELDS_UPDATED: '견적 값 보완', LATE_DECIDED: '늦은 견적 반영 결정' }
const DEADLINE: Record<string, string> = { EXTEND: '회신 기한 연장', SEARCH_MORE: '회신 마감 뒤 업체 추가', REVIEW_RECEIVED: '받은 견적으로 진행' }
const LATE: Record<string, string> = { ACCEPTED: '늦은 견적 반영', DECLINED: '늦은 견적 제외' }

function titleOf({ kind, actor, targetType, toStatus, detail: d = {} }: AuditRecord) {
  if (kind === 'DRAFT_CREATED' && actor === 'negotiation.target.propose') return '협상 목표 초안 작성'
  if (kind !== 'STATUS_CHANGED') return KIND[kind] ?? '업무 기록'
  if (d.revoke_requested) return '승인 철회 요청'
  if (d.decision === 'WITHDRAWN' || toStatus === 'WITHDRAWN') return '승인 철회'
  if (d.needs_buyer_reply === false) return '업체에 답변 완료'
  if (d.code === 'RECIPIENT_NOT_ALLOWED') return '받는 사람 문제로 메일 발송 막힘'
  if (targetType === 'MAIL_MESSAGE') return '회신 후보에서 업체 제외'
  if (targetType === 'HANDOFF_RECEIPT') return 'ERP 전송 결과 확인'
  if (targetType === 'EXECUTION') return '메일 발송 결과 확인'
  if (toStatus?.includes('DELETED')) return 'ERP에서 삭제됨'
  return LATE[d.late_decision!] ?? DEADLINE[d.deadline_action!] ?? ACTION[d.action!] ?? '상태 변경'
}

// 이름을 모르는 업체와 코드로만 온 사유는 보여 주지 않음
export function recordOf(r: AuditRecord, vendors: Rfq['vendors'], me: { empNo: string; displayName: string }) {
  const d = r.detail ?? {}
  const nameOf = (id?: string | number) => vendors.find((v) => v.rfqVendorId === id || v.vendorId === id)?.vendorName
  const ids = d.vendor_ids ?? [d.rfq_vendor_id ?? d.vendor_id ?? (r.targetType === 'RFQ_VENDOR' ? r.targetId : undefined)]
  const receipts = (d.receipts ?? []).filter((x) => x.receipt_no).map((x) => [nameOf(x.rfq_vendor_id), `접수번호 ${x.receipt_no}`].filter(Boolean).join(' '))
  return {
    title: titleOf(r),
    who: r.actorKind !== 'USER' ? '벤핏' : r.actor === me.empNo ? me.displayName : r.actor ? `사번 ${r.actor}` : '담당자',
    lines: [
      ids.map(nameOf).filter(Boolean).join(', '),
      d.version_no && `${r.targetType === 'QUOTE_COMPARISON' ? '비교표' : '초안'} ${d.version_no}번째 버전`,
      d.fields && [...new Set(d.fields.map((f) => NAMES[f.name]).filter(Boolean))].join(', '),
      ...receipts,
      d.new_deadline && `새 기한 ${receivedOf(d.new_deadline)}`,
      d.receipt_no && `접수번호 ${d.receipt_no}`,
      d.reason && /[^A-Z_]/.test(d.reason) && `사유: ${d.reason}`,
      d.evidence_note && `확인한 근거: ${d.evidence_note}`,
    ].filter((x): x is string => !!x),
  }
}
