import { closedOf, type Closed } from './recommend.ts'
import type { Rfq } from './rfq'
import { apiPage, apiPart, ApiError } from './api.ts'
import type { AuditRecord } from './audit'

export type HoldAction = { type: 'HOLD' | 'RESUME'; target: string; scope: 'LINE' | 'PR' }

export type HoldDetail = {
  erpPrNo: string
  asOf?: string
  lines: (Closed & {
    purchaseRequestLineId: string
    lineNo: number
    itemName: string
    onHold: boolean
    stage?: string | null
    evalRunStatus?: string | null
  })[]
}

export async function readDetail(requestId: string, signal: AbortSignal, lineId?: string) {
  const { data: pr, partial } = await apiPart<HoldDetail>(`/purchase-requests/${encodeURIComponent(requestId)}`, { signal })
  // 담당에서 빠진 뒤에도 본인 요청이면 U-021이 품목행 ID 없는 요청자용 응답을 돌려줌.
  if (!pr.lines?.length || pr.lines.some((line) => !line.purchaseRequestLineId || typeof line.onHold !== 'boolean') ||
    lineId && !pr.lines.some((line) => line.purchaseRequestLineId === lineId)) {
    throw new ApiError('NOT_FOUND', '')
  }
  const holds = await readHolds(requestId, pr, signal)
  return { requestId, pr, partial, holds }
}

// 같은 이름의 품목도 행 ID로 구분함. 조회되지 않은 행의 삭제 여부는 알 수 없음.
export function alertTargets(lines: HoldDetail['lines'], ids: readonly string[]) {
  const targets = new Set(ids)
  const found = new Set(lines.map((line) => line.purchaseRequestLineId))
  const missing = [...targets].filter((id) => !found.has(id)).length
  return { targets, missing }
}

// U-021은 두 범위 중 하나만 보류돼도 onHold임. U-023의 최신 기록을 범위마다 한 건씩 읽음.
export async function readHolds(requestId: string, detail: HoldDetail, signal: AbortSignal) {
  const active = detail.lines.filter((line) => !line.closedReason && !line.closedAt)
  const latest = new Map<string, AuditRecord>()
  if (!active.some((line) => line.onHold)) return latest
  const path = `/purchase-requests/${encodeURIComponent(requestId)}/audit-trail`
  let cursor: string | null = null
  do {
    const url: string = cursor ? `${path}?cursor=${encodeURIComponent(cursor)}` : path
    const page = await apiPage<AuditRecord>(url, { signal })
    if (page.partial || (cursor && page.nextCursor === cursor)) throw new ApiError('UNKNOWN', '보류 기록을 모두 확인하지 못했어요.')
    for (const r of page.items) {
      if (r.kind !== 'HOLD' && r.kind !== 'RESUME') continue
      const target = r.purchaseRequestLineId ?? requestId
      if (!latest.has(target)) latest.set(target, r)
    }
    cursor = page.nextCursor
    // 전체 보류보다 오래된 개별 보류도 남을 수 있음
    if (latest.has(requestId) && active.every((line) => !line.onHold || latest.has(line.purchaseRequestLineId))) break
  } while (cursor)
  for (const [target, record] of latest) if (record.kind === 'RESUME') latest.delete(target)
  if (active.some((line) => line.onHold !== (latest.has(requestId) || latest.has(line.purchaseRequestLineId)))) {
    throw new ApiError('UNKNOWN', '보류 상태가 바뀌었어요. 다시 확인해 주세요.')
  }
  return latest
}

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
