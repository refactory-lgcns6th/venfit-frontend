import assert from 'node:assert/strict'
import { test } from 'node:test'
import { basisOf, changesOf, editOf, goalOf, mailOf, olderOf, rejectedOf, rowsOf, standingOf, vendorsOf, type Target } from './nego.ts'

const target: Target = {
  draftVersionId: 'v2', versionNo: 2, payloadHash: 'h', isFallbackModel: false, status: 'APPROVAL_WAIT', targetAmount: '176000.00', targetDeliveryDate: '2027-01-08', targetLeadDays: null,
  proposed: { targetAmount: '171000.00', targetDeliveryDate: null, targetLeadDays: null }, edited: { targetAmount: '176000.00', targetDeliveryDate: '2027-01-08', targetLeadDays: null }, basis: [], missingInputs: [],
}

test('AI 제안과 담당자가 고친 값을 나눠 보임', () => {
  assert.deepEqual(rowsOf(target), [{ label: '목표 금액', proposed: '171,000원', edited: '176,000원' }, { label: '목표 납기', proposed: '제안 없음', edited: '2027년 1월 8일' }])
  assert.equal(rowsOf({ ...target, edited: null })[0]!.edited, '-')
  assert.equal(goalOf({ targetLeadDays: 7 }), '금액 없음 · 7일 안에')
})

test('협상을 시작할 때 만든 빈 판은 이전 목표로 세지 않음', () => {
  const empty = { ...target, draftVersionId: 'v1', targetAmount: null, targetDeliveryDate: null }
  assert.deepEqual(olderOf([target, empty]), [])
  assert.deepEqual(olderOf([target, { ...target, draftVersionId: 'v2' }, { ...empty, targetLeadDays: 7 }, empty]).length, 2)
  assert.deepEqual(olderOf(), [])
})

test('산정 근거를 우리말로 보임', () => {
  assert.deepEqual(basisOf({ basis: [{ type: 'PAST_PRICE', value: '1750.00', source: 'ERP_TRANSACTION' }, { type: 'LEAD_TIME', value: '2027-01-08', source: 'QUOTE_COMPARISON/x' }] }), [
    { label: '과거 단가', value: '1,750원', source: 'ERP 거래 이력' }, { label: '가장 빠른 입고', value: '2027년 1월 8일', source: '견적 비교표' },
  ])
})

test('목표의 상태와 승인할 수 없는 이유를 구분함', () => {
  assert.equal(standingOf(target, true), '승인을 기다리고 있어요.')
  assert.match(standingOf({ ...target, missingInputs: ['targetAmount', 'targetDeliveryDate', 'targetLeadDays'] }, true), /목표 금액, 목표 납기$/)
  assert.match(standingOf({ ...target, isFallbackModel: true }, true), /대체 모델/)
  assert.equal(standingOf({ ...target, isFallbackModel: true, fallbackAckAt: '2026-12-29T00:00:00Z' }, true), '승인을 기다리고 있어요.')
  assert.match(standingOf({ ...target, status: 'DONE' }, true), /^승인한/)
  assert.match(standingOf({ ...target, status: 'DONE' }, false), /^협상이 끝난/)
})

test('바꾼 값만 보냄', () => {
  assert.deepEqual(changesOf(target, editOf(target)), {})
  assert.deepEqual(changesOf(target, { ...editOf(target), amount: '175,000', days: '7' }), { targetAmount: '175000', targetLeadDays: 7 })
})

test('요청이 전해졌는지 모르면 다시 확인하게 함', () => {
  assert.equal(rejectedOf({ code: 'NETWORK', message: '' }).lost, true)
  assert.equal(rejectedOf({ code: 'NO_VALID_QUOTE', message: '' }).lost, undefined)
})

test('협상 메일은 볼 글이 있을 때만 열고, 쓰는 중이거나 보내는 중이면 새로 만들지 않음', () => {
  const of = (status?: string, written?: string, more = {}) => { const { viewable, creatable } = mailOf(status ? { draftId: 'd', status } : undefined, written ? { status: written, empty: false, rejected: false, ...more } : undefined); return [viewable, creatable] }
  assert.deepEqual(of(), [false, true])
  assert.deepEqual(of('WRITING'), [false, false])
  assert.deepEqual(of('WRITING', 'WRITING', { empty: true }), [false, true])
  assert.deepEqual(of('WRITING', 'WRITING', { rejected: true }), [true, true])
  assert.deepEqual(of('WRITING', 'APPROVAL_WAIT'), [true, false]) // 그사이 다 써짐
  assert.deepEqual(of('WRITING', 'CLOSED'), [false, true])
  assert.deepEqual(of('APPROVAL_WAIT'), [true, false])
  assert.deepEqual(of('EXECUTING'), [true, false])
  assert.deepEqual(of('DONE'), [true, true])
})

test('업체의 협상 메일은 닫히지 않은 마지막 초안임', () => {
  const of = (...drafts: [string, string, string][]) => vendorsOf({ vendors: [{ rfqVendorId: 'rv', vendorName: null, status: 'NEGOTIATING', drafts: drafts.map(([draftId, kind, status]) => ({ draftId, kind, status, sentAt: null })) }] } as unknown as Parameters<typeof vendorsOf>[0])[0]!.mail?.draftId
  const sent: [string, string, string] = ['a', 'NEGOTIATION_MAIL', 'DONE']
  assert.equal(of(['r', 'RFQ_MAIL', 'DONE']), undefined)
  assert.equal(of(sent, ['b', 'NEGOTIATION_MAIL', 'APPROVAL_WAIT'], ['r', 'RFQ_MAIL', 'DONE']), 'b')
  assert.equal(of(sent, ['b', 'NEGOTIATION_MAIL', 'CLOSED'], ['c', 'NEGOTIATION_MAIL', 'SUPERSEDED']), 'a')
})
