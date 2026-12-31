import { closedOf, type Closed } from './recommend.ts'
import type { Rfq } from './rfq'

export type HoldAction = { type: 'HOLD' | 'RESUME'; target: string; scope: 'LINE' | 'PR' }

// 명세(U-002)에 정한 모양만 받음. 다른 안내는 답변 문장으로 충분함
export const isHold = (a: { type?: unknown; target?: unknown; scope?: unknown }): a is HoldAction =>
  (a.type === 'HOLD' || a.type === 'RESUME') && typeof a.target === 'string' && (a.scope === 'LINE' || a.scope === 'PR')

export const pathOf = ({ target, scope }: HoldAction, type: HoldAction['type']) =>
  `/${scope === 'LINE' ? 'purchase-request-lines' : 'purchase-requests'}/${encodeURIComponent(target)}/${type === 'HOLD' ? 'hold' : 'resume'}`

// 카드에 품목명을 보여 줄 수 없어, 한 답변에 품목이 둘 이상이면 품목 버튼을 만들지 않음
export function pressable(holds: HoldAction[]) {
  const lines = new Set(holds.filter((h) => h.scope === 'LINE').map((h) => h.target))
  return lines.size > 1 ? holds.filter((h) => h.scope === 'PR') : holds
}

// 같은 사유로 다시 누르면 같은 요청이고, 사유를 고치면 새 요청임
export function keyFor(keys: Map<string, string>, reason: string) {
  if (!keys.has(reason)) keys.set(reason, crypto.randomUUID())
  return keys.get(reason)!
}

// 업무가 끝난 이유. 품목은 U-022, 구매요청 전체는 U-021로 읽음. 품목이 따로 삭제된 것은 구매요청 전체의 이유가 아님
export const endedOf = (scope: HoldAction['scope'], detail: Closed & { lines?: Closed[] }) =>
  scope === 'LINE' ? closedOf(detail) : closedOf(detail.lines?.find((l) => l.closedReason === 'PR_DELETED') ?? {})

export type Hold = { reason?: string }
// 보류한 사유는 U-022에 없고 메일 초안(U-052)에 품목의 사유로 옴. 통지 메일은 보류와 상관없이 나가므로 뺌
export const reasonFrom = (rfq: Rfq | null) => rfq?.vendors.flatMap((v) => v.drafts).find((d) => d.kind !== 'NOTICE_MAIL')?.draftId

// 보류나 재개를 누른 것을 이 화면과 다른 탭에 함께 알림
const HOLDS = 'venfit-holds'
export function tellHold() {
  const tabs = new BroadcastChannel(HOLDS)
  tabs.postMessage('')
  tabs.close()
}
export function onHold(run: () => void) {
  const tabs = new BroadcastChannel(HOLDS)
  tabs.onmessage = run
  return () => tabs.close()
}
