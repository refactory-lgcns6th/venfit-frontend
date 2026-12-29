import assert from 'node:assert/strict'
import { test } from 'node:test'
import { checkedOf, editOf, isSaved, noticeOf, refusedOf, sentOf, type Mail } from './mail.ts'

const mail = (over: Partial<Mail>): Mail => ({ draftVersionId: 'v1', versionNo: 1, payloadHash: 'h1', to: ['a@example.com'], recipientCheck: 'MATCHED', subject: '', body: '', attachments: [], status: 'APPROVAL_WAIT', holdReason: null, needsReapproval: false, changesFromLastApproved: null, isFallbackModel: false, fallbackAckAt: null, approvals: [], ...over })

test('받는 사람에 할 일이 있을 때만 알림', () => {
  assert.equal(noticeOf(mail({})).recipient, undefined)
  assert.equal(noticeOf(mail({ recipientCheck: 'NOT_APPLICABLE' })).recipient, undefined)
  assert.match(noticeOf(mail({ to: [], recipientCheck: 'EMAIL_NOT_MATCHED' })).recipient!, /받는 사람을 넣어야/)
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

test('보냈는지 모르면 보내지 못했다고 하지 않음', () => {
  assert.match(sentOf('SUCCEEDED').text, /보냈어요/)
  assert.match(sentOf('REJECTED').text, /보내지 못했어요/)
  for (const status of ['STARTED', 'UNKNOWN', 'NEW']) assert.match(sentOf(status).text, /확인하지 못했어요/)
  assert.match(refusedOf({ code: 'NETWORK', message: '' }), /확인하지 못했어요/)
  assert.equal(refusedOf({ code: 'ERP_NOT_READY', message: '서버 문장' }), '서버 문장')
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
