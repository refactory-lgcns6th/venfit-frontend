import assert from 'node:assert/strict'
import { test } from 'node:test'
import { missingOf, resolutionOf, resolvedOf, checkedOf, editOf, factsOf, isSaved, legalOf, legalRefusedOf, noticeOf, refusedOf, renewable, sentOf, type Mail } from './mail.ts'

const mail = (over: Partial<Mail>): Mail => ({ draftVersionId: 'v1', kind: 'RFQ_MAIL', versionNo: 1, payloadHash: 'h1', to: ['a@example.com'], recipientCheck: 'MATCHED', subject: '', body: '', attachments: [], status: 'APPROVAL_WAIT', holdReason: null, needsReapproval: false, changesFromLastApproved: null, isFallbackModel: false, fallbackAckAt: null, approvals: [], priceCutRequested: false, legalReview: null, ...over })

test('받는 사람에 할 일이 있을 때만 알림', () => {
  assert.equal(noticeOf(mail({})).recipient, undefined)
  assert.equal(noticeOf(mail({ recipientCheck: 'NOT_APPLICABLE' })).recipient, undefined)
  assert.match(noticeOf(mail({ to: [], recipientCheck: 'EMAIL_NOT_MATCHED' })).recipient!, /비어 있어요. 받는 사람을 넣어야/)
  assert.match(noticeOf(mail({ to: [], recipientCheck: 'CHECK_FAILED' })).recipient!, /확인하지 못했어요. 받는 사람을 넣어야/)
  assert.match(noticeOf(mail({ to: [], recipientCheck: 'VENDOR_NOT_REGISTERED' })).recipient!, /거래처와 담당자 이메일/)
  assert.equal(noticeOf(mail({ status: 'DONE', recipientCheck: 'EMAIL_NOT_MATCHED' })).recipient, undefined)
  assert.equal(noticeOf(mail({ status: 'DONE', recipientCheck: 'CHECK_FAILED' })).uncertain, false)
})

test('다시 승인할 이유와 대체 모델 확인을 알림', () => {
  assert.match(noticeOf(mail({ needsReapproval: true, changesFromLastApproved: ['to', 'subject'] })).reapproval!, /바뀐 곳: 받는 사람, 제목$/)
  assert.match(noticeOf(mail({ isFallbackModel: true })).fallback!, /승인하기 전에/)
  assert.match(noticeOf(mail({ isFallbackModel: true, fallbackAckAt: '2026-12-28T00:00:00Z' })).fallback!, /확인했어요/)
  assert.equal(noticeOf(mail({ status: 'NEW' })).status, '확인 안 됨')
})

test('보내기 전에만 고칠 수 있음', () => {
  assert.equal(noticeOf(mail({})).editable, true)
  assert.equal(noticeOf(mail({ status: 'WRITING' })).editable, true)
  for (const status of ['EXECUTING', 'DONE', 'CLOSED', 'SUPERSEDED', 'HOLD']) assert.equal(noticeOf(mail({ status })).editable, false)
})

test('응답을 못 받아도 저장된 판과 같으면 저장된 것으로 봄', () => {
  const edit = { ...editOf(mail({})), subject: '새 제목' }
  assert.equal(isSaved(mail({ subject: '새 제목', payloadHash: 'h2' }), edit), true)
  assert.equal(isSaved(mail({ subject: '남이 고친 제목', payloadHash: 'h2' }), edit), false)
  assert.equal(isSaved(mail({}), editOf(mail({}))), false) // 고치기만 누르고 아직 바꾸지 않음
  assert.equal(editOf(mail({ to: [] })).to, '')
})

test('보내도 되는 초안만 승인할 수 있음', () => {
  assert.equal(noticeOf(mail({})).sendable, true)
  assert.equal(noticeOf(mail({ recipientCheck: 'NOT_APPLICABLE' })).sendable, true)
  assert.equal(noticeOf(mail({ isFallbackModel: true, fallbackAckAt: '2026-12-28T00:00:00Z' })).sendable, true)
  for (const over of [{ to: [] }, { recipientCheck: 'EMAIL_NOT_MATCHED' }, { recipientCheck: 'CHECK_FAILED' }, { recipientCheck: null }, { holdReason: '예산 확인' }, { isFallbackModel: true }, { status: 'WRITING' }, { status: 'EXECUTING' }, { status: 'DONE' }]) assert.equal(noticeOf(mail(over)).sendable, false, JSON.stringify(over))
  assert.equal(noticeOf(mail({ isFallbackModel: true })).needsAck, true)
  assert.equal(noticeOf(mail({ isFallbackModel: true, status: 'DONE' })).needsAck, false)
})

