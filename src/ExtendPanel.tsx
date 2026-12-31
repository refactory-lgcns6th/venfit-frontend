import { useEffect, useId, useRef, useState } from 'react'
import { api, type ApiError } from './api'
import { keyFor } from './hold'
import { unsure } from './mail'
import { earliestDay, endOf, extendable, quotedAny, type Rfq } from './rfq'
import { keepUnsent, unsentOf } from './unsent'

type Action = 'EXTEND' | 'REVIEW_RECEIVED' | 'SEARCH_MORE'
type Props = { empNo: string; rfq: Rfq; frozen: boolean; busy: boolean; onChanged: () => void; onSearchMore?: () => void; onClose: () => void; onSignedOut: () => void }

const keys = new Map<string, string>() // 응답을 못 받고 닫았다 다시 눌러도 한 번만 저장되게 화면 밖에 둠
const saves = new Map<string, Promise<void>>() // 저장 중 다시 연 창도 같은 결과를 기다림

const REFUSED: Record<string, string> = {
  INVALID_DUE_DATE: '새 회신 기한은 지금과 고른 업체의 기한보다 뒤여야 해요. 지금 기한을 확인해 주세요.',
  VENDOR_NOT_ELIGIBLE: '고른 업체 중에 이미 끝난 곳이 있어 기한을 바꾸지 않았어요. 업체별 상태를 확인해 주세요.',
  ALREADY_SELECTED: '이미 업체를 선정한 품목이라 회신 마감을 처리할 수 없어요.',
}

