import assert from 'node:assert/strict'
import { test } from 'node:test'
import { missingOf, nameOf, resultOf, rowsOf, saveLine, specsOf, upToDate, type Draft } from './draft.ts'

test('모르는 항목 이름은 빼고 보여 줌', () => {
  assert.equal(missingOf(['requestedQty', 'somethingNew', 'requestedDeliveryDate']), '수량, 희망 입고일')
})

test('품목명이 같은 행도 원문으로 구분함', () => {
  assert.equal(nameOf({ rawText: '육각볼트 M8 100개', itemName: '육각볼트' }), '육각볼트 M8 100개')
  assert.equal(nameOf(undefined), undefined)
})

test('고른 뒤 보류와 미등록을 등록 수량과 구분함', () => {
  assert.equal(resultOf({ lineStatus: 'READY', erpQty: '1200.500', erpUom: 'EA' }), 'ERP 등록 수량 1,200.5 EA')
  assert.equal(resultOf({ lineStatus: 'NEEDS_ANSWER' }), '')
  assert.match(resultOf({ lineStatus: 'QTY_HOLD', erpQty: '2.000' }), /보류/)
  assert.match(resultOf({ lineStatus: 'ITEM_UNREGISTERED' }), /ERP에 없는 품목/)
})

test('규격은 명세의 모양이면 읽기 쉽게, 아니면 받은 그대로 보여 줌', () => {
  assert.equal(specsOf({ category: ['베어링'], specList: [{ specName: '내경', unit: 'mm', value: 20 }, { specName: '온도', unit: '℃', minValue: -20, maxValue: 120 }, { specName: '재질', categorical: 'SUS304' }, { specName: '두께', unit: 'mm', minValue: 0 }, { specName: '폭', unit: 'mm', value: null }] }), '내경 20mm · 온도 -20℃ 이상 120℃ 이하 · 재질 SUS304 · 두께 0mm 이상 · 폭 값 없음')
  assert.equal(specsOf([{ name: '규격', value: 'M8' }]), '[{"name":"규격","value":"M8"}]')
  for (const empty of [null, undefined, '', [], {}, { category: [], specList: [] }]) assert.equal(specsOf(empty), '')
})

test('비었거나 확인하지 못한 항목을 표시하고, 단위가 다르면 두 수량을 모두 보여 줌', () => {
  const line = { purchaseRequestLineId: 'l', rawText: '볼트 10박스', itemName: '육각볼트', specs: 'M8', erpItemCode: 'V-1', lineStatus: 'READY', requestedQty: '10.000', requestedUom: 'BOX', erpQty: '2000.500', erpUom: 'EA', requestedDeliveryDate: '2027-01-15', missingFields: [] }
  const rows = rowsOf(line)
  assert.equal(rows.find((r) => r.label === '수량')!.value, '요청 10 BOX → ERP 등록 2,000.5 EA')
  assert.equal(rows.find((r) => r.label === '희망 입고일')!.value, '2027년 1월 15일')
  assert.ok(rows.every((r) => !r.check))
  const checks = rowsOf({ ...line, erpItemCode: null, requestedDeliveryDate: null, missingFields: ['requestedUom'] }).filter((r) => r.check).map((r) => r.label)
  assert.deepEqual(checks, ['품목코드', '수량', '희망 입고일'])
})

test('저장한 품목은 바로 앞 버전에만 합치고, 그 뒤로 오래된 초안은 보여 주지 않음', () => {
  const line = { rawText: '볼트', itemName: '볼트', erpItemCode: null, lineStatus: 'NEEDS_ANSWER', erpQty: '1.000' }
  const draft: Draft = { purchaseRequestId: 'p', versionNo: 2, status: 'ANSWER_WAIT', lines: [{ ...line, purchaseRequestLineId: 'a' }, { ...line, purchaseRequestLineId: 'b' }] }
  const saved = { versionNo: 3, line: { erpItemCode: 'V-1', lineStatus: 'QTY_HOLD' } }
  const next = saveLine(draft, 2, 'a', saved)
  assert.deepEqual([next.versionNo, next.lines[0].erpItemCode, next.lines[0].erpQty, next.lines[1]], [3, 'V-1', null, draft.lines[1]])
  assert.equal(upToDate(next, 3), next)
  // 버전 2를 못 읽은 채 1을 들고 있던 경우
  assert.equal(upToDate(saveLine({ ...draft, versionNo: 1 }, 2, 'a', saved), 3), undefined)
})