test('보류한 채 삭제된 업무도 통지 메일은 보낼 수 있고, 나가지 않으면 견적요청 상태를 확인하게 함', () => {
  const { sendable, hold } = noticeOf(mail({ kind: 'NOTICE_MAIL', holdReason: '예산 확인' }))
  assert.deepEqual([sendable, hold], [true, null])
  assert.match(sentOf('REJECTED', 'NOTICE_MAIL').text, /보내지 못했어요. ERP에서 견적요청/)
  assert.doesNotMatch(sentOf('REJECTED', 'RFQ_MAIL').text, /ERP/)
})

test('내용이 없는 초안은 고치거나 승인할 수 없음', () => {
  const { empty, editable, sendable } = noticeOf(mail({ payloadHash: null, status: 'WRITING' }))
  assert.deepEqual([empty, editable, sendable], [true, false, false])
  assert.deepEqual([noticeOf(mail({})).empty, noticeOf(mail({})).editable], [false, true])
})

test('보냈는지 모르면 보내지 못했다고 하지 않음', () => {
  assert.match(sentOf('SUCCEEDED').text, /보냈어요/)
  assert.match(sentOf('REJECTED').text, /보내지 못했어요/)
  for (const status of ['STARTED', 'UNKNOWN', 'NEW']) assert.match(sentOf(status).text, /확인하지 못했어요/)
  assert.match(refusedOf({ code: 'NETWORK', message: '', details: [] }), /확인하지 못했어요/)
  assert.equal(refusedOf({ code: 'NEW', message: '서버 문장', details: [] }), '서버 문장')
})

test('견적을 요청할 수 없는 업체면 보내지 않았다는 것과 사유를 함께 알림', () => {
  assert.equal(refusedOf({ code: 'VENDOR_NOT_ELIGIBLE', message: 'ERP에서 거래가 중지된 업체입니다.', details: [] }), '메일을 보내지 않았어요. 사유: ERP에서 거래가 중지된 업체입니다.')
})

test('ERP 승인 전이면 다시 승인하라고 하고 종결됐으면 하지 않음', () => {
  const refused = (details: unknown[]) => refusedOf({ code: 'ERP_NOT_READY', message: '', details })
  assert.match(refused([]), /다시 승인해 주세요/)
  assert.match(refused(['CLOSED']), /종결된/)
  assert.doesNotMatch(refused(['CLOSED']), /다시 승인/)
})

test('보냈는지 모르거나 요청 키가 충돌하면 다음 승인도 같은 키로 보냄', () => {
  assert.deepEqual(['NETWORK', 'UNKNOWN', 'IDEMPOTENCY_CONFLICT', 'ERP_NOT_READY', 'VERSION_MISMATCH'].map((code) => renewable({ code })), [false, false, false, true, true])
})

test('확인해도 모르면 보냈다거나 보내지 못했다고 하지 않음', () => {
  assert.match(checkedOf('SUCCEEDED').text, /나간 것을 확인/)
  for (const status of ['FAILED', 'REJECTED', 'NOT_PROCESSED']) assert.match(checkedOf(status).text, /나가지 않은 것을 확인/)
  for (const status of ['STARTED', 'UNKNOWN', 'NEW']) assert.match(checkedOf(status).text, /아직.*확인하지 못했어요/)
  assert.equal(noticeOf(mail({ status: 'EXECUTING' })).waiting, true)
  assert.equal(noticeOf(mail({})).waiting, false)
})

test('거절한 판만 거절했다고 하고, 고치면 다시 승인할 수 있음', () => {
  const approvals = [{ decision: 'REJECTED', approvedPayloadHash: 'h1' }]
  assert.equal(noticeOf(mail({ status: 'WRITING', approvals })).rejected, true)
  assert.equal(noticeOf(mail({ status: 'WRITING', approvals })).rejectable, false)
  assert.equal(noticeOf(mail({ status: 'WRITING', approvals, payloadHash: 'h2' })).rejected, false)
  assert.equal(noticeOf(mail({ status: 'APPROVAL_WAIT', approvals })).rejected, false)
  assert.equal(noticeOf(mail({ status: 'EXECUTING' })).rejectable, false)
})

