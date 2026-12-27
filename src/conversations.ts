export type ConversationSummary = {
  conversationId: string
  lastActiveAt: string
  isReadOnly: boolean
  linkStatus: 'LINKED' | 'BEFORE_REGISTRATION' | 'ITEM_UNIDENTIFIED' | 'UNVERIFIED'
  prNos: string[]
  items: { itemCode: string | null; itemName: string }[]
  hasActiveWork: boolean
}

const LINK = { LINKED: '연결됨', BEFORE_REGISTRATION: '등록 전', ITEM_UNIDENTIFIED: '품목 미식별', UNVERIFIED: '연결 미확인' }
const more = (list: string[], unit: string) => list.length > 1 ? `${list[0]} 외 ${list.length - 1}${unit}` : list[0]

export const titleOf = (c: ConversationSummary) => more(c.items.map((i) => i.itemName), '개') ?? (c.linkStatus === 'BEFORE_REGISTRATION' ? '새 대화' : '품목 미확인 대화')
export const linkOf = (c: ConversationSummary) => [more(c.prNos, '건'), (!c.prNos.length || c.linkStatus === 'UNVERIFIED') && LINK[c.linkStatus]].filter(Boolean).join(' · ')

// 서버 시각은 UTC. 오늘은 시각, 그 전은 날짜로 보여 줌
export function whenOf(iso: string, now = new Date()) {
  const at = new Date(iso)
  const day = (d: Date) => d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' })
  return day(at) === day(now)
    ? at.toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit' })
    : at.toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', ...(day(at).slice(0, 4) !== day(now).slice(0, 4) && { year: 'numeric' }) })
}

// 새로 받은 쪽을 우선하고 최근 순으로 둠
export const merge = (fresh: ConversationSummary[], old: ConversationSummary[]) =>
  [...new Map([...old, ...fresh].map((c) => [c.conversationId, c])).values()].sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt))
