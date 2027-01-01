import assert from 'node:assert/strict'
import { test } from 'node:test'
import { alertTargets, endedOf, isHold, keyFor, onHold, pathOf, pressable, readDetail, readHolds, reasonFrom, tellHold, type HoldAction } from './hold.ts'
import type { Rfq } from './rfq.ts'

test('범위에 따라 품목행과 구매요청 API를 나눠 부름', () => {
  assert.equal(pathOf({ type: 'HOLD', target: 'a/1', scope: 'LINE' }, 'HOLD'), '/purchase-request-lines/a%2F1/hold')
  assert.equal(pathOf({ type: 'HOLD', target: 'p', scope: 'PR' }, 'RESUME'), '/purchase-requests/p/resume')
})

test('범위나 대상을 모르면 버튼을 만들지 않음', () => {
  assert.equal(isHold({ type: 'HOLD', target: 'a', scope: 'PR' }), true)
  assert.equal(isHold({ type: 'HOLD', target: 'a' }), false)
  assert.equal(isHold({ type: 'HOLD', target: { id: 'a' }, scope: 'LINE' }), false)
  assert.equal(isHold({ type: 'SUBMIT', target: 'a', scope: 'PR' }), false)
})

test('한 답변에 다른 품목이 둘 이상이면 품목 버튼을 만들지 않음', () => {
  const a: HoldAction = { type: 'HOLD', target: 'a', scope: 'LINE' }
  const b: HoldAction = { ...a, target: 'b' }
  const pr: HoldAction = { type: 'HOLD', target: 'p', scope: 'PR' }
  assert.deepEqual(pressable([a, pr]), [a, pr])
  assert.deepEqual(pressable([a, { ...a }]), [a, a])
  assert.deepEqual(pressable([a, b, pr]), [pr])
})

test('사유가 같을 때만 같은 중복 방지 키를 씀', () => {
  const keys = new Map<string, string>()
  const first = keyFor(keys, '예산 확인')
  assert.notEqual(keyFor(keys, '일정 변경'), first)
  assert.equal(keyFor(keys, '예산 확인'), first)
})

test('부분 조회 후 다시 읽으면 최신 기준 시각을 표시하고 부분 조회 안내를 해제함', async (t) => {
  const lines = [{ purchaseRequestLineId: 'a', lineNo: 1, itemName: '볼트', onHold: false }]
  const saved = '2026-12-28T01:00:00Z'
  const latest = '2026-12-28T01:05:00Z'
  const responses = [
    { data: { erpPrNo: 'PR-1', lines, asOf: saved }, meta: { partial: true, failedSources: ['ERP'] } },
    { data: { erpPrNo: 'PR-1', lines, asOf: latest } },
  ]
  t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()))
  const read = () => readDetail('p', new AbortController().signal)
  const first = await read()
  assert.equal(first.partial, true)
  assert.equal(first.pr.asOf, saved)
  const refreshed = await read()
  assert.equal(refreshed.partial, false)
  assert.equal(refreshed.pr.asOf, latest)
})

test('담당 변경 후 요청자용 응답이 오면 보류 기록을 읽기 전에 상세를 가림', async (t) => {
  const lines = [{ lineNo: 1, itemName: '볼트', onHold: true }, { lineNo: 2, itemName: '너트', onHold: false }]
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: { erpPrNo: 'PR-1', lines } }))
  await assert.rejects(readDetail('p', new AbortController().signal), { code: 'NOT_FOUND' })
  assert.equal(fetch.mock.callCount(), 1)
})

test('알림 대상은 품목명 대신 행 ID로 구분하고 조회되지 않은 행은 한 번만 셈', () => {
  const lines = [
    { purchaseRequestLineId: 'a', lineNo: 1, itemName: '볼트', onHold: false },
    { purchaseRequestLineId: 'b', lineNo: 2, itemName: '볼트', onHold: false, closedReason: 'LINE_DELETED' },
    { purchaseRequestLineId: 'c', lineNo: 3, itemName: '너트', onHold: true },
  ]
  const { targets, missing } = alertTargets(lines, ['b', 'c', 'd', 'd'])
  assert.deepEqual(lines.filter((line) => targets.has(line.purchaseRequestLineId)).map((line) => line.lineNo), [2, 3])
  assert.equal(missing, 1)
  assert.equal(alertTargets(lines, []).missing, 0)
})

test('구매요청이 삭제됐을 때만 구매요청 전체가 끝난 이유로 봄', () => {
  const at = { closedAt: '2026-12-28T01:00:00Z' }
  assert.match(endedOf('LINE', { closedReason: 'LINE_DELETED', ...at })!, /이 품목이 삭제돼.*삭제 시각/)
  assert.match(endedOf('PR', { lines: [{}, { closedReason: 'PR_DELETED', ...at }] })!, /구매요청이 삭제돼.*삭제 시각/)
  assert.deepEqual([endedOf('PR', { lines: [{ closedReason: 'LINE_DELETED', ...at }] }), endedOf('PR', {}), endedOf('LINE', {})], [undefined, undefined, undefined])
})

test('보류한 사유는 통지 메일이 아닌 초안에서 읽음', () => {
  const rfq = (...kinds: string[]) => ({ vendors: [{ drafts: [] }, { drafts: kinds.map((kind) => ({ draftId: `d-${kind}`, kind, status: 'DONE' })) }] }) as unknown as Rfq
  assert.equal(reasonFrom(rfq('NOTICE_MAIL', 'RFQ_MAIL')), 'd-RFQ_MAIL')
  assert.deepEqual([reasonFrom(rfq('NOTICE_MAIL')), reasonFrom(null)], [undefined, undefined])
})

test('전체 재개 뒤에도 이전 페이지에 남은 개별 보류를 읽고 이미 재개한 품목은 뺌', async (t) => {
  const pages = [
    { data: [{ kind: 'RESUME' }, { kind: 'RESUME', purchaseRequestLineId: 'b' }], meta: { nextCursor: '2' } },
    { data: [{ kind: 'HOLD' }, { kind: 'HOLD', purchaseRequestLineId: 'a', detail: { reason: '예산 확인' } }, { kind: 'HOLD', purchaseRequestLineId: 'b' }] },
  ]
  t.mock.method(globalThis, 'fetch', async (url: string) => Response.json(pages[url.endsWith('?cursor=2') ? 1 : 0]))
  const lines = [
    { purchaseRequestLineId: 'a', lineNo: 1, itemName: '볼트', onHold: true },
    { purchaseRequestLineId: 'b', lineNo: 2, itemName: '너트', onHold: false },
  ]
  const read = () => readHolds('pr', { erpPrNo: 'PR-1', lines }, new AbortController().signal)
  const holds = await read()
  assert.deepEqual([...holds.keys()], ['a'])
  assert.equal(holds.get('a')?.detail?.reason, '예산 확인')
  lines[1].onHold = true
  await assert.rejects(read(), /보류 상태가 바뀌었어요/)
})

test('보류나 재개를 누르면 열려 있는 화면마다 알리고, 닫은 화면에는 알리지 않음', async () => {
  let gone = 0
  onHold(() => gone++)()
  const stops: (() => void)[] = []
  const heard = [0, 1].map(() => new Promise<void>((done) => stops.push(onHold(done))))
  tellHold()
  await Promise.all(heard)
  for (const stop of stops) stop()
  assert.equal(gone, 0)
})