test('직접 정한 결과는 고른 쪽의 값만 보내고 빠진 값을 알림', () => {
  const now = new Date('2026-12-29T01:00:00Z') // 한국 시간 10시
  const typed = { sentAt: '2026-12-29T09:30', messageId: ' 123 ', closed: true, note: ' ERP 화면에서 확인함 ' }
  const none = { externalRef: null, startedAt: '2026-12-29T00:35:00Z' } // 한국 시간 9시 35분
  assert.equal(missingOf({ ...typed, sent: true }, none, now), undefined)
  assert.equal(missingOf({ ...typed, sent: false }, none, now), undefined)
  assert.match(missingOf(typed, none, now)!, /골라/)
  assert.match(missingOf({ ...typed, sent: true, sentAt: '' }, none, now)!, /시각을 넣어/)
  assert.match(missingOf({ ...typed, sent: true, sentAt: '2026-12-29T10:01' }, none, now)!, /늦을 수 없/)
  for (const sentAt of ['2026-12-29T09:24', '0026-12-29T09:30']) assert.match(missingOf({ ...typed, sent: true, sentAt }, none, now)!, /승인한 시각보다/)
  assert.match(missingOf({ ...typed, sent: true, messageId: ' ' }, none, now)!, /메일 번호/)
  assert.equal(missingOf({ ...typed, sent: true, messageId: '' }, { ...none, externalRef: '7' }, now), undefined)
  assert.match(missingOf({ ...typed, sent: false, closed: false }, none, now)!, /남은 메일/)
  assert.match(missingOf({ ...typed, sent: false, note: ' 아홉 글자입니다 ' }, none, now)!, /10자/)
  assert.deepEqual(resolutionOf({ ...typed, sent: true }, none), { resolution: 'CONFIRMED_SENT', sentAt: '2026-12-29T09:30:00+09:00', messageId: '123', evidenceNote: 'ERP 화면에서 확인함' })
  assert.deepEqual(resolutionOf({ ...typed, sent: false }, none), { resolution: 'CONFIRMED_NOT_SENT', documentClosed: true, evidenceNote: 'ERP 화면에서 확인함' })
})

test('직접 정한 값과 달라도 저장된 결과를 알림', () => {
  assert.match(resolvedOf('SUCCEEDED', true).text, /나간 것으로 정했어요/)
  assert.match(resolvedOf('SUCCEEDED', false).text, /ERP에서 메일이 나간 것이 확인/)
  assert.match(resolvedOf('NOT_PROCESSED', false).text, /나가지 않은 것으로 정했어요/)
  assert.match(resolvedOf('NOT_PROCESSED', false, 'QUEUED').text, /남아 있어요.*다시 승인/)
  assert.doesNotMatch(resolvedOf('NOT_PROCESSED', false, 'QUEUED', true).text, /다시 승인/) // 끝난 업무는 다시 승인할 수 없음
  assert.match(resolvedOf('FAILED', true).text, /ERP에서 메일이 나가지 않은 것이 확인/)
  assert.match(resolvedOf('UNKNOWN', true).text, /아직.*확인하지 못했어요/)
})

test('단가를 낮춰 달라는 메일은 법률 근거를 검토하고 사유를 확인한 뒤에만 보냄', () => {
  const review = { reviewRating: 'RISK', reasonText: '사유', requiresRiskAck: true, facts: [], missingInfo: [], legalRefs: [] }
  const of = (over: Partial<Mail>) => { const m = mail({ priceCutRequested: true, ...over }); return { ...legalOf(m), sendable: noticeOf(m).sendable } }
  assert.equal(legalOf(mail({})).shown, false)
  assert.deepEqual([of({}).asking, of({}).sendable], [true, false])
  assert.deepEqual([of({ status: 'LEGAL_REVIEW' }).elsewhere, of({ status: 'LEGAL_REVIEW' }).sendable], [true, false])
  assert.deepEqual([of({ status: 'ACK_WAIT', legalReview: review }).needsAck, of({ status: 'ACK_WAIT', legalReview: review }).sendable], [true, false])
  assert.deepEqual([of({ legalReview: review }).acked, of({ legalReview: review }).sendable], [true, true])
  assert.deepEqual([of({ legalReview: review }).asking, of({ legalReview: review }).needsAck], [false, false])
  assert.deepEqual([of({}), of({ legalReview: review }), of({ status: 'ACK_WAIT', legalReview: review }), of({ status: 'DONE', legalReview: review }), of({ legalReview: review, priceCutRequested: false })].map((x) => x.again), [false, true, true, false, false])
  assert.equal(of({ legalReview: { ...review, reviewRating: 'OK', requiresRiskAck: false } }).acked, false)
  assert.equal(of({ status: 'CLOSED' }).shown, false)
  assert.deepEqual(factsOf([{ name: 'targetAmount', value: '180000.00' }, { name: 'targetDeliveryDate', value: '2027-01-15' }, { name: 'quotedQty', value: '100.000' }, { name: 'paymentTerms', value: '월말' }]).map((f) => `${f.label} ${f.value}`), ['목표 금액 180,000원', '목표 납기일 2027년 1월 15일', '수량 100', '결제 조건 월말'])
})

test('검토 요청이 전해졌는지 모르면 다시 확인하게 하고, 거절됐으면 사유를 알림', () => {
  const lost = legalRefusedOf({ code: 'NETWORK', message: '' })
  assert.deepEqual([lost.lost, lost.recheck], [true, true])
  const refused = legalRefusedOf({ code: 'VERSION_MISMATCH', message: '서버 문장' })
  assert.deepEqual([refused.lost, refused.text], [undefined, '그사이 메일이 바뀌었어요. 지금 내용을 확인해 주세요.'])
})
