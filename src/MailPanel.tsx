import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { api, type ApiError } from './api'
import { editOf, isSaved, noticeOf, type Edit, type Mail } from './mail'
import { keepUnsent, unsentOf } from './unsent'
import { useResult } from './useResult'

type Props = { empNo: string; name: string; draftId: string; readOnly: boolean; onRemove?: () => void; onClose: () => void; onSignedOut: () => void }

// U-052, U-053. 조회할 때마다 받는 사람을 ERP와 다시 비교함
export function MailPanel({ empNo, name, draftId, readOnly, onRemove, onClose, onSignedOut }: Props) {
  const [mail, setMail] = useState<Mail>()
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading')
  const [tries, setTries] = useState(0)
  const path = `/mail-drafts/${encodeURIComponent(draftId)}`
  const [edit, setEdit] = useState<Edit | undefined>(() => JSON.parse(unsentOf(empNo, path) || 'null') ?? undefined) // 닫기 전에 고치던 값
  const [saving, setSaving] = useState(false)
  const [said, setSaid] = useState<{ text: string; error?: boolean }>()
  const box = useRef<HTMLDialogElement>(null)
  const { box: body, live } = useResult(said)
  const id = useId()

  const change = (next?: Edit) => {
    setEdit(next)
    keepUnsent(empNo, path, next ? JSON.stringify(next) : '')
  }

  useEffect(() => { box.current!.showModal() }, [])
  useEffect(() => {
    const stop = new AbortController()
    setState('loading')
    api<Mail>('GET', path, { signal: stop.signal }).then(
      (data) => {
        setMail(data)
        setState('done')
        if (edit && isSaved(data, edit)) {
          change()
          setSaid({ text: '저장했어요.' })
        }
      },
      (e: ApiError) => {
        if (stop.signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        setState('failed')
      },
    )
    return () => stop.abort()
  }, [draftId, tries])

  const save = async (ifMatch: string, sent: Edit) => {
    const { to, subject, body } = sent
    setSaving(true)
    setSaid(undefined)
    try {
      await api('PATCH', path, { body: { ...(to && { to: [to] }), subject, body }, ifMatch })
      setEdit(undefined)
      if (unsentOf(empNo, path) === JSON.stringify(sent)) keepUnsent(empNo, path, '') // 닫았다 다시 열어 새로 쓴 글은 남김
      setSaid({ text: '저장했어요.' })
      setTries((n) => n + 1)
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      setSaid({ text: code === 'RECIPIENT_NOT_ALLOWED' ? '이 주소로는 보낼 수 없어요. 주소를 확인해 주세요. 사내 주소는 넣을 수 없어요.' : code === 'VERSION_MISMATCH' ? '다른 곳에서 먼저 바뀐 메일이라 저장하지 않았어요.' : message, error: true })
      if (code !== 'RECIPIENT_NOT_ALLOWED' && code !== 'VALIDATION_FAILED') setTries((n) => n + 1) // 저장됐거나 메일의 상태가 바뀌었을 수 있음
    } finally {
      setSaving(false)
    }
  }

  const notice = mail && noticeOf(mail)
  const editable = notice?.editable && !readOnly
  const editing = editable ? edit : undefined
  const moved = editing && editing.base !== mail!.payloadHash
  const locked = saving || state === 'loading'
  const field = (name: 'to' | 'subject' | 'body') => ({ id: id + name, value: editing![name], readOnly: locked, onChange: (e: { target: { value: string } }) => change({ ...editing!, [name]: e.target.value }) })
  // 한글을 조합하는 중의 Enter로 저장되지 않게 함
  const noEnter = (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault() }
  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>{name} 견적요청 메일</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        <div ref={live} role="status">
          {said && <p className={said.error ? 'err' : 'note'}>{said.text}</p>}
          {saving && <p className="note">저장하고 있어요.</p>}
          {moved && state === 'done' && <p>고치는 동안 저장된 메일이 바뀌었어요. 아래의 지금 저장된 메일을 확인해 주세요. 저장하면 지금 쓴 내용으로 바뀌어요.</p>}
          {state === 'loading' && <p className="note">메일을 불러오고 있어요.</p>}
          {state === 'failed' && <p className="err">{mail ? '최신 메일을 불러오지 못했어요.' : '메일을 불러오지 못했어요.'}</p>}
          {mail?.holdReason && <p>보류 중이에요. 사유: {mail.holdReason}</p>}
          {notice?.reapproval && <p>{notice.reapproval}</p>}
          {notice?.fallback && <p>{notice.fallback}</p>}
        </div>
        {(state === 'failed' || notice?.uncertain) && <button type="button" className="btn btn-sec" disabled={state === 'loading'} onClick={() => { body.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 확인</button>}
        {editing && (
          <form aria-label="메일 고치기" onSubmit={(e) => { e.preventDefault(); if (!locked) void save(mail!.payloadHash, editing) }}>
            <div>
              <label htmlFor={id + 'to'}>받는 사람</label>
              <input {...field('to')} type="email" required={!!mail!.to.length} autoComplete="off" onKeyDown={noEnter} />
            </div>
            <div>
              <label htmlFor={id + 'subject'}>제목</label>
              <input {...field('subject')} required autoComplete="off" onKeyDown={noEnter} />
            </div>
            <div>
              <label htmlFor={id + 'body'}>본문</label>
              <textarea {...field('body')} required rows={14} />
            </div>
            <button type="submit" className="btn btn-pri" disabled={locked || !editing.subject.trim() || !editing.body.trim()}>저장</button>
            <button type="button" className="btn btn-sec" disabled={saving} onClick={() => { change(); setSaid(undefined); body.current!.focus() }}>고치지 않기</button>
          </form>
        )}
        {mail && notice && (!editing || moved) && (
          <>
            {moved && <h3>지금 저장된 메일</h3>}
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
            {editable && !editing && <button type="button" className="btn btn-sec" disabled={locked} onClick={() => { setEdit(editOf(mail)); setSaid(undefined); body.current!.focus(); body.current!.scrollTop = 0 }}>고치기</button>}
            {notice.unsent && <p className="note">승인하기 전에는 메일이 나가지 않아요.</p>}
            {notice.unsent && !editing && onRemove && (
              <section>
                <h3>견적요청 대상</h3>
                <p>이 업체를 대상에서 빼면 초안도 닫혀요. 닫힌 초안은 되살릴 수 없어요.</p>
                <button type="button" className="btn btn-sec" onClick={() => { box.current!.close(); onRemove() }}>대상에서 빼기</button>
              </section>
            )}
          </>
        )}
      </div>
    </dialog>
  )
}
