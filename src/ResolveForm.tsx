import { useId, useRef, useState } from 'react'
import { earliestOf, missingOf, resolvePath, seoulNow, type Found, type Send } from './mail'
import { keepUnsent, unsentOf } from './unsent'

type Props = { empNo: string; send: Send; locked: boolean; onSave: (found: Found) => void }

// ERP에서 끝내 확인되지 않는 발송을 담당자가 확인한 결과로 풂(U-148)
export function ResolveForm({ empNo, send, locked, onSave }: Props) {
  const path = resolvePath(send)
  const [found, setFound] = useState<Found | undefined>(() => JSON.parse(unsentOf(empNo, path) || 'null') ?? undefined) // 닫기 전에 쓰던 값
  const pressed = useRef(false) // 열거나 그만둔 버튼이 사라져도 초점이 여기에 남게 함
  const id = useId()
  const change = (next?: Found) => {
    setFound(next)
    keepUnsent(empNo, path, next ? JSON.stringify(next) : '')
  }
  const missing = found && missingOf(found, send)

  return (
    <section>
      <h3>결과 직접 정하기</h3>
      <p>ERP에서 계속 확인되지 않으면 직접 확인한 결과로 정할 수 있어요. 정하면 되돌릴 수 없어요.</p>
      {!found && <button type="button" className="btn btn-sec" disabled={locked} autoFocus={pressed.current} onClick={() => { pressed.current = true; change({ sentAt: '', messageId: '', closed: false, note: '' }) }}>직접 정하기</button>}
      {found && (
        // 되돌릴 수 없어서 버튼으로만 저장함
        <form className="resolve" aria-label="결과 직접 정하기" onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault() }} onSubmit={(e) => { e.preventDefault(); if (!locked && !missing) onSave(found) }}>
          <fieldset disabled={locked}>
            <legend>메일이 나갔나요?</legend>
            <label><input type="radio" name={id} autoFocus={pressed.current} checked={found.sent === true} onChange={() => change({ ...found, sent: true })} />나갔어요</label>
            <label><input type="radio" name={id} checked={found.sent === false} onChange={() => change({ ...found, sent: false })} />나가지 않았어요</label>
          </fieldset>
          {found.sent === true && (
            <div>
              <label htmlFor={id + 'at'}>보낸 시각</label>
              <input id={id + 'at'} type="datetime-local" min={earliestOf(send)} max={seoulNow()} value={found.sentAt} readOnly={locked} onChange={(e) => change({ ...found, sentAt: e.target.value })} />
            </div>
          )}
          {found.sent === true && !send.externalRef && (
            <div>
              <label htmlFor={id + 'no'}>ERP나 메일함에서 확인한 메일 번호</label>
              <input id={id + 'no'} value={found.messageId} readOnly={locked} maxLength={64} autoComplete="off" onChange={(e) => change({ ...found, messageId: e.target.value })} />
            </div>
          )}
          {found.sent === false && (
            <fieldset disabled={locked}>
              <label><input type="checkbox" checked={found.closed} onChange={(e) => change({ ...found, closed: e.target.checked })} />ERP에 이 메일이 남아 있지 않거나 닫힌 것을 확인했어요</label>
              <p className="note">남아 있으면 나중에 나가서 업체가 메일을 두 번 받을 수 있어요.</p>
            </fieldset>
          )}
          <div>
            <label htmlFor={id + 'note'}>확인한 근거</label>
            <textarea id={id + 'note'} rows={3} maxLength={500} value={found.note} readOnly={locked} onChange={(e) => change({ ...found, note: e.target.value })} />
          </div>
          {missing && <p id={id + 'missing'} className="note">{missing}</p>}
          <button type="submit" className="btn btn-pri" disabled={locked || !!missing} aria-describedby={missing && id + 'missing'}>이 결과로 정하기</button>
          <button type="button" className="btn btn-sec" disabled={locked} onClick={() => { pressed.current = true; change() }}>그만두기</button>
        </form>
      )}
    </section>
  )
}
