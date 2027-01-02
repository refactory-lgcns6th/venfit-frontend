import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aimOf, cursorAfter, detailOf, lineOf, merge, ownOf, searchOf, stack, titleOf, transferFor, type Notification } from './notifications.ts'

const n = (o: Partial<Notification>): Notification => ({ notificationId: 'a', kind: 'NEW_PR', message: '', createdAt: '2026-12-27T00:00:00Z', ...o })

test('새 알림을 최근 순으로 합침', () => {
  const rows = merge([n({ notificationId: 'b', createdAt: '2026-12-27T01:00:00Z' })], [n({})])
  assert.deepEqual(rows.map((r) => r.notificationId), ['b', 'a'])
})

test('읽은 알림은 늦게 온 응답으로 되돌아가지 않음', () => {
  assert.equal(merge([n({ readAt: null })], [n({ readAt: '2026-12-27T02:00:00Z' })])[0].readAt, '2026-12-27T02:00:00Z')
})

test('모르는 종류도 이름이 있음', () => {
  assert.equal(titleOf(n({ kind: 'NEW_KIND' })), '알림')
})

test('이어 받을 자리를 정함', () => {
  assert.equal(cursorAfter(null, '', 'n20', false), 'n20') // 처음
  assert.equal(cursorAfter('n40', '', 'n20', true), 'n40') // 이어지는 새 첫 쪽
  assert.equal(cursorAfter('n40', '', 'n20', false), 'n20') // 끊긴 동안 많이 옴
  assert.equal(cursorAfter('n20', 'n20', 'n40', true), 'n40') // 더 보기
  assert.equal(cursorAfter('new', 'n20', 'n40', true), 'new') // 더 보기를 기다리는 사이 자리가 바뀜
})

test('새 알림은 뒤에 붙고, 누르려는 동안에는 있던 것을 밀어내지 않음', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((notificationId) => n({ notificationId }))
  const ids = (rows: Notification[]) => rows.map((r) => r.notificationId).join('')
  assert.equal(ids(stack([a], [c, b], false)), 'abc')
  assert.equal(ids(stack([a, b], [d, c], false)), 'bcd')
  assert.equal(ids(stack([a, b], [d, c], true)), 'abc')
})

test('여러 품목의 신규 구매요청만 대화 검색 없이 상세로 연결함', () => {
  const purchaseRequestLineIds = ['l1', 'l2']
  const targetRef = { purchaseRequestLineIds }
  const alert = n({ purchaseRequestId: 'p', targetRef })
  assert.deepEqual(detailOf(alert), { requestId: 'p', alertLineIds: purchaseRequestLineIds })
  for (const other of [
    { targetRef: { purchaseRequestLineIds: ['l1'] } }, { targetRef: null }, { purchaseRequestId: undefined },
    { kind: 'PR_REGISTERED' }, { kind: 'HUMAN_REVIEW' },
    { targetRef: { ...targetRef, quoteId: 'q' } }, { targetRef: { ...targetRef, draftId: 'd' } },
  ]) assert.equal(detailOf({ ...alert, ...other }), undefined)
})

test('알림이 한 품목을 가리킬 때만 그 품목의 대화를 찾음', () => {
  const pr = { erpPrNo: 'PR-1', lines: [{ purchaseRequestLineId: 'l1', erpItemCode: 'A-1', itemName: '볼트' }, { purchaseRequestLineId: 'l2', erpItemCode: null, itemName: '너트' }] }
  const of = (...ids: string[]) => searchOf(lineOf({ targetRef: { purchaseRequestLineIds: ids } }), pr)
  assert.deepEqual(of('l1'), { prNo: 'PR-1', itemName: '볼트', itemCode: 'A-1' })
  assert.deepEqual(of('l2'), { prNo: 'PR-1', itemName: '너트' })
  assert.deepEqual([of('l1', 'l2'), of('l9'), searchOf(lineOf({ targetRef: {} }), pr), searchOf(lineOf({}), pr)], Array(4).fill({ prNo: 'PR-1' }))
})

test('대화가 여러 개면 ERP 알림의 전송 묶음만 직접 열 수 있음', () => {
  const targetRef = { purchaseRequestLineIds: ['l1', 'l2'], draftId: 'd1' }
  const alert = n({ kind: 'HUMAN_REVIEW', purchaseRequestId: 'p', targetRef })
  assert.equal(transferFor(alert, 2), 'd1')
  assert.equal(transferFor(alert, 1), undefined)
  assert.equal(transferFor(alert, 0), undefined)
  assert.equal(transferFor(n({ targetRef: { ...targetRef, quoteId: 'q1' } }), 2), undefined)
  assert.equal(transferFor(n({ targetRef: { purchaseRequestLineIds: ['l1', 'l2'] } }), 2), undefined)
})

test('알림이 견적이나 ERP 전송을 가리키면 함께 열고, 아니면 대화만 엶', async () => {
  const of = (targetRef: Notification['targetRef']) => aimOf({ targetRef }, async (id) => `${id}의 업체`)
  assert.deepEqual(await of({ purchaseRequestLineIds: ['l1'], quoteId: 'q1' }), { quoteId: 'q1', rfqVendorId: 'q1의 업체' })
  assert.deepEqual(await of({ purchaseRequestLineIds: ['l1', 'l2'], draftId: 'd1' }), { draftId: 'd1' })
  assert.deepEqual([await of({ purchaseRequestLineIds: ['l1'] }), await of(null)], [undefined, undefined])
})

test('이름이 겹쳐 대화가 여러 개면 알림의 품목행과 같은 대화 하나만 고름', () => {
  const read = (...ids: string[]) => ({ status: 'fulfilled' as const, value: { currentStatus: ids.map((purchaseRequestLineId) => ({ purchaseRequestLineId })) } })
  const failed = { status: 'rejected' as const, reason: null }
  assert.equal(ownOf(['a', 'b'], [read('l1'), read('l2')], 'l2'), 'b')
  assert.equal(ownOf(['a', 'b'], [failed, read('l2')], 'l2'), 'b')
  assert.equal(ownOf(['a', 'b'], [read('l2', 'l1'), read('l3')], 'l2'), undefined) // 여러 품목의 대화는 고르지 않음
  assert.equal(ownOf(['a', 'b'], [read('l2'), read('l2')], 'l2'), undefined)
})
