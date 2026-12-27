export type HoldAction = { type: 'HOLD' | 'RESUME'; target: string; scope: 'LINE' | 'PR' }

// 명세에 type과 target의 값이 없어 에이전트와 맞추기 전까지 이 모양만 받음. 다른 안내는 답변 문장으로 충분함
export const isHold = (a: { type?: unknown; target?: unknown; scope?: unknown }): a is HoldAction =>
  (a.type === 'HOLD' || a.type === 'RESUME') && typeof a.target === 'string' && (a.scope === 'LINE' || a.scope === 'PR')

export const pathOf = ({ target, scope }: HoldAction, type: HoldAction['type']) =>
  `/${scope === 'LINE' ? 'purchase-request-lines' : 'purchase-requests'}/${encodeURIComponent(target)}/${type === 'HOLD' ? 'hold' : 'resume'}`

// 같은 사유로 다시 누르면 같은 요청이고, 사유를 고치면 새 요청임
export function keyFor(last: { reason: string; key: string } | null, reason: string) {
  return last?.reason === reason ? last : { reason, key: crypto.randomUUID() }
}
