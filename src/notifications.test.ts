import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cursorAfter, merge, stack, titleOf, type Notification } from './notifications.ts'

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
