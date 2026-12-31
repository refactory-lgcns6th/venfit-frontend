import { useEffect, useRef, useState } from 'react'
import { api, goneOf, type ApiError } from './api'
import { seoulNow } from './mail'
import { FixForm } from './FixForm'
import { LateForm } from './LateForm'
import { LatestForm } from './LatestForm'
import { ReinquiryForm, type Reinquiry } from './ReinquiryForm'
import { SourceForm } from './SourceForm'
import { fixable, isRead, isReading, rowsOf, standingOf, titleOf, type Quote } from './quote'
import { useDownload } from './useDownload'

// 같은 업체의 회신끼리 나누는 상태
export type Shared = {
  aimed?: string // 처음에 펼쳐 보일 견적
  reinquiry?: Reinquiry // 다시 물을 수 있는 회신에만 있음
  quotedAt?: string // 견적이 든 회신을 가장 늦게 받은 시각
  fixes: number // 늘면 펼쳐 둔 견적을 모두 다시 읽음
  unsettled: boolean // 어느 견적이 최신인지 정해야 함
  onUnsettled: () => void
  onFixed: (settled?: true) => void
}
type Props = Shared & { empNo: string; quoteIds: string[]; late: boolean; label: string; readOnly: boolean; closed: boolean; onChanged: (text: string) => void; onSignedOut: () => void }

const REREAD = 5000

// 회신에 든 견적판(U-070). 상태가 바뀔 수 있어 펼칠 때마다, 그리고 어느 견적이든 값을 고칠 때마다 읽음
export function QuoteView({ empNo, aimed, reinquiry, quoteIds, late, label, readOnly, closed, fixes, unsettled, onUnsettled, onFixed, onChanged, onSignedOut }: Props) {
  const [open, setOpen] = useState(!!aimed && quoteIds.includes(aimed))
  const [quotes, setQuotes] = useState<Quote[]>()
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const [saved, setSaved] = useState<string>() // 방금 고친 값의 안내
  const toggle = useRef<HTMLButtonElement>(null)
  const spot = useRef<HTMLDivElement>(null)
  const landed = useRef(false) // 다시 읽을 때는 보던 자리를 옮기지 않음
  const waiting = (q: Quote) => !closed && isReading(q) // 끝난 업무의 견적은 더 읽지 않음

  useEffect(() => {
    if (!open) return
    const stop = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    setQuotes(undefined)
    setFailed(false)
    const read = (again?: true) => {
      Promise.all(quoteIds.map((id) => api<Quote>('GET', `/quotes/${encodeURIComponent(id)}`, { signal: stop.signal }))).then((all) => {
        setQuotes(all.sort((a, b) => b.versionNo - a.versionNo))
        if (all.some((q) => q.status === 'VERSION_CONFIRM_WAIT')) onUnsettled()
        if (all.some(waiting)) timer = setTimeout(read, REREAD, true)
      }, (e: ApiError) => {
        if (stop.signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        const gone = goneOf(e, '그 견적을')
        if (gone) return onChanged(gone.text)
        if (again) timer = setTimeout(read, REREAD, true) // 보던 내용을 두고 다음에 다시 확인
        else setFailed(true)
      })
    }
    read()
    return () => { stop.abort(); clearTimeout(timer) }
  }, [open, tries, fixes, closed])

  useEffect(() => {
    if (landed.current || !spot.current) return
    landed.current = true
    spot.current.scrollIntoView()
    spot.current.focus({ preventScroll: true })
  }, [quotes])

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
        {open && quotes && <span className="sr">{quotes.some(waiting) ? '견적 내용을 확인하고 있어요.' : '견적을 불러왔어요.'}</span>}
      </div>
      {open && failed && <button type="button" className="btn btn-sec" onClick={() => { toggle.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 확인</button>}
      {open && quotes?.map((q) => {
        const file = q.sourceCandidates.find((c) => c.rawDocId === q.sourceDocId)?.name
        return (
          <div className="reply" key={q.quoteId} {...(q.quoteId === aimed && { ref: spot, tabIndex: -1 })}>
            <p><b>{titleOf(q)}</b></p>
            <p>{standingOf(q)}</p>
            {q.conversionFailure && <p>{q.conversionFailure.message}</p>}
            {waiting(q) && <p className="note">몇 분 넘게 걸릴 수 있어요. 다 읽으면 여기에 나와요. 창을 닫아도 계속 읽어요.</p>}
            {file && <SourceFile quote={q} name={file} onSignedOut={onSignedOut} />}
            {isRead(q) && <dl>{rowsOf(q, seoulNow().slice(0, 10)).map((r) => <div key={r.label}><dt>{r.label}</dt><dd>{r.value}{r.notes.map((n, i) => <span key={i}>{n}</span>)}</dd></div>)}</dl>}
            {!readOnly && late && q.status !== 'SUPERSEDED' && <LateForm quote={q} onDone={reread} onGone={onChanged} onSignedOut={onSignedOut} />}
            {!readOnly && fixable(q) && <FixForm empNo={empNo} quote={q} onSaved={reread} onGone={onChanged} onSignedOut={onSignedOut} />}
            {!readOnly && unsettled && fixable(q) && <LatestForm quote={q} onDone={(text) => reread(text, true)} onGone={onChanged} onSignedOut={onSignedOut} />}
            {!readOnly && reinquiry && q === quotes[0] && fixable(q) && <ReinquiryForm quote={q} reinquiry={reinquiry} />}
            {!readOnly && <SourceForm quote={q} onChanged={onChanged} onSignedOut={onSignedOut} />}
          </div>
        )
      })}
    </>
  )
}

// 견적을 읽은 원본과 변환본(U-071)
function SourceFile({ quote, name, onSignedOut }: { quote: Quote; name: string; onSignedOut: () => void }) {
  const file = useDownload(onSignedOut)
  const formats = [['pdf', '원본 내려받기'], ...(quote.convertStatus === 'CONVERTED' ? [['md', '변환본 내려받기']] : [])]
  return (
    <>
      <p className="note">견적서: {name}{formats.map(([format, text]) => <span key={format}> <button type="button" className="link" aria-label={`${titleOf(quote)} ${text}`} aria-disabled={file.busy} onClick={() => void file.take(`/quotes/${encodeURIComponent(quote.quoteId)}/source?format=${format}`, name)}>{text}</button></span>)}</p>
      {file.status}
    </>
  )
}
