import { useId, useRef, useState } from 'react'
import { missingOf, type Checked, type Receipt } from './transfer'

const typed = new Map<string, Checked>() // 창을 닫았다 열어도 쓰던 값을 잃지 않게 화면 밖에 둠

// ERP에서 끝내 확인되지 않는 접수를 담당자가 확인한 결과로 정함(U-147)
export function ReceiptForm({ receipt, locked, onSave }: { receipt: Receipt; locked: boolean; onSave: (checked: Checked) => void }) {
  const [checked, setChecked] = useState(() => typed.get(receipt.handoffReceiptId))
  const pressed = useRef(false) // 열거나 그만둔 버튼이 사라져도 초점이 여기에 남게 함
  const id = useId()
  const name = receipt.vendorName ?? '업체명 없음'
  const change = (next?: Checked) => {
    setChecked(next)
    if (next) typed.set(receipt.handoffReceiptId, next)
    else typed.delete(receipt.handoffReceiptId)
  }
  if (!checked) return <button type="button" className="btn btn-sec" aria-label={`${name} 접수 결과 직접 정하기`} disabled={locked} autoFocus={pressed.current} onClick={() => { pressed.current = true; change({ receiptNo: '', same: false, note: '' }) }}>직접 정하기</button>

  const missing = missingOf(checked)
  return (
    // 되돌릴 수 없어서 버튼으로만 저장함
    <form className="resolve" aria-label={`${name} 접수 결과 직접 정하기`} onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault() }} onSubmit={(e) => { e.preventDefault(); if (!locked && !missing) onSave(checked) }}>
      <fieldset disabled={locked}>
        <legend>ERP에 이 견적이 접수됐나요?</legend>
        <label><input type="radio" name={id} autoFocus={pressed.current} checked={checked.received === true} onChange={() => change({ ...checked, received: true })} />접수됐어요</label>
        <label><input type="radio" name={id} checked={checked.received === false} onChange={() => change({ ...checked, received: false })} />접수되지 않았어요</label>
      </fieldset>
      {checked.received && (
        <>
          <div>
            <label htmlFor={id + 'no'}>ERP에서 확인한 접수번호</label>
            <input id={id + 'no'} value={checked.receiptNo} readOnly={locked} maxLength={64} autoComplete="off" onChange={(e) => change({ ...checked, receiptNo: e.target.value })} />
          </div>
          <fieldset disabled={locked}>
            <label><input type="checkbox" checked={checked.same} onChange={(e) => change({ ...checked, same: e.target.checked })} />승인한 견적과 ERP에 접수된 내용이 같은 것을 확인했어요</label>
          </fieldset>
        </>
      )}
      <div>
        <label htmlFor={id + 'note'}>확인한 근거</label>
        <textarea id={id + 'note'} rows={3} maxLength={500} value={checked.note} readOnly={locked} onChange={(e) => change({ ...checked, note: e.target.value })} />
      </div>
      <p id={id + 'missing'} className="note">{missing ?? '정하면 되돌릴 수 없어요.'}</p>
      <button type="submit" className="btn btn-pri" disabled={locked || !!missing} aria-describedby={id + 'missing'}>이 결과로 정하기</button>
      <button type="button" className="btn btn-sec" disabled={locked} onClick={() => { pressed.current = true; change() }}>그만두기</button>
    </form>
  )
}
