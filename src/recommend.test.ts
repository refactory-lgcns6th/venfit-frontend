import assert from 'node:assert/strict'
import { test } from 'node:test'
import { choosable, excludedOf, judgedOf, needsAck, refusedOf, specOf, stateOf, type Run, type Vendor } from './recommend.ts'

const vendor: Vendor = { evalCandidateId: 'c1', vendorId: 1, vendorName: '한빛정밀', isExistingSupplier: true, erpTradingStatus: 'TRADABLE', rank: 1, reason: '', specMatch: 'PARTIAL', matchedSpecCount: 3, totalSpecCount: 4, judgments: [] }
const run = (change: Partial<Run> = {}): Run => ({ evalRunId: 'r1', status: 'DONE', result: 'RECOMMENDED', noneReason: null, exclusions: [], hasMore: false, isFallbackModel: false, fallbackAckAt: null, vendors: [vendor], ...change })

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

test('끝난 추천에서만 고르고, 대체 모델 결과는 재확인이 필요함', () => {
  assert.ok(choosable(run()))
  for (const status of ['EVALUATING', 'STOPPED', 'FAILED']) assert.equal(choosable(run({ status })), false)
  assert.equal(choosable(run({ result: 'LOOKUP_FAILED' })), false)
  assert.equal(needsAck(run()), false)
  assert.ok(needsAck(run({ isFallbackModel: true })))
  assert.equal(needsAck(run({ isFallbackModel: true, fallbackAckAt: '2026-12-28T00:00:00Z' })), false)
})

test('모르는 오류는 서버 문장을 그대로, 응답을 못 받으면 확인하라고 보여 줌', () => {
  for (const code of ['NETWORK', 'UNKNOWN', 23]) assert.match(refusedOf({ code, message: '다시 시도해 주세요.' }), /확인하지 못했어요/)
  assert.match(refusedOf({ code: 'RFQ_ALREADY_SENT', message: 'x' }), /이미 보낸/)
  assert.equal(refusedOf({ code: 'ERP_UNAVAILABLE', message: '잠시 뒤 다시 시도해 주세요.' }), '잠시 뒤 다시 시도해 주세요.')
})
