// 이벤트 이름과 알림 종류가 같음(U-032)
export const KINDS: Record<string, string> = {
  NEW_PR: '새 구매요청',
  PR_REGISTERED: '구매요청 등록',
  PR_DELETED: '구매요청 삭제',
  RECOMMEND_DONE: '업체 추천 완료',
  REPLY_STATUS: '견적 회신 현황',
  BUYER_REPLY_NEEDED: '답변이 필요한 업체 질문',
  SEND_LIMIT_REACHED: '메일 발송 한도 도달',
  LATE_QUOTE: '기한이 지나 온 견적',
  HUMAN_REVIEW: '확인이 필요한 일',
  UNROUTED_EVENT: '연결할 곳을 찾지 못한 회신',
}
export type Notification = { notificationId: string; kind: string; message: string; purchaseRequestId?: string; createdAt: string; readAt?: string | null }

export const titleOf = (n: Notification) => KINDS[n.kind] ?? '알림'

// 최근 순으로 둠. 읽음 처리보다 늦게 온 옛 응답이 다시 안 읽음으로 되돌리지 않게 함
export function merge(fresh: Notification[], old: Notification[]) {
  const rows = new Map(old.map((n) => [n.notificationId, n]))
  for (const n of fresh) rows.set(n.notificationId, { ...n, readAt: n.readAt ?? rows.get(n.notificationId)?.readAt })
  return [...rows.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}
