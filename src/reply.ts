export type Reply = {
  mailMessageId: string
  rfqVendorId: string | null
  replyType: string | null
  processStatus: string
  receivedAt: string
  isLate: boolean
  afterHandoff: boolean
  attachments: Attachment[]
}
type Attachment = { name: string; scanStatus: string; allowed: boolean; blockedReason?: string | null }
export type Candidate = { rfqId: string; rfqVendorId: string; vendorName?: string | null; clue: string; conflict?: string }
export type ReceivedMail = { sender: string | null; subject: string | null; bodyText: string | null; attachments: Attachment[]; rfqVendorId?: string | null; candidateBindings: Candidate[] }
export type Unlinked = { mailMessageId: string; sender: string | null; subject: string | null; receivedAt: string; processStatus: string; candidateBindings: Candidate[] }
export type Item = { erpPrNo: string | null; snapshot: { itemName?: string | null; qty?: number | string | null; uom?: string | null } | null } // U-051에서 쓰는 값

export const TYPES: Record<string, string> = { QUOTE: '견적', SUPPLEMENT: '보완', REVISED_QUOTE: '수정 견적', ACK: '수신 확인', QUESTION: '질문', DECLINE: '견적 거절', OTHER: '기타 회신' }

// 종류는 벤핏이 회신을 읽은 뒤에 정해짐
export const typeOf = ({ replyType }: Pick<Reply, 'replyType'>) => TYPES[replyType ?? ''] ?? '회신'

export const notesOf = (r: Pick<Reply, 'replyType' | 'processStatus' | 'isLate' | 'afterHandoff'>) => [
  r.processStatus === 'LINK_WAIT' && '이 업체가 보낸 회신인지 확인이 필요해요.', // 후보로만 올라 있음
  (['RECEIVED', 'PROCESSING'].includes(r.processStatus) || (r.processStatus === 'LINKED' && !r.replyType)) && '벤핏이 내용을 확인하고 있어요.',
  r.isLate && '회신 기한이 지난 뒤에 왔어요.',
  r.afterHandoff && 'ERP 전송 뒤에 왔어요.',
].filter((n) => n !== false)

// 같은 날 온 회신도 구분되게 시각까지 보임
export const receivedOf = (at: string) => new Date(at).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' })

export const labelOf = ({ erpPrNo, snapshot }: Item) => [erpPrNo ?? '구매요청 번호 없음', snapshot?.itemName ?? '품목명 없음', snapshot?.qty != null && `${snapshot.qty} ${snapshot.uom ?? ''}`.trim()].filter(Boolean).join(' · ')

export const unpicked = (rfqVendorIds: string[], replyType: string) => !rfqVendorIds.length ? '연결할 견적요청을 골라 주세요.' : !replyType ? '회신 종류를 골라 주세요.' : undefined

export const newestFirst = (list: Reply[]) => [...list].sort((a, b) => Date.parse(b.receivedAt) - Date.parse(a.receivedAt))
