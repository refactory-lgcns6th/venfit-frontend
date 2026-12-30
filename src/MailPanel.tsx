import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { api, goneOf, type ApiError, type Gone } from './api'
import { keyFor } from './hold'
import { checkedOf, editOf, isEnded, isSaved, legalOf, legalRefusedOf, noticeOf, notSent, refusedOf, renewable, resolutionOf, resolvedOf, resolvePath, sentOf, unsentOfKind, unsure, type Edit, type Found, type Mail, type Send } from './mail'
import { LegalSection } from './LegalSection'
import { ResolveForm } from './ResolveForm'
import { keepUnsent, unsentOf } from './unsent'
import { useResult } from './useResult'

type Props = { empNo: string; name: string; what?: string; draftId: string; readOnly: boolean; closed?: string; /* 끝난 업무면 그 이유 */ onRemove?: () => void; onSent: () => void; /* 발송 상태가 바뀌었을 수 있음 */ onClose: () => void; onSignedOut: () => void }

const keys = new Map<string, string>() // 승인의 요청 키. 응답을 못 받고 닫았다 다시 눌러도 한 번만 나가게 화면 밖에 둠
const renewed = new Set<string>() // 이미 새 요청 키를 쓰게 한 실패 이력. 뒤이은 승인의 응답을 못 받았을 때 또 바꾸지 않게 함
const ended = new Set<string>() // ERP에서 종결돼 다시 승인할 수 없는 초안. 메일 조회로는 알 수 없어 닫았다 다시 열어도 남게 함