// U-063. 기한을 늘리거나, 기한이 지난 업체를 더 기다리지 않고 진행할 방법을 정함. 업체에는 알리지 않음
export function ExtendPanel({ empNo, rfq, frozen, busy, onChanged, onSearchMore, onClose, onSignedOut }: Props) {
  const path = `/rfqs/${encodeURIComponent(rfq.rfqId)}/deadline-decisions`
  const all = extendable(rfq)
  const overdue = all.filter((v) => v.overdue)
  const choices: { action: Action; name: string; note: string; blocked?: string | false }[] = [
    { action: 'EXTEND', name: '회신 기한 늘리기', note: '고른 업체의 회신을 더 기다려요.' },
    { action: 'REVIEW_RECEIVED', name: '받은 견적으로 진행하기', note: '고른 업체를 더 기다리지 않고 견적을 비교해요.', blocked: !quotedAny(rfq) && '아직 견적서를 보낸 업체가 없어요.' },
    { action: 'SEARCH_MORE', name: '추가 후보 찾기', note: '같은 조건에서 아직 추천하지 않은 업체를 찾아요.', blocked: !onSearchMore && '지금은 추가 후보를 찾을 수 없어요. 이유는 추천 업체 카드에서 확인해 주세요.' },
  ]
  const [wanted, setWanted] = useState<Action>('EXTEND')
  const { action, name } = (overdue.length && choices.find((c) => c.action === wanted && !c.blocked)) || choices[0] // 다시 읽은 뒤 고를 수 없게 됐으면 처음으로 돌아감
  const extending = action === 'EXTEND'
  const vendors = extending ? all : overdue
  const [picked, setPicked] = useState(() => vendors.filter((v) => v.overdue || vendors.length === 1).map((v) => v.rfqVendorId))
  const [day, setDay] = useState('')
  const [reason, setReason] = useState(() => unsentOf(empNo, path))
  const [saving, setSaving] = useState(false)
  const [result, setResult] = useState<{ text: string; error?: true }>()
  const box = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const id = useId()
  const title = overdue.length ? '회신 마감 처리하기' : '회신 기한 늘리기'

  useEffect(() => { box.current!.showModal() }, [])

  const chosen = vendors.filter((v) => picked.includes(v.rfqVendorId))
  const min = earliestDay(chosen.map((v) => v.deadline))
  const write = (text: string) => {
    setReason(text)
    keepUnsent(empNo, path, text)
  }
  const save = async () => {
    const request = { action, rfqVendorIds: chosen.map((v) => v.rfqVendorId), ...(extending && { newDeadlineAt: endOf(day) }), reason: reason.trim() }
    const about = empNo + path + JSON.stringify(request)
    setSaving(true)
    setResult(undefined)
    body.current!.focus({ preventScroll: true }) // 저장하는 동안 누른 버튼을 쓸 수 없음
    try {
      let pending = saves.get(about)
      if (!pending) {
        pending = api('POST', path, { body: request, idempotencyKey: keyFor(keys, about) }).then(() => {
          keys.delete(about) // 성공한 뒤의 다음 결정은 새 요청임
          onChanged()
          if (action === 'SEARCH_MORE') onSearchMore!()
        }).finally(() => saves.delete(about))
        saves.set(about, pending)
      }
      await pending
      write('')
      if (action === 'SEARCH_MORE') {
        box.current?.close() // 저장하는 동안 창을 닫았을 수 있음
        return
      }
      setResult({ text: extending ? `${chosen.length}곳의 회신 기한을 늘렸어요. 업체에는 따로 알려 주세요.` : '받은 견적으로 진행하기로 했어요. 이 창을 닫고 견적 비교하기를 눌러 주세요.' })
      setPicked([])
      setDay('')
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      setResult({ text: unsure({ code }) ? !extending ? '결정이 저장됐는지 확인하지 못했어요. 다시 눌러도 한 번만 저장돼요.' : '회신 기한을 늘렸는지 확인하지 못했어요. 아래에서 업체별 기한을 확인하고, 그대로면 다시 눌러 주세요.' : REFUSED[code] ?? message, error: true })
      if (code !== 'REASON_REQUIRED') onChanged() // 거절됐으면 그사이 바뀐 것이고, 응답만 못 받았으면 이미 저장됐을 수 있음
    } finally {
      setSaving(false)
    }
  }

  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>{title}</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        <div role="status">
          {saving && <p className="note">저장하고 있어요.</p>}
          {result && <p className={result.error && 'err'}>{result.text}</p>}
        </div>
        {!frozen && (
          <form className="resolve" aria-label={title} onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault() }} onSubmit={(e) => { e.preventDefault(); if (!saving && !busy) void save() }}>
            {!!overdue.length && (
              <fieldset disabled={saving}>
                <legend>회신 기한이 지난 업체가 있어요. 어떻게 할까요?</legend>
                {choices.map((c) => (
                  <label key={c.action}>
                    <input type="radio" name={id} checked={action === c.action} disabled={!!c.blocked} onChange={() => { setWanted(c.action); setResult(undefined) }} />
                    <span>{c.name}<span className="note">{c.blocked || c.note}</span></span>
                  </label>
                ))}
              </fieldset>
            )}
            <fieldset disabled={saving}>
              <legend>{extending ? '기한을 늘릴 업체' : '더 기다리지 않을 업체'}</legend>
              {vendors.map((v) => (
                <label key={v.rfqVendorId}>
                  <input type="checkbox" checked={picked.includes(v.rfqVendorId)} onChange={(e) => setPicked(e.target.checked ? [...picked, v.rfqVendorId] : picked.filter((x) => x !== v.rfqVendorId))} />
                  <span>{v.name}<span className="note">{v.text}</span></span>
                </label>
              ))}
            </fieldset>
            {extending && <div>
              <label htmlFor={id + 'day'}>새 회신 기한</label>
              <input id={id + 'day'} type="date" required min={min} max="9999-12-31" value={day} readOnly={saving} onChange={(e) => setDay(e.target.value)} />
            </div>}
            <div>
              <label htmlFor={id + 'why'}>사유</label>
              <input id={id + 'why'} required pattern=".*\S.*" title="사유를 써 주세요." maxLength={500} autoComplete="off" value={reason} readOnly={saving} onChange={(e) => write(e.target.value)} />
            </div>
            <p className="note">{extending && '고른 날이 끝날 때까지로 바뀌고, 줄일 수는 없어요. '}업체에 안내 메일은 나가지 않아요.</p>
            <button type="submit" className="btn btn-pri" disabled={!chosen.length} aria-disabled={saving || busy}>{chosen.length ? extending ? `${chosen.length}곳 기한 늘리기` : name : '업체를 골라 주세요'}</button>
          </form>
        )}
      </div>
    </dialog>
  )
}
