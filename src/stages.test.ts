import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lineProgress, lineRowOf, missedOf, stagesOf, statusNow, type RequestRow } from './stages.ts'

test('상세는 품목별 마지막 완료 단계와 추천 실패·중단을 구분함', () => {
  assert.equal(lineProgress({ stage: 'RFQ' }), '견적 요청 완료')
  assert.equal(lineProgress({ stage: 'ERP_TRANSFER' }), 'ERP 전송 완료')
  assert.equal(lineProgress({ stage: null, evalRunStatus: 'EVALUATING' }), '업체 추천 진행 중')
  assert.equal(lineProgress({ stage: null, evalRunStatus: 'FAILED' }), '업체 추천 실패')
  assert.equal(lineProgress({ stage: null, evalRunStatus: 'STOPPED' }), '업체 추천 중단')
  assert.equal(lineProgress({ stage: null }), '업체 추천 완료 전')
  assert.equal(lineProgress({}), '진행 단계를 확인할 수 없어요.')
})

test('구매 담당자는 끝난 단계의 다음이 지금 단계임', () => {
  assert.equal(stagesOf('BUYER', 'REGISTERED', null)!.done, 0)
  assert.equal(stagesOf('BUYER', 'REGISTERED', 'RFQ')!.done, 2)
  assert.equal(stagesOf('BUYER', 'REGISTERED', 'ERP_TRANSFER')!.done, 5)
})

test('요청자는 ERP 등록까지만 보임', () => {
  assert.deepEqual(['ANSWER_WAIT', 'CONFIRM_WAIT', 'CORRECTION_WAIT', 'RESULT_WAIT', 'REGISTERED'].map((s) => stagesOf('REQUESTER', s, 'RFQ')!.done), [0, 1, 1, 2, 3])
})

test('취소되거나 삭제되면 단계가 없음', () => {
  assert.equal(stagesOf('REQUESTER', 'CANCELLED'), undefined)
  assert.equal(stagesOf('BUYER', 'DELETED', 'RFQ'), undefined)
})

test('등록을 누른 뒤의 상태는 끝난 상태이거나 같은 버전일 때만 씀', () => {
  const at = (status: string, versionNo: number) => ({ status, versionNo })
  assert.equal(statusNow(at('CONFIRM_WAIT', 1), at('REGISTERED', 1)), 'REGISTERED')
  assert.equal(statusNow(at('REGISTERED', 1), at('RESULT_WAIT', 1)), 'REGISTERED')
  assert.equal(statusNow(at('CONFIRM_WAIT', 1), at('RESULT_WAIT', 1)), 'RESULT_WAIT')
  assert.equal(statusNow(at('CONFIRM_WAIT', 2), at('RESULT_WAIT', 1)), 'CONFIRM_WAIT')
  assert.equal(statusNow(at('RESULT_WAIT', 1), at('CORRECTION_WAIT', 1)), 'RESULT_WAIT')
  assert.equal(statusNow(undefined, at('CANCELLED', 1)), 'CANCELLED')
  assert.equal(statusNow(at('CONFIRM_WAIT', 1)), 'CONFIRM_WAIT')
})

test('품목을 알면 가장 늦은 품목의 단계 대신 그 품목의 단계와 보류를 보임', () => {
  const row = { erpPrNo: 'PR-1', status: 'REGISTERED', stage: null, onHold: true, asOf: '' }
  assert.deepEqual(lineRowOf(row, { stage: 'COMPARE', onHold: false }), { ...row, stage: 'COMPARE', onHold: false })
  assert.equal(lineRowOf(row), row)
  assert.equal(lineRowOf(undefined, { stage: 'RFQ', onHold: false }), undefined)
})

test('다시 읽지 못하면 같은 구매요청의 앞 결과만 남기고, 권한이 없어졌으면 가림', () => {
  const row = { erpPrNo: 'PR-1' } as RequestRow
  const old = { prNo: 'PR-1', row }
  assert.deepEqual(missedOf(old, 'PR-1', 'ERP_UNAVAILABLE'), { prNo: 'PR-1', row, failed: true, gone: undefined })
  assert.equal(missedOf(old, 'PR-1').row, row)
  assert.equal(missedOf(old, 'PR-2', 'ERP_UNAVAILABLE').row, undefined)
  assert.equal(missedOf(undefined, 'PR-1').row, undefined)
  for (const code of ['FORBIDDEN', 'NETWORK_NOT_ALLOWED']) {
    assert.equal(missedOf(old, 'PR-1', code).row, undefined)
    assert.match(missedOf(old, 'PR-1', code).gone!.text, /^진행 단계를 /)
  }
})
