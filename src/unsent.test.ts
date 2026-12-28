import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { keepUnsent, moveUnsent, unsentOf } from './unsent.ts'

beforeEach(() => {
  const saved = new Map<string, string>()
  globalThis.sessionStorage = {
    getItem: (k: string) => saved.get(k) ?? null,
    setItem: (k: string, v: string) => void saved.set(k, v),
    removeItem: (k: string) => void saved.delete(k),
  } as Storage
})

test('쓰던 글은 사람과 대화마다 따로 남음', () => {
  keepUnsent('E1', undefined, '새 글')
  keepUnsent('E1', 'c1', '이어 쓰던 글')
  assert.equal(unsentOf('E1'), '새 글')
  assert.equal(unsentOf('E1', 'c1'), '이어 쓰던 글')
  assert.equal(unsentOf('E2'), '')
  keepUnsent('E1', 'c1', '')
  assert.equal(unsentOf('E1', 'c1'), '')
})

test('새 대화가 생기면 쓰던 글이 그 대화로 옮겨 감', () => {
  keepUnsent('E1', undefined, '다음 질문')
  moveUnsent('E1', 'c1')
  assert.equal(unsentOf('E1'), '')
  assert.equal(unsentOf('E1', 'c1'), '다음 질문')
})