// 조회(U-052)할 때마다 받는 사람을 ERP와 다시 비교함
export function MailPanel({ empNo, name, what = '견적요청', draftId, readOnly, closed, onRemove, onSent, onClose, onSignedOut }: Props) {
  const [mail, setMail] = useState<Mail>()
  const [send, setSend] = useState<Send | 'failed'>() // 지금 판의 마지막 발송
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading')
  const [gone, setGone] = useState<Gone>()
  const [tries, setTries] = useState(0)
  const path = `/mail-drafts/${encodeURIComponent(draftId)}`
  const [edit, setEdit] = useState<Edit | undefined>(() => JSON.parse(unsentOf(empNo, path) || 'null') ?? undefined) // 닫기 전에 고치던 값
  const [doing, setDoing] = useState<string>() // 저장하거나 보내는 중
  const [reviewing, setReviewing] = useState(false) // 법률 검토의 새 결과를 보기 전에는 승인하지 못함
  const [said, setSaid] = useState<{ text: string; error?: boolean; revoking?: boolean }>()
  const box = useRef<HTMLDialogElement>(null)
  const sure = useRef<HTMLDialogElement>(null) // 되돌릴 수 없는 일을 하기 전에 묻는 창
  const [ask, setAsk] = useState<{ title: string; text: string; yes: string; at: number; path?: string; go: (reason: string) => void }>() // path가 있으면 그 이름으로 남겨 둔 사유도 받음
  const [reason, setReason] = useState('')
  const { box: body, live } = useResult(said)
  const veiled = useRef(false) // 표도 가리게 했음. 다시 보이면 표도 다시 읽음
  const id = useId()

  const change = (next?: Edit) => {
    setEdit(next)
    keepUnsent(empNo, path, next ? JSON.stringify(next) : '')
  }

  const keyOf = ({ versionNo, payloadHash }: Mail) => `${draftId} ${versionNo} ${payloadHash}`

  useEffect(() => { box.current!.showModal() }, [])
  useEffect(() => {
    const stop = new AbortController()
    setState('loading')
    const failed = (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      return true
    }
    // U-117. 늦거나 읽지 못해도 메일은 볼 수 있게 함
    const readSend = (m: Mail) => {
      const query = new URLSearchParams({ targetType: 'DRAFT_VERSION', targetId: m.draftVersionId, limit: '1' })
      api<Send[]>('GET', `/executions?${query}`, { signal: AbortSignal.any([stop.signal, AbortSignal.timeout(10_000)]) }).then(
        ([last]) => {
          setSend(last ?? (noticeOf(m).waiting ? 'failed' : undefined))
          if (!last || !notSent(last.status) || renewed.has(last.executionId)) return
          renewed.add(last.executionId)
          keys.delete(keyOf(m)) // 다음 승인은 새 요청임
        },
        (e: ApiError) => { if (failed(e)) setSend('failed') },
      )
    }
    api<Mail>('GET', path, { signal: stop.signal }).then(
      (data) => {
        setMail(data)
        setGone(undefined)
        setSend(undefined)
        if (data.approvals.length && (noticeOf(data).waiting || noticeOf(data).unsent)) readSend(data)
        setState('done')
        if (veiled.current || (data.status === 'CLOSED' && !closed)) onSent() // 그사이 품목이 삭제됐을 수 있어 이유를 다시 읽게 함
        veiled.current = false
        if (edit && isSaved(data, edit)) {
          change()
          setSaid({ text: '저장했어요.' })
        }
      },
      (e: ApiError) => {
        if (!failed(e)) return
        const gone = goneOf(e, '이 메일을')
        setGone(gone)
        setState('failed')
        if (!gone) return
        setMail(undefined)
        setSend(undefined)
        veiled.current = true
        onSent() // 표도 볼 수 없게 됐을 수 있음
      },
    )
    return () => stop.abort()
  }, [draftId, tries])

  // 끝나면 메일을 다시 읽음. 실패해도 이미 처리됐거나 메일의 상태가 바뀌었을 수 있음
  const run = async (what: string, work: () => Promise<{ text: string; error?: boolean; revoking?: boolean }>, failed: (e: ApiError) => string) => {
    setDoing(what)
    setSaid(undefined)
    try {
      setSaid(await work())
    } catch (e) {
      if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
      setSaid({ text: (e as ApiError).code === 'NOT_FOUND' ? '대상을 볼 수 없어 처리하지 않았어요.' : failed(e as ApiError), error: true })
    } finally {
      setDoing(undefined)
    }
    setTries((n) => n + 1)
  }

  // U-053
  const save = (ifMatch: string, sent: Edit) => run('저장하고 있어요.', async () => {
    const { to, subject, body } = sent
    await api('PATCH', path, { body: { ...(to && { to: [to] }), subject, body }, ifMatch })
    setEdit(undefined)
    if (unsentOf(empNo, path) === JSON.stringify(sent)) keepUnsent(empNo, path, '') // 닫았다 다시 열어 새로 쓴 글은 남김
    return { text: '저장했어요.' }
  }, ({ code, message }) => code === 'RECIPIENT_NOT_ALLOWED' ? '이 주소로는 보낼 수 없어요. 주소를 확인해 주세요. 사내 주소는 넣을 수 없어요.' : code === 'VERSION_MISMATCH' ? '다른 곳에서 먼저 바뀐 메일이라 저장하지 않았어요.' : code === 'ALREADY_SENT' || code === 'LINE_CLOSED' ? '그사이 보냈거나 끝난 메일이라 저장하지 않았어요. 지금 표시된 상태를 확인해 주세요.' : message)

  // U-126
  const acknowledge = ({ draftVersionId, payloadHash }: Mail) => run('저장하고 있어요.', async () => {
    await api('POST', `/draft-versions/${encodeURIComponent(draftVersionId)}/fallback-review/acknowledge`, { body: { payloadHash } })
    return { text: '내용을 확인했다고 저장했어요.' }
  }, ({ code, message }) => code === 'VERSION_MISMATCH' ? '그사이 메일이 바뀌었어요. 지금 내용을 다시 확인해 주세요.' : message)

  // U-080
  const ackLegal = ({ versionNo, payloadHash }: Mail, note: string) => run('저장하고 있어요.', async () => {
    await api('POST', `${path}/legal-review/acknowledge`, { body: { versionNo, payloadHash, ...(note && { note }) } })
    keepUnsent(empNo, `${path}/legal-review`, '')
    return { text: '사유를 확인했다고 저장했어요. 메일은 아직 나가지 않았어요.' }
  }, (e) => unsure(e) ? '저장됐는지 확인하지 못했어요. 지금 표시된 상태를 확인해 주세요.' : legalRefusedOf(e).text)

  // U-054
  const approve = (m: Mail) => run('메일을 보내고 있어요.', async () => {
    const about = keyOf(m)
    let again = false // 나가지 않은 것이 확실할 때만 다음 승인을 새 요청으로 보냄
    try {
      const sent = sentOf((await api<{ status: string }>('POST', `${path}/approve`, { body: { versionNo: m.versionNo, approvedPayloadHash: m.payloadHash }, idempotencyKey: keyFor(keys, about) })).status, m.kind)
      again = !!sent.error
      return sent
    } catch (e) {
      again = renewable(e as ApiError)
      if (isEnded(e as ApiError)) ended.add(draftId)
      throw e
    } finally {
      if (again) keys.delete(about)
      onSent()
    }
  }, refusedOf)

  // U-058
  const check = ({ executionId }: Send) => run('발송 결과를 확인하고 있어요.', async () => {
    try {
      return checkedOf((await api<{ status: string }>('POST', `/mail-sends/${encodeURIComponent(executionId)}/reconcile`, { body: {}, idempotencyKey: crypto.randomUUID() })).status)
    } finally {
      onSent()
    }
  }, ({ message }) => message)

  // U-148
  const resolve = (m: Mail, of: Send, found: Found) => run('저장하고 있어요.', async () => {
    const target = resolvePath(of)
    const body = resolutionOf(found, of)
    let settled = true
    try {
      const { status, erpLookupStatus } = await api<{ status: string; erpLookupStatus: string }>('POST', target, { body, idempotencyKey: keyFor(keys, `${target} ${JSON.stringify(body)}`) })
      if (notSent(status)) keys.delete(keyOf(m)) // 다음 승인은 새 요청임
      return resolvedOf(status, found.sent, erpLookupStatus, !!closed)
    } catch (e) {
      settled = (e as ApiError).code === 'ALREADY_COMPLETED'
      throw e
    } finally {
      if (settled) keepUnsent(empNo, target, '')
      onSent()
    }
  }, (e) => unsure(e) ? '저장됐는지 확인하지 못했어요. 지금 표시된 상태를 확인해 주세요.' : e.code === 'ALREADY_COMPLETED' ? '이미 결과가 정해진 메일이에요. 지금 표시된 상태를 확인해 주세요.'
    : e.code === 'MAIL_UNAVAILABLE' ? 'ERP에서 발송 결과를 확인하지 못해 저장하지 않았어요. 잠시 뒤 다시 시도해 주세요.' : e.message)

  // U-055, U-056
  const decide = (kind: 'reject' | 'revoke', target: string, body: { reason: string }) => run('저장하고 있어요.', async () => {
    let settled = true
    try {
      await api('POST', `${target}/${kind}`, { body })
      return { text: kind === 'reject' ? '메일을 거절했어요.' : '승인을 철회했어요.' }
    } catch (e) {
      settled = (e as ApiError).code === 'ALREADY_SENT'
      if (settled && kind === 'revoke') return { text: '이미 나갔을 수 있어서 바로 철회하지 못했어요.', error: true, revoking: true }
      throw e
    } finally {
      if (settled) keepUnsent(empNo, `${path}/${kind}`, '')
      onSent()
    }
  }, (e) => unsure(e) ? `${kind === 'reject' ? '거절이' : '철회가'} 전해졌는지 확인하지 못했어요. 지금 표시된 상태를 확인해 주세요.`
    : e.code === 'ALREADY_SENT' ? '이미 발송을 시작했거나 끝난 메일이라 거절할 수 없어요.' : e.message)

  const confirm = (title: string, text: string, yes: string, go: (reason: string) => void, path?: string) => {
    setAsk({ title, text, yes, at: Date.now(), path, go })
    setReason(path ? unsentOf(empNo, path) : '')
    sure.current!.showModal()
  }

  const notice = mail && noticeOf(mail)
  const lost = send === 'failed'
  const last = lost ? undefined : send
  const over = ended.has(draftId)
  const writable = !readOnly && !closed && !over // 끝난 업무여도 이미 승인한 메일의 결과는 확인할 수 있음
  const editable = notice?.editable && writable
  const editing = editable ? edit : undefined
  const moved = editing && editing.base !== mail!.payloadHash
  const locked = !!doing || state === 'loading'
  const field = (name: 'to' | 'subject' | 'body') => ({ id: id + name, value: editing![name], readOnly: locked, onChange: (e: { target: { value: string } }) => change({ ...editing!, [name]: e.target.value }) })
  // 한글을 조합하는 중이거나 길게 누른 Enter로 저장되지 않게 함
  const noEnter = (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.repeat || e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault() }
  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>{name} {what} 메일</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        <div ref={live} role="status">
          {said && <p className={said.error ? 'err' : 'note'}>{said.text}</p>}
          {said?.revoking && notice?.waiting && state === 'done' && <p>철회 요청은 남겼어요. 아직 나가지 않은 메일이면 보내지 않아요. 발송 결과를 확인해 주세요.</p>}
          {doing && <p className="note">{doing}</p>}
          {moved && state === 'done' && <p>고치는 동안 저장된 메일이 바뀌었어요. 아래의 지금 저장된 메일을 확인해 주세요. 저장하면 지금 쓴 내용으로 바뀌어요.</p>}
          {state === 'loading' && <p className="note">메일을 불러오고 있어요.</p>}
          {state === 'failed' && <p className="err">{gone?.text ?? (mail ? '최신 메일을 불러오지 못했어요.' : '메일을 불러오지 못했어요.')}</p>}
          {notice?.waiting && !said && !doing && <p>메일이 나갔는지 아직 확인하지 못했어요. 확인될 때까지 다시 보내지 않아요.</p>}
          {lost && state === 'done' && <p className="err">발송 이력을 불러오지 못했어요.</p>}
          {notice?.unsent && last && notSent(last.status) && !said && !doing && <p className="err">지난번에 승인한 메일은 나가지 않았어요.{unsentOfKind(mail!.kind)}</p>}
          {notice?.empty && <p>아직 내용이 없는 초안이에요. 이 창을 닫고 초안을 다시 만들어 주세요.</p>}
          {notice?.hold && <p>보류 중이에요. 사유: {notice.hold}</p>}
          {closed && <p>{closed}</p>}
          {over && !closed && !said?.error && notice?.unsent && <p>ERP에서 종결된 구매요청이라 이 메일은 보낼 수 없어요.</p>}
          {!closed && !over && notice?.rejected && <p>거절한 초안이에요. 고쳐서 저장하면 다시 승인할 수 있어요.</p>}
          {!closed && !over && notice?.reapproval && <p>{notice.reapproval}</p>}
          {!closed && notice?.fallback && <p>{notice.fallback}</p>}
        </div>
        {(!gone || gone.again) && (state === 'failed' || notice?.uncertain || lost) && <button type="button" className="btn btn-sec" disabled={state === 'loading'} onClick={() => { body.current!.focus({ preventScroll: true }); setSaid(undefined); setTries((n) => n + 1) }}>다시 확인</button>}
        {editing && (
          <form aria-label="메일 고치기" onSubmit={(e) => { e.preventDefault(); if (!locked) void save(mail!.payloadHash!, editing) }}>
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
            <button type="button" className="btn btn-sec" disabled={!!doing} onClick={() => { change(); setSaid(undefined); body.current!.focus() }}>고치지 않기</button>
          </form>
        )}
        {mail && notice && !notice.empty && (!editing || moved) && (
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
            {legalOf(mail).shown && <LegalSection key={mail.draftVersionId} empNo={empNo} path={path} mail={mail} writable={writable && !editing} locked={locked || state === 'failed'} onReviewing={setReviewing} onChanged={() => setTries((n) => n + 1)} onSaid={setSaid} onAck={(note) => void ackLegal(mail, note)} onSignedOut={onSignedOut} />}
            {writable && !editing && notice.needsAck && <button type="button" className="btn btn-pri" disabled={locked || state === 'failed'} onClick={() => void acknowledge(mail)}>내용을 확인했어요</button>}
            {writable && !editing && !reviewing && notice.sendable && <button type="button" className="btn btn-pri" disabled={locked || state === 'failed'} onClick={() => confirm('이 메일을 보낼까요?', `${mail.to.join(', ')} 주소로 바로 나가고 되돌릴 수 없어요.`, '보내기', () => void approve(mail))}>승인하고 보내기</button>}
            {!readOnly && notice.waiting && last && <button type="button" className="btn btn-pri" disabled={locked || state === 'failed'} onClick={() => void check(last)}>발송 결과 확인</button>}
            {!readOnly && notice.waiting && last && <button type="button" className="btn btn-sec" disabled={locked || state === 'failed'} onClick={() => confirm('승인을 철회할까요?', '아직 나가지 않은 메일이면 보내지 않아요. 이미 나간 메일은 되돌릴 수 없어요.', '철회하기', (reason) => void decide('revoke', `/mail-approvals/${encodeURIComponent(last.approvalId)}`, { reason }), `${path}/revoke`)}>승인 철회</button>}
            {editable && !editing && <button type="button" className="btn btn-sec" disabled={locked} onClick={() => { setEdit(editOf(mail)); setSaid(undefined); body.current!.focus(); body.current!.scrollTop = 0 }}>고치기</button>}
            {writable && !editing && notice.rejectable && <button type="button" className="btn btn-sec" disabled={locked || state === 'failed'} onClick={() => confirm('이 메일을 거절할까요?', '업체에 보내지 않아요. 고쳐서 저장하면 다시 승인할 수 있어요.', '거절하기', (reason) => void decide('reject', path, { reason }), `${path}/reject`)}>거절하기</button>}
            {!readOnly && notice.waiting && last && <p className="note">{closed ? '끝난 업무라 ERP에서 아직 보내지 않은 메일이면 보내지 않아요.' : 'ERP에서 아직 보내지 않은 메일이면 이어서 보내요. 철회를 요청했으면 보내지 않아요.'}</p>}
            {!readOnly && notice.waiting && last?.status === 'UNKNOWN' && <ResolveForm key={last.executionId} empNo={empNo} send={last} locked={locked || state === 'failed'} onSave={(found) => void resolve(mail, last, found)} />}
            {notice.unsent && !closed && !over && <p className="note">승인하기 전에는 메일이 나가지 않아요.</p>}
            {notice.unsent && !editing && onRemove && (
              <section>
                <h3>견적요청 대상</h3>
                <p>이 업체를 대상에서 빼면 초안도 닫혀요.</p>
                <button type="button" className="btn btn-sec" disabled={locked} onClick={() => confirm('이 업체를 대상에서 뺄까요?', '초안도 닫히고, 닫힌 초안은 되살릴 수 없어요.', '빼기', () => { box.current!.close(); onRemove() })}>대상에서 빼기</button>
              </section>
            )}
          </>
        )}
      </div>
      <dialog ref={sure} aria-labelledby={id + 'ask'} onClose={(e) => { e.stopPropagation(); setAsk(undefined) } /* React에서는 바깥 창의 onClose까지 올라감 */}>
        <h2 id={id + 'ask'}>{ask?.title}</h2>
        <p>{ask?.text}</p>
        <form onSubmit={(e) => {
          e.preventDefault()
          if (Date.now() - ask!.at < 500) return // 창을 여는 단추를 두 번 눌러 바로 넘어가지 않게 함
          sure.current!.close()
          ask!.go(reason.trim())
        }}>
          {ask?.path && (
            <div>
              <label htmlFor={id + 'why'}>사유</label>
              <input id={id + 'why'} value={reason} required autoFocus autoComplete="off" onChange={(e) => { setReason(e.target.value); keepUnsent(empNo, ask.path, e.target.value) }} onKeyDown={noEnter} />
            </div>
          )}
          <button type="button" className="btn btn-sec" onClick={() => sure.current!.close()}>돌아가기</button>
          <button type="submit" className="btn btn-pri" disabled={!!ask?.path && !reason.trim()}>{ask?.yes}</button>
        </form>
      </dialog>
    </dialog>
  )
}
