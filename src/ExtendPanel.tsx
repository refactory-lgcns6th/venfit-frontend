import { useEffect, useId, useRef, useState } from 'react'
import { api, type ApiError } from './api'
import { keyFor } from './hold'
import { unsure } from './mail'
import { earliestDay, endOf, extendable, type Rfq } from './rfq'
import { keepUnsent, unsentOf } from './unsent'

type Props = { empNo: string; rfq: Rfq; frozen: boolean; busy: boolean; onChanged: () => void; onClose: () => void; onSignedOut: () => void }

const REFUSED: Record<string, string> = {
  INVALID_DUE_DATE: '새 회신 기한은 지금과 고른 업체의 기한보다 뒤여야 해요. 지금 기한을 확인해 주세요.',
  VENDOR_NOT_ELIGIBLE: '고른 업체 중에 이미 끝난 곳이 있어 기한을 바꾸지 않았어요. 업체별 상태를 확인해 주세요.',
  ALREADY_SELECTED: '이미 업체를 선정한 품목이라 회신 기한을 바꿀 수 없어요.',
}

// U-063. 고른 업체의 기한만 늘리고 업체에는 알리지 않음
export function ExtendPanel({ empNo, rfq, frozen, busy, onChanged, onClose, onSignedOut }: Props) {
  const path = `/rfqs/${encodeURIComponent(rfq.rfqId)}/deadline-decisions`
  const vendors = extendable(rfq)
  const [picked, setPicked] = useState(() => vendors.filter((v) => v.overdue || vendors.length === 1).map((v) => v.rfqVendorId))
  const [day, setDay] = useState('')
  const [reason, setReason] = useState(() => unsentOf(empNo, path))
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ text: string; error?: true }>()
  const keys = useRef(new Map<string, string>())
  const box = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => { box.current!.showModal() }, [])

  const chosen = vendors.filter((v) => picked.includes(v.rfqVendorId))
  const min = earliestDay(chosen.map((v) => v.deadline))
  const write = (text: string) => {
    setReason(text)
    keepUnsent(empNo, path, text)
  }
  const save = async () => {
    const request = { action: 'EXTEND', rfqVendorIds: chosen.map((v) => v.rfqVendorId), newDeadlineAt: endOf(day), reason: reason.trim() }
    setSaving(true)
    setResult(undefined)
    body.current!.focus({ preventScroll: true }) // 저장하는 동안 누른 버튼을 쓸 수 없음
    try {
      await api('POST', path, { body: request, idempotencyKey: keyFor(keys.current, JSON.stringify(request)) })
      setResult({ text: `${chosen.length}곳의 회신 기한을 늘렸어요. 업체에는 따로 알려 주세요.` })
      setPicked([])
      setDay('')
      write('')
      onChanged()
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      setResult({ text: unsure({ code }) ? '회신 기한을 늘렸는지 확인하지 못했어요. 아래에서 업체별 기한을 확인하고, 그대로면 다시 눌러 주세요.' : REFUSED[code] ?? message, error: true })
      if (code !== 'REASON_REQUIRED') onChanged() // 거절됐으면 그사이 바뀐 것이고, 응답만 못 받았으면 이미 저장됐을 수 있음
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>회신 기한 늘리기</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        <div role="status">
          {saving && <p className="note">저장하고 있어요.</p>}
          {result && <p className={result.error && 'err'}>{result.text}</p>}
        </div>
        {!frozen && (
          <form className="resolve" aria-label="회신 기한 늘리기" onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault() }} onSubmit={(e) => { e.preventDefault(); if (!saving && !busy) void save() }}>
            <fieldset disabled={saving}>
              <legend>기한을 늘릴 업체</legend>
              {vendors.map((v) => (
                <label key={v.rfqVendorId}>
                  <input type="checkbox" checked={picked.includes(v.rfqVendorId)} onChange={(e) => setPicked(e.target.checked ? [...picked, v.rfqVendorId] : picked.filter((x) => x !== v.rfqVendorId))} />
                  <span>{v.name}<span className="note">{v.text}</span></span>
                </label>
              ))}
            </fieldset>
            <div>
              <label htmlFor={id + 'day'}>새 회신 기한</label>
              <input id={id + 'day'} type="date" required min={min} max="9999-12-31" value={day} readOnly={saving} onChange={(e) => setDay(e.target.value)} />
            </div>
            <div>
              <label htmlFor={id + 'why'}>사유</label>
              <input id={id + 'why'} required pattern=".*\S.*" title="사유를 써 주세요." maxLength={500} autoComplete="off" value={reason} readOnly={saving} onChange={(e) => write(e.target.value)} />
            </div>
            <p className="note">고른 날이 끝날 때까지로 바뀌고, 줄일 수는 없어요. 업체에 안내 메일은 나가지 않아요.</p>
            <button type="submit" className="btn btn-pri" disabled={!chosen.length} aria-disabled={saving || busy}>{chosen.length ? `${chosen.length}곳 기한 늘리기` : '업체를 골라 주세요'}</button>
          </form>
        )}
      </div>
    </dialog>
  )
}
