import { useEffect, useId, useRef, useState } from 'react'
import { api, goneOf, type ApiError, type Gone } from './api'
import { LinkForm } from './LinkForm'
import { QuoteView, type Shared } from './QuoteView'
import type { Reinquiry } from './ReinquiryForm'
import { linkedAt, newestFirst, notesOf, quotedAt, receivedOf, typeOf, type ReceivedMail, type Reply, type Unlinked } from './reply'
import { useDownload } from './useDownload'

type Props = { empNo: string; rfqId: string; rfqVendorId: string; name: string; quoteId?: string; /* 처음에 펼칠 견적 */ reinquiry: Reinquiry; needsReply: boolean; unsure: boolean; readOnly: boolean; closed: boolean; onAnswered: () => void; onLinked: () => void; onClose: () => void; onSignedOut: () => void }

// U-059
export function ReplyPanel({ empNo, rfqId, rfqVendorId, name, quoteId, reinquiry, needsReply, unsure, readOnly, closed, onAnswered, onLinked, onClose, onSignedOut }: Props) {
  const [replies, setReplies] = useState<Reply[]>()
  const [failed, setFailed] = useState<{ gone?: Gone }>()
  const [tries, setTries] = useState(0)
  const [answer, setAnswer] = useState<{ saving?: true; done?: true; error?: string }>({})
  const [linked, setLinked] = useState<string>() // 방금 연결했거나 볼 수 없게 된 회신의 안내
  const [fixes, setFixes] = useState(0) // 한 견적을 고치면 다른 견적의 상태도 바뀔 수 있음
  const [unsettled, setUnsettled] = useState(false)
  const [aimed, setAimed] = useState(quoteId)
  const box = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const veiled = useRef(false) // 표도 가리게 했음. 다시 보이면 표도 다시 읽음
  const id = useId()

  useEffect(() => { box.current!.showModal() }, [])
  useEffect(() => {
    const stop = new AbortController()
    setFailed(undefined)
    api<Reply[]>('GET', `/rfqs/${encodeURIComponent(rfqId)}/replies?${new URLSearchParams({ rfqVendorId })}`, { signal: stop.signal }).then((list) => {
      setReplies(newestFirst(list))
      if (veiled.current) onLinked()
      veiled.current = false
    }, (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      setFailed({ gone: goneOf(e, '이 회신을') })
      if (!goneOf(e, '')) return
      veiled.current = true
      onLinked() // 표도 볼 수 없게 됐을 수 있음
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
      if (code === 'NOT_FOUND') return refresh(goneOf({ code }, '이 회신을')!.text)
      setAnswer({ error: message })
    }
  }

  // 연결한 회신은 표시가 바뀌거나 이 업체의 목록에서 빠짐. 글을 주면 그대로 보여 줌
  const refresh = (to?: string[] | string) => {
    body.current?.focus({ preventScroll: true })
    setLinked(typeof to === 'string' ? to : !to ? '이미 연결됐거나 후보에서 빠진 회신이에요.' : to.includes(rfqVendorId) ? '회신을 연결했어요.' : '회신을 연결했어요. 고른 견적요청에서 볼 수 있어요.')
    setAnswer({}) // 질문으로 연결하면 답변이 다시 필요해짐
    setUnsettled(false)
    setAimed(undefined)
    setReplies(undefined)
    setTries((n) => n + 1)
    onLinked()
  }

  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>{name} 회신</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        <div role="status">
          {linked && !failed?.gone && <p>{linked}</p>}
          {needsReply && !answer.done && <p>답변이 필요한 질문이 있어요. 답변은 메일에서 직접 보내 주세요.</p>}
          {answer.saving && <p className="note">저장하고 있어요.</p>}
          {answer.done && <p>답변한 것으로 표시했어요.</p>}
          {needsReply && answer.error && <p className="err">{answer.error}</p>}
          {!replies && !failed && <p className="note">회신을 불러오고 있어요.</p>}
          {failed && <p className="err">{failed.gone?.text ?? '회신을 불러오지 못했어요.'}</p>}
          {!!replies && unsure && <p>아직 확인하지 못한 회신이 있을 수 있어요. 확인할 때까지 미회신으로 처리하지 않고 독촉 메일도 보내지 않아요.</p>}
          {replies?.length === 0 && !unsure && <p className="note">아직 받은 회신이 없어요.</p>}
        </div>
        {needsReply && !readOnly && !!replies && !answer.done && <button type="button" className="btn btn-sec" disabled={answer.saving} onClick={() => void complete()}>답변했어요</button>}
        {failed && (!failed.gone || failed.gone.again) && <button type="button" className="btn btn-sec" onClick={() => { body.current!.focus({ preventScroll: true }); setLinked(undefined); setTries((n) => n + 1) }}>다시 확인</button>}
        {!!replies?.length && <ul>{replies.map((r) => <ReplyItem key={r.mailMessageId} empNo={empNo} reply={r} here={rfqVendorId} readOnly={readOnly} closed={closed} shared={{
          aimed, reinquiry, quotedAt: quotedAt(replies), fixes, unsettled, onUnsettled: () => setUnsettled(true),
          onFixed: (settled) => {
            if (settled) setUnsettled(false)
            setFixes((n) => n + 1)
            onLinked()
          },
        }} onLinked={refresh} onSignedOut={onSignedOut} />)}</ul>}
      </div>
    </dialog>
  )
}

// U-061
export function Attachments({ mailMessageId, attachments, onSignedOut }: { mailMessageId: string; attachments: Reply['attachments']; onSignedOut: () => void }) {
  const file = useDownload(onSignedOut)
  return (
    <>
      {attachments.map((a, i) => <p className="note" key={i}>첨부: {a.name}{a.allowed ? <> <button type="button" className="link" aria-label={`${a.name} 내려받기`} aria-disabled={file.busy} onClick={() => void file.take(`/received-messages/${encodeURIComponent(mailMessageId)}/attachments/${i}`, a.name)}>내려받기</button></> : ` · ${a.blockedReason ?? '아직 열 수 없어요.'}`}</p>)}
      {file.status}
    </>
  )
}

// 본문은 펼칠 때 불러옴(U-060). 어느 업체의 회신인지 모르는 목록(U-135)에서는 here가 비고 첨부도 본문과 함께 옴
export function ReplyItem({ empNo, reply, here, readOnly, closed, shared, onLinked, onSignedOut }: { empNo: string; reply: Reply | Unlinked; here: string; readOnly: boolean; closed?: boolean; shared?: Shared; onLinked: (to?: string[] | string) => void; onSignedOut: () => void }) {
  const [open, setOpen] = useState(false)
  const [mail, setMail] = useState<ReceivedMail>()
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const toggle = useRef<HTMLButtonElement>(null)
  const unlinked = 'candidateBindings' in reply
  const type = unlinked ? reply.subject || '제목 없음' : typeOf(reply)
  const attachments = (unlinked ? mail?.attachments : reply.attachments) ?? []
  const when = receivedOf(reply.receivedAt)
  const linkable = reply.processStatus === 'LINK_WAIT' && !readOnly
  const label = open ? '본문 접기' : linkable ? '본문 보고 연결하기' : '본문 보기'

  useEffect(() => {
    if (!open || mail) return
    const stop = new AbortController()
    setFailed(false)
    // 목록을 읽은 뒤 연결됐거나 후보에서 빠졌으면 후보가 없음. 목록을 다시 읽음
    api<ReceivedMail>('GET', `/received-messages/${encodeURIComponent(reply.mailMessageId)}`, { signal: stop.signal }).then((m) => linkable && !m.candidateBindings.length && (!unlinked || m.rfqVendorId) ? onLinked(linkedAt(m.rfqVendorId, unlinked ? reply.candidateBindings : [])) : setMail(m), (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      const gone = goneOf(e, '그 회신을')
      if (gone) return onLinked(linkable && e.code === 'NOT_FOUND' ? undefined : gone.text) // 연결 전의 회신은 다른 담당자가 연결해도 볼 수 없게 됨
      setFailed(true)
    })
    return () => stop.abort()
  }, [open, tries])

  const files = <Attachments mailMessageId={reply.mailMessageId} attachments={attachments} onSignedOut={onSignedOut} />
  return (
    <li>
      <p><b>{type}</b>{!unlinked && <span className="note">{when}</span>}</p>
      {unlinked ? <p className="note">{reply.sender || '보낸 사람 확인 안 됨'} · {when}</p> : notesOf(reply).map((n) => <p key={n}>{n}</p>)}
      {!unlinked && files}
      {!unlinked && shared && !!reply.quoteIds.length && <QuoteView {...shared} reinquiry={reply.receivedAt === shared.quotedAt ? shared.reinquiry : undefined} empNo={empNo} quoteIds={reply.quoteIds} late={reply.isLate && !reply.afterHandoff} label={`${when} ${type}`} readOnly={readOnly || !!closed} closed={!!closed} onChanged={onLinked} onSignedOut={onSignedOut} />}
      <p><button type="button" className="link" ref={toggle} aria-label={`${when} ${type} ${label}`} onClick={() => setOpen(!open)}>{label}</button></p>
      <div role="status">
        {open && !mail && !failed && <p className="note">본문을 불러오고 있어요.</p>}
        {open && failed && <p className="err">본문을 불러오지 못했어요.</p>}
      </div>
      {open && failed && <button type="button" className="btn btn-sec" onClick={() => { toggle.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 확인</button>}
      {open && mail && (
        <div className="reply">
          {!unlinked && (
            <dl>
              <div><dt>보낸 사람</dt><dd>{mail.sender || '확인 안 됨'}</dd></div>
              <div><dt>제목</dt><dd>{mail.subject || '제목 없음'}</dd></div>
            </dl>
          )}
          {mail.bodyText?.trim() ? <p className="mail-text">{mail.bodyText.trim()}</p> : <p className="note">본문에 쓴 글이 없어요.</p>}
        </div>
      )}
      {open && mail && unlinked && files}
      {open && mail && linkable && <LinkForm empNo={empNo} mailMessageId={reply.mailMessageId} candidates={mail.candidateBindings} here={here} onLinked={onLinked} onSignedOut={onSignedOut} />}
    </li>
  )
}
