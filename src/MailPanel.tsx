import { useEffect, useId, useRef, useState } from 'react'
import { api, type ApiError } from './api'
import { noticeOf, type Mail } from './mail'

type Props = { name: string; draftId: string; onRemove?: () => void; onClose: () => void; onSignedOut: () => void }

// U-052. 조회할 때마다 받는 사람을 ERP와 다시 비교함
export function MailPanel({ name, draftId, onRemove, onClose, onSignedOut }: Props) {
  const [mail, setMail] = useState<Mail>()
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading')
  const [tries, setTries] = useState(0)
  const box = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => { box.current!.showModal() }, [])
  useEffect(() => {
    const stop = new AbortController()
    setState('loading')
    api<Mail>('GET', `/mail-drafts/${encodeURIComponent(draftId)}`, { signal: stop.signal }).then(
      (data) => {
        setMail(data)
        setState('done')
      },
      (e: ApiError) => {
        if (stop.signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        setState('failed')
      },
    )
    return () => stop.abort()
  }, [draftId, tries])

  const notice = mail && noticeOf(mail)
  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>{name} 견적요청 메일</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        <div role="status">
          {state === 'loading' && <p className="note">메일을 불러오고 있어요.</p>}
          {state === 'failed' && <p className="err">{mail ? '최신 메일을 불러오지 못했어요.' : '메일을 불러오지 못했어요.'}</p>}
          {mail?.holdReason && <p>보류 중이에요. 사유: {mail.holdReason}</p>}
          {notice?.reapproval && <p>{notice.reapproval}</p>}
          {notice?.fallback && <p>{notice.fallback}</p>}
        </div>
        {(state === 'failed' || notice?.uncertain) && <button type="button" className="btn btn-sec" disabled={state === 'loading'} onClick={() => { body.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 확인</button>}
        {mail && notice && (
          <>
            <dl>
              <div><dt>상태</dt><dd>{notice.status} · v{mail.versionNo}</dd></div>
              <div><dt>받는 사람</dt><dd>{mail.to.join(', ') || '없음'}{notice.recipient && <span>{notice.recipient}</span>}</dd></div>
              <div><dt>제목</dt><dd>{mail.subject}</dd></div>
              {mail.attachments.length > 0 && <div><dt>첨부</dt><dd>{mail.attachments.length}개</dd></div>}
            </dl>
            <section>
              <h3>본문</h3>
              <p className="mail-text">{mail.body}</p>
            </section>
            {notice.unsent && <p className="note">승인하기 전에는 메일이 나가지 않아요.</p>}
            {notice.unsent && onRemove && (
              <section>
                <h3>견적요청 대상</h3>
                <p>이 업체를 대상에서 빼면 초안도 닫혀요. 다시 고르면 초안을 새로 만들어야 해요.</p>
                <button type="button" className="btn btn-sec" onClick={() => { box.current!.close(); onRemove() }}>대상에서 빼기</button>
              </section>
            )}
          </>
        )}
      </div>
    </dialog>
  )
}
