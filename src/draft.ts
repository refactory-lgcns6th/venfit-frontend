export type Item = { itemCode: string; standardName: string; spec: string | null; orderUnit: string }
export type ItemChoice = { purchaseRequestLineId: string; result: 'MULTIPLE' | 'NONE' | 'LOOKUP_FAILED' | 'FORBIDDEN'; items: Item[] }
export type DraftLine = { purchaseRequestId: string; purchaseRequestLineId: string; rawText: string; itemName: string | null; erpItemCode: string | null; lineStatus: string; erpQty?: string | null; erpUom?: string | null }
export type Draft = { purchaseRequestId: string; versionNo: number; lines: Omit<DraftLine, 'purchaseRequestId'>[] }

const FIELD: Record<string, string> = { itemName: '품목명', specs: '규격', requestedQty: '수량', requestedUom: '단위', requestedDeliveryDate: '희망 입고일' }

// 품목명이 같고 규격만 다른 행이 있어 요청자가 쓴 원문을 먼저 씀
export const nameOf = (line?: Pick<DraftLine, 'rawText' | 'itemName'>) => line?.rawText || line?.itemName

// 이름을 모르는 항목은 답변 문장이 묻고 있으므로 영문 필드명을 드러내지 않음
export const missingOf = (fields: string[]) => fields.map((f) => FIELD[f]).filter(Boolean).join(', ')

// 고른 뒤 품목행 상태에 따라 요청자가 알아야 할 것
export function resultOf(line: Pick<DraftLine, 'lineStatus' | 'erpQty' | 'erpUom'>) {
  if (line.lineStatus === 'ITEM_UNREGISTERED') return 'ERP에 없는 품목이라 구매요청을 아직 등록할 수 없어요. 사내 품목 등록을 마친 뒤 다시 찾아 주세요.'
  if (line.lineStatus === 'QTY_HOLD') return '요청한 수량을 ERP 단위로 바꿀 근거가 없어 등록을 보류했어요. 주문할 수량과 단위를 말씀해 주세요.'
  return line.erpQty ? `ERP 등록 수량 ${Number(line.erpQty).toLocaleString('ko-KR')} ${line.erpUom ?? ''}`.trim() : ''
}
