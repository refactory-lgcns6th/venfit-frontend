import { api } from './api.ts'
import { keyFor } from './hold.ts'
import { keepUnsent, unsentOf } from './unsent.ts'

export type Action = 'EXTEND' | 'REVIEW_RECEIVED' | 'SEARCH_MORE'
type Decision = { action: Action; rfqVendorIds: string[]; newDeadlineAt?: string; reason: string }

const keys = new Map<string, string>() // 응답을 못 받으면 같은 키로 다시 보냄
const saves = new Map<string, Promise<void>>() // 저장 중 다시 연 창도 같은 결과를 기다림

export async function saveDecision(empNo: string, path: string, request: Decision, onChanged: () => void, onSearchMore?: () => void) {
  const body = { ...request, reason: request.reason.trim() }
  const about = empNo + path + JSON.stringify(body)
  let pending = saves.get(about)
  if (!pending) {
    pending = api('POST', path, { body, idempotencyKey: keyFor(keys, about) }).then(() => {
      keys.delete(about)
      onChanged()
      if (body.action === 'SEARCH_MORE') onSearchMore!()
    }).finally(() => saves.delete(about))
    saves.set(about, pending)
  }
  await pending
  // 창을 닫은 뒤 새로 쓴 사유는 이전 요청의 응답으로 지우지 않음
  if (unsentOf(empNo, path) === request.reason) keepUnsent(empNo, path, '')
}
