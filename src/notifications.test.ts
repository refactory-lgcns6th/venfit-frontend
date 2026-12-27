import assert from 'node:assert/strict'
import { test } from 'node:test'
import { merge, titleOf, type Notification } from './notifications.ts'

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
