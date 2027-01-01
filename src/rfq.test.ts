import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bodyOf, earliestDay, extendable, noticeRefusedOf, noticesOf, quotedAny, reinquiryRefusedOf, rejectedOf, repliedTo, sentAny, underway, valuesOf, written, type Rfq } from './rfq.ts'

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

test('업체마다 초안을 다 써야 결과가 나온 것으로 봄', () => {
  const v = (vendorId: number, ...drafts: [string, string][]) => ({ ...vendor(vendorId, 'DRAFT_APPROVAL_WAIT'), drafts: drafts.map(([kind, status], i) => ({ draftId: `d${i}`, kind, status })) })
  const now = rfq(v(1, ['RFQ_MAIL', 'APPROVAL_WAIT']), v(2, ['RFQ_MAIL', 'DONE'], ['REINQUIRY_MAIL', 'DONE'], ['REINQUIRY_MAIL', 'WRITING']), v(3, ['RFQ_MAIL', 'CLOSED']))
  assert.deepEqual([[1], [1, 2], [1, 3], [1, 4]].map((ids) => written(now, 'RFQ_MAIL', ids)), [true, true, false, false])
  assert.equal(written(now, 'REINQUIRY_MAIL', ['rv2']), false) // 앞서 보낸 재문의를 새 결과로 보지 않음
  assert.equal(written(null, 'RFQ_MAIL', [1]), false)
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

test('메일을 보냈고 끝나지 않은 업체만 회신 기한을 늘리고, 기한이 지나도록 회신이 없는 업체를 구분함', () => {
  const sent = '2026-12-20T00:00:00Z'
  const late = '2026-12-27T14:59:59Z'
  const list = extendable(rfq({ ...vendor(1, 'NO_REPLY', sent), replyDeadline: late }, { ...vendor(2, 'QUOTED', sent), replyDeadline: late }, vendor(3, 'REPLY_WAIT', sent), vendor(4, 'DRAFT_APPROVAL_WAIT'), vendor(5, 'ENDED', sent), vendor(6, 'REMOVED', sent)), now)
  assert.deepEqual(list.map((v) => [v.rfqVendorId, v.overdue]), [['rv1', true], ['rv2', false], ['rv3', false]])
  assert.match(list[0].text, /^미회신 · 2026년 12월 27일.*까지 · 기한 지남$/)
  assert.equal(list[2].text, '회신 대기 · 회신 기한 없음')
  assert.deepEqual(extendable(null), [])
})

test('기한이 지나도 회신 대기와 확인 대기 업체는 연장만 가능함', () => {
  const statuses = ['REPLY_WAIT', 'REPLY_CHECK_WAIT', 'NO_REPLY', 'DEADLINE_DECISION_WAIT']
  const vendors = statuses.map((status, i) => ({ ...vendor(i + 1, status, '2026-12-20T00:00:00Z'), replyDeadline: '2026-12-27T14:59:59Z' }))
  assert.deepEqual(extendable(rfq(...vendors), now).map((v) => v.overdue), [false, false, true, true])
})

test('견적서를 받은 업체가 있을 때만 받은 견적으로 진행함', () => {
  for (const status of ['QUOTE_REVIEW', 'NEGOTIATING', 'QUOTED']) assert.equal(quotedAny(rfq(vendor(1, 'NO_REPLY'), vendor(2, status))), true, status)
  assert.equal(quotedAny(rfq(vendor(1, 'NO_REPLY'), vendor(2, 'REPLY_CHECK_WAIT'), vendor(3, 'REPLIED_NO_QUOTE'), vendor(4, 'DECLINED'))), false)
})

test('새 회신 기한은 지금과 고른 업체의 기한보다 모두 뒤인 첫날부터 고름', () => {
  assert.equal(earliestDay([], now), '2026-12-28')
  assert.equal(earliestDay([undefined, '2027-01-04T14:59:59Z', '2027-01-02T14:59:59Z'], now), '2027-01-05') // 그날이 끝날 때가 기한이면 다음 날부터
  assert.equal(earliestDay(['2027-01-04T03:00:00Z'], now), '2027-01-04')
})

test('통지 메일은 견적요청을 보낸 업체에만 쓰고, 쓰다 만 초안만 다시 쓰게 함', () => {
  const sent = '2026-12-20T00:00:00Z'
  const notified = (vendorId: number, status: string) => { const v = vendor(vendorId, 'ENDED', sent); return { ...v, drafts: [...v.drafts, { draftId: `n${vendorId}`, kind: 'NOTICE_MAIL', status, sentAt: null }] } }
  const list = noticesOf(rfq(vendor(1, 'ENDED', sent), vendor(2, 'ENDED'), notified(3, 'WRITING'), notified(4, 'APPROVAL_WAIT'), notified(5, 'DONE')))
  assert.deepEqual(list.map((v) => [v.vendorId, v.draftId, v.pickable, v.draftId && v.text]), [[1, undefined, true, undefined], [3, 'n3', true, '초안 미완성'], [4, 'n4', false, '승인 대기'], [5, 'n5', false, '발송 완료']])
  assert.equal(noticeRefusedOf({ code: 'NETWORK', message: '' }).lost, true)
  assert.match(noticeRefusedOf({ code: 'ALREADY_SENT', message: '서버 문장' }).text, /^고른 업체 중에/)
  assert.equal(noticeRefusedOf({ code: 'REASON_REQUIRED', message: '사유를 써 주세요.' }).text, '사유를 써 주세요.')
})

test('재문의와 협상 메일을 따로 열고, 보내기 전인지 앎', () => {
  const v = vendor(1, 'NEGOTIATING', '2026-12-20T00:00:00Z')
  const drafts = [...v.drafts, { draftId: 'a', kind: 'REINQUIRY_MAIL', status: 'DONE', sentAt: null }, { draftId: 'n', kind: 'NEGOTIATION_MAIL', status: 'ACK_WAIT', sentAt: null }]
  assert.deepEqual(underway(rfq({ ...v, drafts }))[0].followUps, [{ draftId: 'a', what: '재문의', unsent: false }, { draftId: 'n', what: '협상', unsent: true }])
})

test('닫힌 재문의 초안은 빼고 가장 나중 것을 엶', () => {
  const v = vendor(1, 'QUOTED', '2026-12-20T00:00:00Z')
  const asked = (...statuses: string[]) => underway(rfq({ ...v, drafts: [...v.drafts, ...statuses.map((status, i) => ({ draftId: `a${i}`, kind: 'REINQUIRY_MAIL', status, sentAt: null }))] }))[0].followUps[0]?.draftId
  assert.deepEqual([asked(), asked('CLOSED'), asked('DONE', 'APPROVAL_WAIT'), asked('DONE', 'SUPERSEDED')], [undefined, undefined, 'a1', 'a0'])
  assert.match(reinquiryRefusedOf({ code: 'SEND_LIMIT_REACHED', message: '서버 문장' }).text, /횟수를 모두 썼어요/)
  assert.equal(reinquiryRefusedOf({ code: 'NETWORK', message: '' }).lost, true)
})
