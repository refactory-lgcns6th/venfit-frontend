import { useEffect, useId, useRef, useState } from 'react'
import { api, apiPage, goneOf, requestIdOf, type ApiError, type Gone, type Me } from './api'
import { isAbout, namesOf, recordOf, sourceOf, type AuditRecord, type LineVendors } from './audit'
import { AuditSource } from './AuditSource'
import { receivedOf, type Reply } from './reply'

type Props = { me: Me; prNo: string; lineId: string; onClose: () => void; onSignedOut: () => void }

// U-023. 이 대화의 품목과 구매요청 전체에 남은 기록을 최신순으로 보여 줌
export function AuditPanel({ me, prNo, lineId, onClose, onSignedOut }: Props) {
  const [records, setRecords] = useState<AuditRecord[]>()
  const [line, setLine] = useState<LineVendors>()
  const [replies, setReplies] = useState<Reply[]>()
  const [approvals, setApprovals] = useState(new Map<string, string>()) // 메일의 승인 ID → 초안 ID
  const [missed, setMissed] = useState(false) // 기록의 업체나 메일을 찾는 데 필요한 조회가 실패함
  const [tries, setTries] = useState(0)
  const [picked, setPicked] = useState('') // 고른 업체의 rfqVendorId
  const [cursor, setCursor] = useState<string | null>(null)
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading')
  const [gone, setGone] = useState<Gone>()
  const [asked, setAsked] = useState<{ cursor: string | null }>({ cursor: null })
  const request = useRef<string>(undefined) // 구매요청 ID
  const box = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => { box.current!.showModal() }, [])
  const miss = (signal: AbortSignal) => (e: ApiError) => {
    if (signal.aborted) return
    if (e.code === 'AUTH_REQUIRED') return onSignedOut()
    setMissed(true)
  }
  // 기록에는 번호만 있어 업체 이름을 따로 읽음(U-022, U-059). 못 읽어도 기록은 보여 줌
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    api<LineVendors>('GET', `/purchase-request-lines/${encodeURIComponent(lineId)}`, { signal }).then((line) => {
      setLine(line)
      if (line.rfq) api<Reply[]>('GET', `/rfqs/${encodeURIComponent(line.rfq.rfqId)}/replies`, { signal }).then(setReplies, miss(signal))
    }, miss(signal))
    return () => stop.abort()
  }, [lineId, tries])
  // 승인 기록에는 어느 메일인지 없어 메일마다 승인 이력(U-052)을 읽어 찾음. 읽을 때마다 ERP를 확인하므로 승인 기록이 있을 때만 읽음
  const approved = !!records?.some((r) => r.kind === 'APPROVED')
  useEffect(() => {
    if (!approved) return
    const stop = new AbortController()
    for (const { draftId } of line?.rfq?.vendors.flatMap((v) => v.drafts) ?? []) {
      api<{ approvals: { approvalId: string }[] }>('GET', `/mail-drafts/${encodeURIComponent(draftId)}`, { signal: stop.signal }).then((mail) => setApprovals((old) => new Map([...old, ...mail.approvals.map((a) => [a.approvalId, draftId] as const)])), miss(stop.signal))
    }
    return () => stop.abort()
  }, [line, approved])
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    const read = async () => {
      request.current ??= await requestIdOf(prNo, signal)
      return apiPage<AuditRecord>(`/purchase-requests/${encodeURIComponent(request.current)}/audit-trail?${new URLSearchParams({ purchaseRequestLineId: lineId, ...(asked.cursor && { cursor: asked.cursor }) })}`, { signal })
    }
    setState('loading')
    read().then(
      ({ items, nextCursor }) => {
        setRecords((old) => asked.cursor ? [...old ?? [], ...items] : items)
        setCursor(nextCursor)
        setGone(undefined)
        setState('done')
      },
      (e: ApiError) => {
        if (signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        const gone = goneOf(e, '업무 기록을')
        setGone(gone)
        setState('failed')
        if (gone) setRecords(undefined)
      },
    )
    return () => stop.abort()
  }, [prNo, lineId, asked])

  // U-023은 업체로 거르지 못해 업체를 고르면 끝까지 읽음
  useEffect(() => {
    if (picked && state === 'done' && cursor) setAsked({ cursor })
  }, [picked, state, cursor])

  const again = (cursor: string | null) => { body.current!.focus({ preventScroll: true }); setAsked({ cursor }) }
  const names = line ? namesOf(line, replies, approvals) : new Map<string | number, string>()
  const vendors = line?.rfq?.vendors.filter((v) => v.vendorName) ?? []
  const own = line?.rfq && picked ? namesOf({ ...line, rfq: { ...line.rfq, vendors: vendors.filter((v) => v.rfqVendorId === picked) } }, replies, approvals) : names
  const shown = picked ? records?.filter((r) => isAbout(r, own)) : records
  const unknown = picked ? records?.filter((r) => !isAbout(r, names)).length : 0
  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>업무 기록</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        {!!records?.length && !!vendors.length && (
          <form>
            <div>
              <label htmlFor={id + 'vendor'}>업체</label>
              <select id={id + 'vendor'} value={picked} onChange={(e) => setPicked(e.target.value)}>
                <option value="">전체</option>
                {vendors.map((v) => <option key={v.rfqVendorId} value={v.rfqVendorId}>{v.vendorName}</option>)}
              </select>
            </div>
          </form>
        )}
        {!!shown?.length && (
          <ul>
            {records!.map((r, i) => {
              if (!shown.includes(r)) return null // 열어 둔 메일이 다른 기록으로 옮겨 가지 않게 key를 그대로 둠
              const { title, who, lines } = recordOf(r, names, me)
              const source = sourceOf(r, approvals)
              return (
                <li key={i}>
                  <p><b>{title}</b><span className="verdict">{receivedOf(r.createdAt)}</span></p>
                  {lines.map((l, k) => <p key={k}>{l}</p>)}
                  <p className="note">{who}</p>
                  {source && <AuditSource source={source} label={`${receivedOf(r.createdAt)} ${title}`} onSignedOut={onSignedOut} />}
                </li>
              )
            })}
          </ul>
        )}
        <div role="status">
          {state === 'loading' && <p className="note">업무 기록을 불러오고 있어요.</p>}
          {state === 'failed' && <p className="err">{gone?.text ?? (records ? '이전 기록을 불러오지 못했어요.' : '업무 기록을 불러오지 못했어요.')}</p>}
          {!!records?.length && missed && <p className="err">일부 기록의 업체나 메일을 확인하지 못했어요.</p>}
          {state === 'done' && !cursor && !shown?.length && !(picked && missed) && <p className="note">{picked ? '이 업체의 기록이 없어요.' : '아직 남은 기록이 없어요.'}</p>}
          {state === 'done' && !cursor && !!unknown && <p className="note">품목 전체의 기록이나 어느 업체의 것인지 알 수 없는 기록 {unknown}건은 전체에서 볼 수 있어요.</p>}
        </div>
        {!!records?.length && missed && <button type="button" className="btn btn-sec" onClick={() => { body.current!.focus({ preventScroll: true }); setMissed(false); setTries((n) => n + 1) }}>업체와 메일 다시 확인</button>}
        {state === 'failed' && (!gone || gone.again) && <button type="button" className="btn btn-sec" onClick={() => again(gone ? null : asked.cursor)}>다시 확인</button>}
        {state === 'done' && cursor && !picked && <button type="button" className="btn btn-sec" onClick={() => again(cursor)}>이전 기록 더 보기</button>}
      </div>
    </dialog>
  )
}
