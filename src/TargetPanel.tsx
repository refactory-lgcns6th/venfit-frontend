import { useEffect, useId, useRef, useState } from 'react'
import { api, goneOf, type ApiError, type Gone } from './api'
import { whenOf } from './conversations'
import { basisOf, changesOf, editOf, goalOf, needsAck, olderOf, refusedOf, rowsOf, standingOf, type Edit, type Sync, type Target, type Targets, type Vendor } from './nego'
import { NegotiationMail } from './NegotiationMail'
import { dateOf } from './rfq'
import { keepUnsent, unsentOf } from './unsent'
import { useResult } from './useResult'

type Props = { empNo: string; vendor: Vendor; sync: Sync; held: boolean; readOnly: boolean; changes: number; /* 협상 상태가 바뀌었을 수 있을 때마다 늘어남 */ onMail: (draftId: string) => void; onChanged: () => void; /* 협상 상태가 바뀌었을 수 있음 */ onClose: () => void; onSignedOut: () => void }

// 한 업체의 협상 목표(U-136). 승인은 메일 발송 승인이 아님
export function TargetPanel({ empNo, vendor, sync, held, readOnly, changes, onMail, onChanged, onClose, onSignedOut }: Props) {
  const { rfqVendorId, name } = vendor
  const path = `/rfq-vendors/${encodeURIComponent(rfqVendorId)}/negotiation-targets`
  const closing = `/rfq-vendors/${encodeURIComponent(rfqVendorId)}/negotiation-closure`
  const [versions, setVersions] = useState<Target[]>()
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading')
  const [gone, setGone] = useState<Gone>()
  const [tries, setTries] = useState(0)
  const [edit, setEdit] = useState<Edit | undefined>(() => JSON.parse(unsentOf(empNo, path) || 'null') ?? undefined) // 닫기 전에 고치던 값
  const [doing, setDoing] = useState(false)
  const [said, setSaid] = useState<{ text: string; error?: boolean }>()
  const [reason, setReason] = useState(() => unsentOf(empNo, closing))
  const box = useRef<HTMLDialogElement>(null)
  const sure = useRef<HTMLDialogElement>(null)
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
    api<Targets>('GET', path, { signal: stop.signal }).then((data) => {
      setVersions(data.versions)
      setGone(undefined)
      setState('done')
    }, (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      const gone = goneOf(e, '이 협상 목표를')
      setGone(gone)
      if (gone) setVersions(undefined)
      setState('failed')
    })
    return () => stop.abort()
  }, [path, tries, changes])

  // 끝나면 목표를 다시 읽음. 실패해도 이미 처리됐거나 목표가 바뀌었을 수 있음
  const run = async (work: () => Promise<string>) => {
    setDoing(true)
    setSaid(undefined)
    body.current!.focus({ preventScroll: true }) // 저장하는 동안 누른 버튼을 쓸 수 없음
    try {
      setSaid({ text: await work() })
    } catch (e) {
      if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
      setSaid({ text: refusedOf(e as ApiError), error: true })
    } finally {
      setDoing(false)
    }
    onChanged()
  }

  // U-076
  const save = (now: Target, e: Edit) => run(async () => {
    await api('POST', path, { body: { baseDraftVersionId: now.draftVersionId, ...changesOf(now, e) } })
    change()
    return '고친 목표를 저장했어요.'
  })
  // U-126
  const acknowledge = ({ draftVersionId, payloadHash }: Target) => run(async () => {
    await api('POST', `/draft-versions/${encodeURIComponent(draftVersionId)}/fallback-review/acknowledge`, { body: { payloadHash } })
    return '내용을 확인했다고 저장했어요.'
  })
  // U-077. 이미 승인한 판이면 같은 승인을 돌려줌
  const approve = ({ draftVersionId }: Target) => run(async () => {
    await api('POST', `/negotiation-targets/${encodeURIComponent(draftVersionId)}/approve`, { body: {}, idempotencyKey: crypto.randomUUID() })
    return '목표를 승인했어요.'
  })
  // U-081. 이미 끝난 협상이면 앞서 끝낸 결과를 돌려줌
  const close = () => run(async () => {
    await api('POST', closing, { body: { endReason: reason.trim() }, idempotencyKey: crypto.randomUUID() })
    keepUnsent(empNo, closing, '')
    setReason('')
    change()
    return '협상을 끝냈어요.'
  })

  const now = versions?.[0]
  const old = olderOf(versions)
  const negotiating = vendor.negotiating && now?.status !== 'CLOSED' // 다른 곳에서 끝낸 협상은 목표가 닫혀 있음
  const writable = !readOnly && negotiating && !!now
  const editing = writable ? edit : undefined
  const moved = editing && editing.base !== now!.draftVersionId
  const locked = doing || state !== 'done'
  const saved = now && editOf(now)
  const field = (key: 'amount' | 'date' | 'days') => ({ id: id + key, value: editing![key], readOnly: locked, required: !!saved![key], autoComplete: 'off', onChange: (e: { target: { value: string } }) => change({ ...editing!, [key]: e.target.value }) })
  const tomorrow = dateOf(new Date(Date.now() + 86_400_000))
  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>{name} 협상 목표</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        <div ref={live} role="status">
          {said && <p className={said.error ? 'err' : undefined}>{said.text}</p>}
          {doing && <p className="note">저장하고 있어요.</p>}
          {state === 'loading' && <p className="note">협상 목표를 불러오고 있어요.</p>}
          {state === 'failed' && <p className="err">{gone?.text ?? (versions ? '최신 협상 목표를 불러오지 못했어요.' : '협상 목표를 불러오지 못했어요.')}</p>}
          {state === 'done' && !now && <p>만든 협상 목표가 없어요.</p>}
          {now && !doing && state === 'done' && <p>{standingOf(now, negotiating)}</p>}
          {moved && state === 'done' && <p>고치는 동안 저장된 목표가 바뀌었어요. 저장하면 지금 넣은 값으로 바뀌어요.</p>}
        </div>
        {state === 'failed' && (!gone || gone.again) && <button type="button" className="btn btn-sec" onClick={() => { body.current!.focus({ preventScroll: true }); setSaid(undefined); setTries((n) => n + 1) }}>다시 확인</button>}
        {now && (
          <>
            <section>
              <h3>목표 v{now.versionNo}{now.approvedAt && now.status === 'DONE' && ` · ${whenOf(now.approvedAt)} 승인`}</h3>
              <div className="tbl-wrap">
                <table>
                  <thead><tr><th>구분</th><th>AI 제안</th><th>담당자 수정</th></tr></thead>
                  <tbody>{rowsOf(now).map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{r.proposed}</td><td>{r.edited}</td></tr>)}</tbody>
                </table>
              </div>
              {now.isFallbackModel && !needsAck(now) && <p className="note">대체 모델이 제안한 목표예요. 담당자가 내용을 확인했어요.</p>}
            </section>
            {!!now.basis.length && (
              <section>
                <h3>산정 근거</h3>
                <div className="tbl-wrap">
                  <table>
                    <thead><tr><th>근거</th><th>값</th><th>출처</th></tr></thead>
                    <tbody>{basisOf(now).map((b) => <tr key={b.label}><th scope="row">{b.label}</th><td>{b.value}</td><td>{b.source}</td></tr>)}</tbody>
                  </table>
                </div>
              </section>
            )}
            {editing ? (
              <section>
                <h3>목표 고치기</h3>
                <form aria-label="목표 고치기" onSubmit={(e) => { e.preventDefault(); if (!locked) void save(now, editing) }}>
                  <div>
                    <label htmlFor={id + 'amount'}>목표 금액 (원, {now.targetAmount ? '비울 수 없음' : '요청 수량 전체'})</label>
                    <input {...field('amount')} inputMode="numeric" pattern="[0-9,]*[1-9][0-9,]*" title="숫자로 써 주세요." />
                  </div>
                  <div>
                    <label htmlFor={id + 'date'}>목표 납기일</label>
                    <input {...field('date')} type="date" min={tomorrow} max="2100-12-31" />
                  </div>
                  <div>
                    <label htmlFor={id + 'days'}>목표 납기 일수</label>
                    <input {...field('days')} type="number" min={1} max={3650} step={1} />
                  </div>
                  <p className="note">납기는 날짜와 일수 중 하나만 있어도 돼요.</p>
                  <button className="btn btn-pri" disabled={locked || !Object.keys(changesOf(now, editing)).length}>저장</button>
                  <button type="button" className="btn btn-sec" disabled={doing} onClick={() => { change(); body.current!.focus({ preventScroll: true }) }}>고치지 않기</button>
                </form>
              </section>
            ) : writable && (
              <>
                {now.status !== 'DONE' && !now.missingInputs.length && (needsAck(now)
                  ? <button type="button" className="btn btn-pri" disabled={locked} onClick={() => void acknowledge(now)}>내용을 확인했어요</button>
                  : <button type="button" className="btn btn-pri" disabled={locked} onClick={() => void approve(now)}>목표 승인</button>)}
                <button type="button" className={now.missingInputs.length ? 'btn btn-pri' : 'btn btn-sec'} disabled={locked} onClick={() => { change(editOf(now)); setSaid(undefined); body.current!.focus({ preventScroll: true }) }}>{now.missingInputs.length ? '목표 넣기' : '목표 고치기'}</button>
                <button type="button" className="btn btn-sec" disabled={locked} onClick={() => sure.current!.showModal()}>협상 끝내기</button>
                <p className="note">목표를 승인해도 메일은 나가지 않아요.{now.status === 'DONE' && ' 고치면 다시 승인해야 하고, 보내지 않은 협상 메일 초안은 닫혀요.'}</p>
              </>
            )}
            {!editing && now.status === 'DONE' && negotiating && <NegotiationMail key={now.draftVersionId} versionId={now.draftVersionId} draft={vendor.mail} sync={sync} held={held} readOnly={readOnly || locked} onOpen={onMail} onChanged={onChanged} onSignedOut={onSignedOut} />}
            {!!old.length && (
              <details>
                <summary>이전 목표 {old.length}개</summary>
                <ul>{old.map((t) => <li key={t.draftVersionId}><p><b>v{t.versionNo}</b>{t.approvedAt && <span className="note">{whenOf(t.approvedAt)} 승인</span>}</p><p>{goalOf(t)}</p></li>)}</ul>
              </details>
            )}
          </>
        )}
      </div>
      <dialog ref={sure} aria-labelledby={id + 'ask'} onClose={(e) => e.stopPropagation() /* React에서는 바깥 창의 onClose까지 올라감 */}>
        <h2 id={id + 'ask'}>{name} 협상을 끝낼까요?</h2>
        <p>승인하지 않은 목표와 아직 보내지 않은 협상 메일은 닫혀요. 이 업체의 최신 견적으로 최종 검토를 진행해요.</p>
        <form onSubmit={(e) => { e.preventDefault(); sure.current!.close(); void close() }}>
          <div>
            <label htmlFor={id + 'why'}>사유</label>
            <input id={id + 'why'} value={reason} autoFocus required pattern=".*\S.*" title="사유를 써 주세요." maxLength={500} autoComplete="off" onChange={(e) => { setReason(e.target.value); keepUnsent(empNo, closing, e.target.value) }} />
          </div>
          <button type="button" className="btn btn-sec" onClick={() => sure.current!.close()}>돌아가기</button>
          <button className="btn btn-pri">협상 끝내기</button>
        </form>
      </dialog>
    </dialog>
  )
}
