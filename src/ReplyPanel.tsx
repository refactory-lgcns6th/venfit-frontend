import { useEffect, useId, useRef, useState } from 'react'
import { api, download, type ApiError } from './api'
import { newestFirst, notesOf, receivedOf, typeOf, type ReceivedMail, type Reply } from './reply'

type Props = { rfqId: string; rfqVendorId: string; name: string; needsReply: boolean; readOnly: boolean; onAnswered: () => void; onClose: () => void; onSignedOut: () => void }

// U-059
export function ReplyPanel({ rfqId, rfqVendorId, name, needsReply, readOnly, onAnswered, onClose, onSignedOut }: Props) {
  const [replies, setReplies] = useState<Reply[]>()
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const [answer, setAnswer] = useState<{ saving?: true; done?: true; error?: string }>({})
  const box = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => { box.current!.showModal() }, [])
  useEffect(() => {
    const stop = new AbortController()
    setFailed(false)
    api<Reply[]>('GET', `/rfqs/${encodeURIComponent(rfqId)}/replies?${new URLSearchParams({ rfqVendorId })}`, { signal: stop.signal }).then((list) => setReplies(newestFirst(list)), (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      setFailed(true)
    })
    return () => stop.abort()
  }, [rfqId, rfqVendorId, tries])

  // U-134. 다시 눌러도 결과가 같음
  const complete = async () => {
    body.current!.focus({ preventScroll: true })
    setAnswer({ saving: true })
    try {
      await api('POST', `/rfq-vendors/${encodeURIComponent(rfqVendorId)}/buyer-reply/complete`, { body: {} })
      setAnswer({ done: true })
      onAnswered()
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      setAnswer({ error: message })
    }
  }

  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>{name} 회신</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        <div role="status">
          {needsReply && !answer.done && <p>답변이 필요한 질문이 있어요. 답변은 메일에서 직접 보내 주세요.</p>}
          {answer.saving && <p className="note">저장하고 있어요.</p>}
          {answer.done && <p>답변한 것으로 표시했어요.</p>}
          {needsReply && answer.error && <p className="err">{answer.error}</p>}
          {!replies && !failed && <p className="note">회신을 불러오고 있어요.</p>}
          {failed && <p className="err">회신을 불러오지 못했어요.</p>}
          {replies?.length === 0 && <p className="note">아직 받은 회신이 없어요.</p>}
        </div>
        {needsReply && !readOnly && !!replies && !answer.done && <button type="button" className="btn btn-sec" disabled={answer.saving} onClick={() => void complete()}>답변했어요</button>}
        {failed && <button type="button" className="btn btn-sec" onClick={() => { body.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 확인</button>}
        {!!replies?.length && <ul>{replies.map((r) => <ReplyItem key={r.mailMessageId} reply={r} onSignedOut={onSignedOut} />)}</ul>}
      </div>
    </dialog>
  )
}

// 본문은 펼칠 때 불러옴(U-060)
function ReplyItem({ reply, onSignedOut }: { reply: Reply; onSignedOut: () => void }) {
  const [open, setOpen] = useState(false)
  const [mail, setMail] = useState<ReceivedMail>()
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const [file, setFile] = useState<{ index?: number; error?: string }>({}) // 받을 수 있는지 확인하는 첨부
  const toggle = useRef<HTMLButtonElement>(null)
  const type = typeOf(reply)
  const when = receivedOf(reply.receivedAt)

  useEffect(() => {
    if (!open || mail) return
    const stop = new AbortController()
    setFailed(false)
    api<ReceivedMail>('GET', `/received-messages/${encodeURIComponent(reply.mailMessageId)}`, { signal: stop.signal }).then(setMail, (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      setFailed(true)
    })
    return () => stop.abort()
  }, [open, tries])

  // U-061
  const take = async (index: number) => {
    if (file.index !== undefined) return
    setFile({ index })
    try {
      await download(`/received-messages/${encodeURIComponent(reply.mailMessageId)}/attachments/${index}`)
      setFile({})
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      setFile({ error: `${reply.attachments[index]!.name}: ${message}` })
    }
  }

  return (
    <li>
      <p><b>{type}</b><span className="note">{when}</span></p>
      {notesOf(reply).map((n) => <p key={n}>{n}</p>)}
      {reply.attachments.map((a, i) => <p className="note" key={i}>첨부: {a.name}{a.allowed ? <> <button type="button" className="link" aria-label={`${a.name} 내려받기`} aria-disabled={file.index !== undefined} onClick={() => void take(i)}>내려받기</button></> : ` · ${a.blockedReason ?? '아직 열 수 없어요.'}`}</p>)}
      <div role="status">
        {file.index !== undefined && <p className="note">파일을 확인하고 있어요.</p>}
        {file.error && <p className="err">{file.error}</p>}
      </div>
      <p><button type="button" className="link" ref={toggle} aria-label={`${when} ${type} ${open ? '본문 접기' : '본문 보기'}`} onClick={() => setOpen(!open)}>{open ? '본문 접기' : '본문 보기'}</button></p>
      <div role="status">
        {open && !mail && !failed && <p className="note">본문을 불러오고 있어요.</p>}
        {open && failed && <p className="err">본문을 불러오지 못했어요.</p>}
      </div>
      {open && failed && <button type="button" className="btn btn-sec" onClick={() => { toggle.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 확인</button>}
      {open && mail && (
        <div className="reply">
          <dl>
            <div><dt>보낸 사람</dt><dd>{mail.sender || '확인 안 됨'}</dd></div>
            <div><dt>제목</dt><dd>{mail.subject || '제목 없음'}</dd></div>
          </dl>
          {mail.bodyText?.trim() ? <p className="mail-text">{mail.bodyText.trim()}</p> : <p className="note">본문에 쓴 글이 없어요.</p>}
        </div>
      )}
    </li>
  )
}
