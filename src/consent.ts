export type ScopeConsent = {
  turnId: string // 물은 턴. 답을 이 턴에 맞춰 저장함
  includedLines: { rawText: string; itemName: string | null; requestedQty: string | number | null; requestedUom: string | null }[]
  excludedServices: string[]
}

// 모르는 수량이나 단위는 비워 두지 않고 확인이 필요하다고 알림
export function qtyText({ requestedQty: qty, requestedUom: uom }: Pick<ScopeConsent['includedLines'][number], 'requestedQty' | 'requestedUom'>) {
  if (qty == null && !uom) return '수량과 단위 확인 필요'
  if (qty == null) return `수량 확인 필요 (단위 ${uom})`
  const n = Number(qty).toLocaleString('ko-KR')
  return uom ? `${n} ${uom}` : `${n} (단위 확인 필요)`
}
