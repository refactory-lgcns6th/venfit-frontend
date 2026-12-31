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
  UNROUTED_EVENT: '연결할 곳을 찾지 못한 일',
}
export type Notification = { notificationId: string; kind: string; message: string; targetRef?: { purchaseRequestLineIds?: string[] } | null; purchaseRequestId?: string; createdAt: string; readAt?: string | null }

export const titleOf = (n: Notification) => KINDS[n.kind] ?? '알림'

// 품목마다 대화가 따로 있어, 알림이 한 품목을 가리키면 그 품목의 대화만 찾음(U-003)
export function searchOf({ targetRef }: Pick<Notification, 'targetRef'>, pr: { erpPrNo: string; lines: { purchaseRequestLineId: string; erpItemCode: string | null; itemName: string }[] }) {
  const ids = targetRef?.purchaseRequestLineIds
  const line = ids?.length === 1 ? pr.lines.find((l) => l.purchaseRequestLineId === ids[0]) : undefined
  return { prNo: pr.erpPrNo, ...(line && { itemName: line.itemName }), ...(line?.erpItemCode && { itemCode: line.erpItemCode }) }
}

// 최근 순으로 둠. 읽음 처리보다 늦게 온 옛 응답이 다시 안 읽음으로 되돌리지 않게 함
export function merge(fresh: Notification[], old: Notification[]) {
  const rows = new Map(old.map((n) => [n.notificationId, n]))
  for (const n of fresh) rows.set(n.notificationId, { ...n, readAt: n.readAt ?? rows.get(n.notificationId)?.readAt })
  return [...rows.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

// 더 보기로 이어 받을 자리. 기다리는 사이 자리가 바뀌었으면 그대로 두고,
// 새 첫 쪽이 가진 것과 이어지지 않으면(joined) 사이가 비어 있어 거기서부터 다시 받음
export const cursorAfter = (old: string | null, after: string, next: string | null, joined: boolean) =>
  after ? (old === after ? next : old) : joined ? old : next

const TOASTS = 3 // 한꺼번에 와도 화면을 덮지 않게 함. 나머지는 목록에 있음

// 누르려던 알림의 자리가 바뀌지 않게 새 알림은 뒤에 붙임. held면 있던 것을 밀어내지 않음
export function stack(all: Notification[], fresh: Notification[], held: boolean) {
  const next = [...all, ...fresh.slice(0, TOASTS).reverse()]
  return held ? next.slice(0, Math.max(all.length, TOASTS)) : next.slice(-TOASTS)
}
