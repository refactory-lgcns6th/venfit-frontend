import { useEffect, useRef, useState } from 'react'
import { api, ApiError, goneOf, type Gone } from './api'
import type { Source } from './audit'
import type { Mail } from './mail'
import { Attachments } from './ReplyPanel'
import type { ReceivedMail } from './reply'
import { useDownload } from './useDownload'

// 업무 기록이 가리키는 원본. 열 때마다 권한을 다시 확인하도록 누를 때 읽음
export function AuditSource({ source, label, onSignedOut }: { source: Source; label: string; onSignedOut: () => void }) {
  return 'quoteId' in source ? <QuoteFile quoteId={source.quoteId} label={label} onSignedOut={onSignedOut} /> : <MailText source={source} label={label} onSignedOut={onSignedOut} />
}

// U-071
function QuoteFile({ quoteId, label, onSignedOut }: { quoteId: string; label: string; onSignedOut: () => void }) {
  const file = useDownload(onSignedOut)
  const text = '견적서 원본 내려받기'
  return (
    <>
      <p><button type="button" className="link" aria-label={`${label} ${text}`} aria-disabled={file.busy} onClick={() => void file.take(`/quotes/${encodeURIComponent(quoteId)}/source?format=pdf`, '견적서')}>{text}</button></p>
      {file.status}
    </>
  )
}

type MailSource = Exclude<Source, { quoteId: string }>

// 보낸 메일은 기록할 때의 버전을 읽음. 승인 기록에는 버전 번호가 없어 최신부터 거슬러 찾음(U-052)
async function readDraft({ draftId, versionNo, draftVersionId }: Exclude<MailSource, { mailMessageId: string }>, signal: AbortSignal) {
  const read = (no?: number) => api<Mail>('GET', `/mail-drafts/${encodeURIComponent(draftId)}${no ? `?versionNo=${no}` : ''}`, { signal })
  let mail = await read(versionNo)
  while (draftVersionId && mail.draftVersionId !== draftVersionId && mail.versionNo > 1) mail = await read(mail.versionNo - 1)
  if (draftVersionId && mail.draftVersionId !== draftVersionId) throw new ApiError('NOT_FOUND', '') // 승인하지 않은 버전을 승인한 메일로 보이지 않게 함
  return mail
}

function MailText({ source, label, onSignedOut }: { source: MailSource; label: string; onSignedOut: () => void }) {
  const [open, setOpen] = useState(false)
  const [mail, setMail] = useState<Mail | ReceivedMail>()
  const [failed, setFailed] = useState<{ gone?: Gone }>()
  const [tries, setTries] = useState(0)
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const stop = new AbortController()
    setMail(undefined)
    setFailed(undefined)
    const read: Promise<Mail | ReceivedMail> = 'mailMessageId' in source ? api<ReceivedMail>('GET', `/received-messages/${encodeURIComponent(source.mailMessageId)}`, { signal: stop.signal }) : readDraft(source, stop.signal)
    read.then(setMail, (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      setFailed({ gone: goneOf(e, '이 메일을') })
    })
    return () => stop.abort()
  }, [open, tries])

  const text = open ? '메일 접기' : '메일 보기'
  return (
    <>
      <p><button type="button" className="link" ref={toggle} aria-label={`${label} ${text}`} aria-expanded={open} onClick={() => setOpen(!open)}>{text}</button></p>
      <div role="status">
        {open && !mail && !failed && <p className="note">메일을 불러오고 있어요.</p>}
        {open && failed && <p className="err">{failed.gone?.text ?? '메일을 불러오지 못했어요.'}</p>}
      </div>
      {open && failed && (!failed.gone || failed.gone.again) && <button type="button" className="btn btn-sec" onClick={() => { toggle.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 확인</button>}
      {open && mail && (
        <div className="reply">
          <dl>
            {'to' in mail ? <div><dt>받는 사람</dt><dd>{mail.to.join(', ') || '없음'}</dd></div> : <div><dt>보낸 사람</dt><dd>{mail.sender || '확인 안 됨'}</dd></div>}
            <div><dt>제목</dt><dd>{mail.subject || '제목 없음'}</dd></div>
            {'to' in mail && mail.attachments.length > 0 && <div><dt>첨부</dt><dd>{mail.attachments.length}개</dd></div>}
          </dl>
          <p className="mail-text">{('to' in mail ? mail.body : mail.bodyText)?.trim() || '본문에 쓴 글이 없어요.'}</p>
          {'mailMessageId' in source && !('to' in mail) && <Attachments mailMessageId={source.mailMessageId} attachments={mail.attachments} onSignedOut={onSignedOut} />}
        </div>
      )}
    </>
  )
}
