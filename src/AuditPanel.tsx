import { useEffect, useId, useRef, useState } from 'react'
import { api, ApiError, apiPage, goneOf, type Gone, type Me } from './api'
import { namesOf, recordOf, type AuditRecord, type LineVendors } from './audit'
import { receivedOf, type Reply } from './reply'

type Props = { me: Me; prNo: string; lineId: string; onClose: () => void; onSignedOut: () => void }

// U-023. 이 대화의 품목과 구매요청 전체에 남은 기록을 최신순으로 보여 줌
export function AuditPanel({ me, prNo, lineId, onClose, onSignedOut }: Props) {
  const [records, setRecords] = useState<AuditRecord[]>()
  const [names, setNames] = useState(new Map<string | number, string>())
  const [cursor, setCursor] = useState<string | null>(null)
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading')
  const [gone, setGone] = useState<Gone>()
  const [asked, setAsked] = useState<{ cursor: string | null }>({ cursor: null })
  const request = useRef<string>(undefined) // 구매요청 ID
  const box = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => { box.current!.showModal() }, [])
  // 기록에는 번호만 있어 업체 이름을 따로 읽음(U-022, U-059). 못 읽어도 기록은 보여 줌
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    const read = async () => {
      const line = await api<LineVendors>('GET', `/purchase-request-lines/${encodeURIComponent(lineId)}`, { signal })
      setNames(namesOf(line))
      if (line.rfq) setNames(namesOf(line, await api<Reply[]>('GET', `/rfqs/${encodeURIComponent(line.rfq.rfqId)}/replies`, { signal })))
    }
    read().catch(() => {})
    return () => stop.abort()
  }, [lineId])
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    const read = async () => {
      if (!request.current) {
        const { items, partial } = await apiPage<{ purchaseRequestId: string; erpPrNo: string }>(`/purchase-requests?${new URLSearchParams({ prNo })}`, { signal })
        request.current = items.find((r) => r.erpPrNo === prNo)?.purchaseRequestId
        if (!request.current) throw new ApiError(partial ? 'UNKNOWN' : 'NOT_FOUND', '')
      }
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

  const again = (cursor: string | null) => { body.current!.focus({ preventScroll: true }); setAsked({ cursor }) }
  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>업무 기록</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        {!!records?.length && (
          <ul>
            {records.map((r, i) => {
              const { title, who, lines } = recordOf(r, names, me)
              return (
                <li key={i}>
                  <p><b>{title}</b><span className="verdict">{receivedOf(r.createdAt)}</span></p>
                  {lines.map((l, k) => <p key={k}>{l}</p>)}
                  <p className="note">{who}</p>
                </li>
              )
            })}
          </ul>
        )}
        <div role="status">
          {state === 'loading' && <p className="note">업무 기록을 불러오고 있어요.</p>}
          {state === 'failed' && <p className="err">{gone?.text ?? (records ? '이전 기록을 불러오지 못했어요.' : '업무 기록을 불러오지 못했어요.')}</p>}
          {state === 'done' && !records?.length && <p className="note">아직 남은 기록이 없어요.</p>}
        </div>
        {state === 'failed' && (!gone || gone.again) && <button type="button" className="btn btn-sec" onClick={() => again(gone ? null : asked.cursor)}>다시 확인</button>}
        {state === 'done' && cursor && <button type="button" className="btn btn-sec" onClick={() => again(cursor)}>이전 기록 더 보기</button>}
      </div>
    </dialog>
  )
}
