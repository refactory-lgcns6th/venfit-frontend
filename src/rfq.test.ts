import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bodyOf, rejectedOf, repliedTo, sentAny, underway, valuesOf, type Rfq } from './rfq.ts'

const vendor = (vendorId: number, status: string, sentAt: string | null = null) => ({ rfqVendorId: `rv${vendorId}`, needsBuyerReply: false, vendorId, vendorName: `업체${vendorId}`, status, drafts: status === 'SELECTED' ? [] : [{ draftId: `d${vendorId}`, kind: 'RFQ_MAIL', status: sentAt ? 'DONE' : 'APPROVAL_WAIT', sentAt }] })
const rfq = (...vendors: Rfq['vendors']): Rfq => ({ rfqId: 'r', replyDeadline: '2027-01-04T14:59:59Z', conditions: { deliveryPlace: '아산 1공장', paymentTerms: null }, vendors })
const now = new Date('2026-12-28T00:00:00Z')

test('고르기만 했거나 해제한 업체는 견적요청 중으로 보지 않음', () => {
  assert.deepEqual(underway(rfq(vendor(1, 'SELECTED'), vendor(2, 'REMOVED'), vendor(3, 'REPLY_WAIT'), vendor(4, 'NEW_STATUS'))).map((v) => [v.vendorId, v.text]), [[3, '회신 대기'], [4, '진행 중']])
  assert.deepEqual(underway(null), [])
})

test('메일을 거절한 업체는 승인 대기로 보이지 않음', () => {
  const rejected = { ...vendor(1, 'DRAFT_APPROVAL_WAIT'), drafts: [{ draftId: 'd1', kind: 'RFQ_MAIL', status: 'WRITING' }] }
  assert.deepEqual(underway(rfq(rejected, vendor(2, 'DRAFT_APPROVAL_WAIT'))).map((v) => [v.text, v.removable]), [['초안 수정 필요', true], ['초안 승인 대기', true]])
})

test('다시 고른 업체는 닫힌 초안이 아니라 새 초안을 엶', () => {
  const again = { ...vendor(1, 'DRAFT_APPROVAL_WAIT'), drafts: [{ draftId: 'old', kind: 'RFQ_MAIL', status: 'CLOSED' }, { draftId: 'new', kind: 'RFQ_MAIL', status: 'APPROVAL_WAIT' }, { draftId: 'other', kind: 'REMINDER_MAIL', status: 'APPROVAL_WAIT' }] }
  assert.deepEqual(underway(rfq(again, vendor(2, 'REPLY_WAIT', '2026-12-27T00:00:00Z'))).map((v) => [v.draftId, v.removable]), [['new', true], ['d2', false]])
})

test('메일이 나갔을 수 있는 업체에서만 회신을 보고, 답변이 필요하면 알림', () => {
  const asked = { ...vendor(1, 'REPLIED_NO_QUOTE', '2026-12-27T00:00:00Z'), needsBuyerReply: true }
  assert.deepEqual(underway(rfq(asked, vendor(2, 'SEND_RESULT_WAIT'), vendor(3, 'SEND_HOLD'))).map((v) => [v.text, v.mailed]), [['회신 있음 · 견적 대기 · 답변 필요', true], ['발송 결과 대기', true], ['발송 보류', false]])
})

test('답변을 마친 업체만 답변 필요가 꺼짐', () => {
  const asked = (n: number) => ({ ...vendor(n, 'REPLY_WAIT'), needsBuyerReply: true })
  assert.deepEqual(underway(repliedTo(rfq(asked(1), asked(2)), 'rv1')).map((v) => v.needsReply), [false, true])
})

test('고치지 않은 칸은 저장된 값을 보내고, 비운 칸은 비움', () => {
  assert.deepEqual(valuesOf(rfq(vendor(1, 'DRAFT_APPROVAL_WAIT')), {}, now), { deadline: '2027-01-04', deliveryPlace: '아산 1공장', paymentTerms: '' })
  assert.equal(valuesOf(rfq(), { deliveryPlace: '' }, now).deliveryPlace, '')
  assert.equal(valuesOf(rfq(vendor(1, 'DRAFT_APPROVAL_WAIT')), {}, new Date('2027-01-05T00:00:00Z')).deadline, '') // 지난 기한은 다시 쓰지 않음
  assert.equal(valuesOf(rfq(vendor(1, 'SELECTED')), {}, now).deadline, '') // 백엔드가 넣은 기본 기한
  assert.equal(valuesOf(null, {}, now).deadline, '')
})

test('한 곳이라도 보냈으면 구매 조건을 보내지 않음', () => {
  const values = { deadline: '2027-01-04', deliveryPlace: ' 아산 ', paymentTerms: ' ' }
  assert.deepEqual(bodyOf(rfq(vendor(1, 'SELECTED')), [1], values), { vendorIds: [1], replyDeadline: '2027-01-04T23:59:59+09:00', conditions: { deliveryPlace: '아산', paymentTerms: undefined } })
  const sent = rfq(vendor(1, 'SELECTED'), vendor(2, 'REPLY_WAIT', '2026-12-27T00:00:00Z'))
  assert.ok(sentAny(sent))
  assert.ok(!('conditions' in bodyOf(sent, [1], values)))
})

test('접수됐는지 모를 때만 같은 요청으로 다시 확인함', () => {
  for (const code of ['NETWORK', 'UNKNOWN', 23]) assert.equal(rejectedOf({ code, message: '' }).lost, true) // 시간 초과는 code가 숫자임
  assert.deepEqual(rejectedOf({ code: 'VALIDATION_FAILED', message: '기한이 지남' }), { text: '기한이 지남' })
  assert.equal(rejectedOf({ code: 'LINE_CLOSED', message: '' }).lost, undefined)
})

test('회신을 확인하지 못한 업체를 회신을 기다리는 업체와 구분함', () => {
  assert.deepEqual(underway(rfq(vendor(1, 'REPLY_CHECK_WAIT'), vendor(2, 'REPLY_WAIT'))).map((v) => v.unsure), [true, false])
})

test('회신을 받았을 수 있는 업체가 있을 때만 견적을 비교함', () => {
  const replied = (status: string) => underway(rfq(vendor(1, status))).some((v) => v.replied)
  for (const status of ['DRAFT_APPROVAL_WAIT', 'SEND_HOLD', 'SEND_RESULT_WAIT', 'REPLY_WAIT', 'NO_REPLY', 'DECLINED']) assert.equal(replied(status), false, status)
  for (const status of ['REPLY_CHECK_WAIT', 'REPLIED_NO_QUOTE', 'QUOTE_REVIEW', 'QUOTED', 'NEGOTIATING', 'DEADLINE_DECISION_WAIT', 'ENDED']) assert.equal(replied(status), true, status)
})
