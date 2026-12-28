import assert from 'node:assert/strict'
import { test } from 'node:test'
import { excludedOf, judgedOf, specOf, stateOf, type Run, type Vendor } from './recommend.ts'

const vendor: Vendor = { vendorId: 1, vendorName: '한빛정밀', isExistingSupplier: true, erpTradingStatus: 'TRADABLE', rank: 1, reason: '', specMatch: 'PARTIAL', matchedSpecCount: 3, totalSpecCount: 4, judgments: [] }
const run = (change: Partial<Run> = {}): Run => ({ status: 'DONE', result: 'RECOMMENDED', noneReason: null, exclusions: [], hasMore: false, isFallbackModel: false, vendors: [vendor], ...change })

test('맞는 업체가 없는 것과 조회하지 못한 것을 구분함', () => {
  const none = stateOf(run({ result: 'NONE', noneReason: 'NO_CANDIDATE', vendors: [] }))!
  assert.match(none.text, /찾지 못했어요/)
  assert.equal(none.wait, undefined)
  for (const change of [{ result: 'LOOKUP_FAILED' as const }, { status: 'FAILED', result: null }]) assert.match(stateOf(run({ ...change, vendors: [] }))!.text, /없다는 뜻은 아니에요/)
})

test('모두 제외돼 사유가 비면 조건에 안 맞는다고 단정하지 않음', () => assert.equal(stateOf(run({ result: 'NONE', vendors: [] }))!.text, '추천할 수 있는 업체가 없어요.'))

test('끝나지 않은 추천은 다시 확인할 수 있고, 업체가 있으면 안내가 없음', () => {
  assert.ok(stateOf()!.wait)
  assert.ok(stateOf(run({ status: 'RANKING', result: null, vendors: [] }))!.wait)
  assert.equal(stateOf(run()), undefined)
})

test('5곳 미만일 때만 제외한 업체 수를 알림', () => {
  const exclusions = [{ reason: 'CLOSED', count: 2 }, { reason: 'SPEC_PENDING', count: 1 }]
  assert.equal(excludedOf(run({ exclusions })), '폐업 2곳 · 스펙 검증 보류 1곳')
  assert.equal(excludedOf(run({ exclusions, vendors: Array(5).fill(vendor) })), undefined)
})

test('스펙과 조건 판정을 수로 보여 줌', () => {
  assert.deepEqual(specOf(vendor), { text: '일부 일치', sub: '4개 중 3개' })
  assert.deepEqual(specOf({ ...vendor, specMatch: 'PENDING' }), { text: '스펙 검증 보류', sub: undefined })
  assert.deepEqual(judgedOf({ ...vendor, judgments: [{ verdict: 'MET' }, { verdict: 'UNKNOWN' }] }), { text: '2개 중 1개 충족', sub: '미확인 1개' })
})
