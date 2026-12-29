import { useEffect, useRef, useState } from 'react'
import { api, goneOf, type ApiError } from './api'
import { seoulNow } from './mail'
import { FixForm } from './FixForm'
import { LatestForm } from './LatestForm'
import { SourceForm } from './SourceForm'
import { fixable, isRead, rowsOf, standingOf, titleOf, type Quote } from './quote'

// 같은 업체의 회신끼리 나누는 상태
export type Shared = {
  fixes: number // 늘면 펼쳐 둔 견적을 모두 다시 읽음
  unsettled: boolean // 어느 견적이 최신인지 정해야 함
  onUnsettled: () => void
  onFixed: (settled?: true) => void
}
type Props = Shared & { empNo: string; quoteIds: string[]; label: string; readOnly: boolean; onChanged: (text: string) => void; onSignedOut: () => void }

// 회신에 든 견적판(U-070). 상태가 바뀔 수 있어 펼칠 때마다, 그리고 어느 견적이든 값을 고칠 때마다 읽음
export function QuoteView({ empNo, quoteIds, label, readOnly, fixes, unsettled, onUnsettled, onFixed, onChanged, onSignedOut }: Props) {
  const [open, setOpen] = useState(false)
  const [quotes, setQuotes] = useState<Quote[]>()
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const [saved, setSaved] = useState<string>() // 방금 고친 값의 안내
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const stop = new AbortController()
    setQuotes(undefined)
    setFailed(false)
    Promise.all(quoteIds.map((id) => api<Quote>('GET', `/quotes/${encodeURIComponent(id)}`, { signal: stop.signal }))).then((all) => {
      setQuotes(all.sort((a, b) => b.versionNo - a.versionNo))
      if (all.some((q) => q.status === 'VERSION_CONFIRM_WAIT')) onUnsettled()
    }, (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      const gone = goneOf(e, '그 견적을')
      if (gone) return onChanged(gone.text)
      setFailed(true)
    })
    return () => stop.abort()
  }, [open, tries, fixes])

  const reread = (text: string, settled?: true) => {
    toggle.current?.focus() // 다시 읽는 동안 칸이 사라짐. 저장하는 동안 창을 닫았으면 없음
    setSaved(text)
    onFixed(settled)
  }
  const text = open ? '견적 내용 접기' : '견적 내용 보기'
  return (
    <>
      <p><button type="button" className="link" ref={toggle} aria-label={`${label} ${text}`} onClick={() => { setSaved(undefined); setOpen(!open) }}>{text}</button></p>
      <div role="status">
        {open && saved && <p>{saved}</p>}
        {open && !quotes && !failed && <p className="note">견적을 불러오고 있어요.</p>}
        {open && failed && <p className="err">견적을 불러오지 못했어요.</p>}
        {open && quotes && <span className="sr">견적을 불러왔어요.</span>}
      </div>
      {open && failed && <button type="button" className="btn btn-sec" onClick={() => { toggle.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 확인</button>}
      {open && quotes?.map((q) => {
        const file = q.sourceCandidates.find((c) => c.rawDocId === q.sourceDocId)?.name
        return (
          <div className="reply" key={q.quoteId}>
            <p><b>{titleOf(q)}</b></p>
            <p>{standingOf(q)}</p>
            {file && <p className="note">견적서: {file}</p>}
            {isRead(q) && <dl>{rowsOf(q, seoulNow().slice(0, 10)).map((r) => <div key={r.label}><dt>{r.label}</dt><dd>{r.value}{r.notes.map((n, i) => <span key={i}>{n}</span>)}</dd></div>)}</dl>}
            {!readOnly && fixable(q) && <FixForm empNo={empNo} quote={q} onSaved={reread} onGone={onChanged} onSignedOut={onSignedOut} />}
            {!readOnly && unsettled && fixable(q) && <LatestForm quote={q} onDone={(text) => reread(text, true)} onGone={onChanged} onSignedOut={onSignedOut} />}
            {!readOnly && <SourceForm quote={q} onChanged={onChanged} onSignedOut={onSignedOut} />}
          </div>
        )
      })}
    </>
  )
}
