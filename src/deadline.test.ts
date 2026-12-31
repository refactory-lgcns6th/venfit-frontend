import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { saveDecision } from './deadline.ts'
import { keepUnsent, unsentOf } from './unsent.ts'

const empNo = 'E1'
const path = '/rfqs/r1/deadline-decisions'
const decision = { action: 'SEARCH_MORE' as const, rfqVendorIds: ['rv-2'], reason: '  추가 견적 필요  ' }

function delayedResponse() {
  let finish!: (response: Response) => void
  const promise = new Promise<Response>((resolve) => { finish = resolve })
  return { promise, finish }
}

beforeEach(() => {
  const saved = new Map<string, string>()
  Object.assign(globalThis, { document: { cookie: '' } })
  globalThis.sessionStorage = {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
    removeItem: (key: string) => void saved.delete(key),
  } as Storage
  keepUnsent(empNo, path, decision.reason)
})

test('저장 중 다시 연 창에서 같은 결정을 보내도 저장과 추가 추천은 한 번씩만 함', async (t) => {
  const response = delayedResponse()
  const post = t.mock.method(globalThis, 'fetch', () => response.promise)
  const changed = t.mock.fn()
  const search = t.mock.fn()
  const first = saveDecision(empNo, path, decision, changed, search)
  const reopened = saveDecision(empNo, path, { ...decision }, changed, search)
  assert.equal(post.mock.callCount(), 1)
  assert.equal(search.mock.callCount(), 0)
  response.finish(Response.json({ data: {} }))
  await Promise.all([first, reopened])
  assert.equal(changed.mock.callCount(), 1)
  assert.equal(search.mock.callCount(), 1)
  assert.equal(unsentOf(empNo, path), '')
})

test('응답 유실 뒤 같은 키로 재시도하고 성공 뒤에는 새 키를 씀', async (t) => {
  const keys: string[] = []
  t.mock.method(globalThis, 'fetch', async (_url: string, options: RequestInit) => {
    keys.push(new Headers(options.headers).get('Idempotency-Key')!)
    assert.equal(JSON.parse(String(options.body)).reason, decision.reason.trim())
    if (keys.length === 1) throw new TypeError('network')
    return Response.json({ data: {} })
  })
  const search = t.mock.fn()
  const submit = () => saveDecision(empNo, path, decision, () => {}, search)
  await assert.rejects(submit(), { code: 'NETWORK' })
  assert.equal(search.mock.callCount(), 0)
  assert.equal(unsentOf(empNo, path), decision.reason)
  await submit()
  assert.ok(keys[0])
  assert.equal(keys[1], keys[0])
  assert.equal(search.mock.callCount(), 1)
  await submit()
  assert.notEqual(keys[2], keys[0])
})

test('이전 결정의 응답이 늦게 와도 다시 연 창에서 쓴 사유를 보존함', async (t) => {
  const response = delayedResponse()
  t.mock.method(globalThis, 'fetch', () => response.promise)
  const pending = saveDecision(empNo, path, { ...decision, action: 'REVIEW_RECEIVED' }, () => {})
  keepUnsent(empNo, path, '새로 쓴 사유')
  response.finish(Response.json({ data: {} }))
  await pending
  assert.equal(unsentOf(empNo, path), '새로 쓴 사유')
})
