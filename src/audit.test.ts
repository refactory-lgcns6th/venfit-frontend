import assert from 'node:assert/strict'
import { test } from 'node:test'
import { recordOf, type AuditRecord } from './audit.ts'

const me = { empNo: 'P1', displayName: '한지산' }
const vendors = [{ rfqVendorId: 'rv1', vendorId: 1, vendorName: '한빛정밀' }, { rfqVendorId: 'rv2', vendorId: 2, vendorName: null }].map((v) => ({ ...v, needsBuyerReply: false, status: 'QUOTED', drafts: [] }))
const read = (more: Partial<AuditRecord>) => recordOf({ createdAt: '2026-12-29T01:00:00Z', kind: 'STATUS_CHANGED', actorKind: 'USER', actor: 'P1', targetType: 'QUOTE', targetId: 't', ...more }, vendors, me)

test('업체 이름과 접수번호를 붙이고, 이름을 모르면 뺌', () => {
  assert.deepEqual(read({ kind: 'VENDOR_SELECTED', targetType: 'QUOTE_COMPARISON', detail: { vendor_id: 1, rfq_vendor_id: 'rv1', version_no: 2 } }), { title: '업체 선정', who: '한지산', lines: ['한빛정밀', '비교표 2번째 버전'] })
  assert.deepEqual(read({ kind: 'RFQ_TARGET_CONFIRMED', detail: { vendor_ids: [1, 2, 3] } }).lines, ['한빛정밀'])
  assert.deepEqual(read({ kind: 'ERP_TRANSFERRED', actorKind: 'TOOL', actor: 'erp.transfer', detail: { receipts: [{ rfq_vendor_id: 'rv1', receipt_no: '80' }, { rfq_vendor_id: 'rv2', receipt_no: '81' }] } }), { title: 'ERP 전송 완료', who: '벤핏', lines: ['한빛정밀 접수번호 80', '접수번호 81'] })
})

test('상태 변경은 무엇을 했는지로 바꿔 보여 줌', () => {
  assert.equal(read({ targetType: 'APPROVAL', detail: { revoke_requested: true } }).title, '승인 철회 요청')
  assert.equal(read({ targetType: 'APPROVAL', detail: { decision: 'WITHDRAWN' } }).title, '승인 철회')
  assert.deepEqual(read({ targetType: 'RFQ_VENDOR', targetId: 'rv1', actor: 'P2', detail: { needs_buyer_reply: false } }), { title: '업체에 답변 완료', who: '사번 P2', lines: ['한빛정밀'] })
  assert.deepEqual(read({ detail: { action: 'FIELDS_UPDATED', fields: [{ name: 'finalAmount' }, { name: 'finalAmount' }, { name: 'newField' }] } }), { title: '견적 값 보완', who: '한지산', lines: ['최종 금액'] })
  assert.equal(read({ detail: { action: 'LATE_DECIDED', late_decision: 'DECLINED' } }).title, '늦은 견적 제외')
  assert.equal(read({ detail: { action: 'SOMETHING_NEW' } }).title, '상태 변경')
})

test('코드로만 온 사유는 숨김', () => {
  assert.deepEqual(read({ targetType: 'PURCHASE_REQUEST_LINE', actorKind: 'SCHEDULE', toStatus: 'PR_DELETED', detail: { reason: 'PR_DELETED' } }), { title: 'ERP에서 삭제됨', who: '벤핏', lines: [] })
  assert.deepEqual(read({ kind: 'HOLD', detail: { reason: '예산 확인' } }).lines, ['사유: 예산 확인'])
})
