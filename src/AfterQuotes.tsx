import { useEffect, useId, useRef, useState } from 'react'
import { afterOf, changesOf, undecidedOf, type AfterQuote } from './after'
import { api, type ApiError } from './api'
import { whenOf } from './conversations'
import { keyFor } from './hold'

const keys = new Map<string, string>() // 응답을 못 받고 다시 눌러도 목록이 두 개 생기지 않게 화면 밖에 둠

type Props = {
  lineId: string
  latest: string // 맨 위 전송. 그 전송을 끝낸 뒤 같은 이유로 다시 정하면 새 요청이어야 함
  round: number // 바뀌면 다시 읽음
  active: boolean // 끝나지 않은 전송이 있으면 새 목록을 만들 수 없음
  locked: boolean
  onChanged: () => void
  onSignedOut: () => void
}

// ERP 전송이 끝난 뒤에 온 견적을 다시 보낼지 담당자가 정함(U-065, U-066). 다시 보내기로 해도 목록만 만들고 보내지 않음
export function AfterQuotes({ lineId, latest, round, active, locked, onChanged, onSignedOut }: Props) {
  const [list, setList] = useState<AfterQuote[]>()
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const [saving, setSaving] = useState(false)
  const [said, setSaid] = useState<string>()
  const [error, setError] = useState<string>()
  const [asked, setAsked] = useState<{ quote: AfterQuote; again: boolean }>()
  const [reason, setReason] = useState('')
  const box = useRef<HTMLDivElement>(null)
  const sure = useRef<HTMLDialogElement>(null)
  const id = useId()

  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    api<AfterQuote[]>('GET', `/purchase-request-lines/${encodeURIComponent(lineId)}/post-handoff-quotes`, { signal }).then((data) => {
      setList(data.filter((q) => q.rehandoffDecision !== 'REAPPLY')) // 다시 보내기로 한 견적은 전송 목록에 나옴
      setFailed(false)
    }, (e: ApiError) => {
      if (signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      setFailed(true)
    })
    return () => stop.abort()
  }, [lineId, round, tries])

  // 전송 목록에서 다른 일을 하면 앞서 한 말은 지난 일이 됨
  useEffect(() => { setSaid(undefined); setError(undefined) }, [round])

  const ask = (quote: AfterQuote, again: boolean) => {
    setAsked({ quote, again })
    setReason('')
    sure.current!.showModal()
  }
  const save = async () => {
    const { quote, again } = asked!
    sure.current!.close()
    box.current!.focus({ preventScroll: true }) // 저장하는 동안 누른 버튼을 쓸 수 없음
    setSaving(true)
    setSaid(undefined)
    setError(undefined)
    const path = `/quotes/${encodeURIComponent(quote.quoteId)}/rehandoff-decision`
    const body = { decision: again ? 'REAPPLY' : 'KEEP', reason: reason.trim() }
    try {
      await api('POST', path, { body, idempotencyKey: keyFor(keys, latest + path + JSON.stringify(body)) })
      setSaid(again ? `${quote.vendorName}의 새 견적으로 보낼 목록을 만들었어요. 아래에서 승인해야 ERP로 보내요.` : `${quote.vendorName}의 새 견적은 보내지 않기로 했어요.`)
    } catch (e) {
      if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
      setError(undecidedOf(e as ApiError))
    }
    setSaving(false)
    setTries((n) => n + 1)
    onChanged()
  }

  const off = locked || saving
  if (!list?.length && !failed && !said && !error) return null
  return (
    <div ref={box} tabIndex={-1} role="group" aria-labelledby={id + 'title'}>
      <p id={id + 'title'}><b>전송이 끝난 뒤에 온 견적</b></p>
      <div role="status">
        {saving && <p className="note">저장하고 있어요.</p>}
        {said && <p>{said}</p>}
        {error && <p className="err">{error}</p>}
        {failed && <p className="err">전송이 끝난 뒤에 온 견적이 있는지 확인하지 못했어요.</p>}
      </div>
      {failed && <button type="button" className="btn btn-sec" onClick={() => { box.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 불러오기</button>}
      {!!list?.length && (
        <ul>
          {list.map((q) => (
            <li key={q.quoteId}>
              <p><b>{q.vendorName}</b></p>
              <p className="note">{whenOf(q.receivedAt)} 도착</p>
              {changesOf(q).map((text) => <p key={text}>{text}</p>)}
              <p>{afterOf(q, active)}</p>
              {!active && <button type="button" className="btn btn-sec" aria-label={`${q.vendorName} 새 견적으로 다시 보내기`} disabled={off} onClick={() => ask(q, true)}>새 견적으로 다시 보내기</button>}
              {!q.rehandoffDecision && <> <button type="button" className="btn btn-sec" aria-label={`${q.vendorName} 새 견적 보내지 않기`} disabled={off} onClick={() => ask(q, false)}>보내지 않기</button></>}
            </li>
          ))}
        </ul>
      )}
      <dialog ref={sure} aria-labelledby={id} onClose={(e) => e.stopPropagation() /* React에서는 바깥 창의 onClose까지 올라감 */}>
        <h2 id={id}>{asked && `${asked.quote.vendorName}의 새 견적${asked.again ? '으로 ERP에 다시 보낼까요?' : '을 보내지 않을까요?'}`}</h2>
        <p>{asked?.again ? '보낼 목록만 만들고 바로 보내지는 않아요. 목록을 만든 뒤에는 이 결정을 바꿀 수 없어요.' : 'ERP에 보낸 내용은 바뀌지 않아요. 나중에 다시 보내기로 바꿀 수 있어요.'}</p>
        <form onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div>
            <label htmlFor={id + 'reason'}>이유</label>
            <input id={id + 'reason'} value={reason} required pattern=".*\S.*" title="이유를 써 주세요" autoFocus maxLength={500} autoComplete="off" onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() } /* 목록을 만들면 되돌릴 수 없으므로 버튼으로만 정함 */} />
          </div>
          <button type="button" className="btn btn-sec" onClick={() => sure.current!.close()}>돌아가기</button>
          <button type="submit" className="btn btn-pri">{asked?.again ? '보낼 목록 만들기' : '보내지 않기'}</button>
        </form>
      </dialog>
    </div>
  )
}
