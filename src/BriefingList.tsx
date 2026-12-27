import { Fragment, useEffect, useRef, useState } from 'react'
import { api, apiPart, type ApiError } from './api'
import { describe, GROUPS, rowsOf, type Briefing, type PurchaseRequest, type Row } from './briefing'
import { whenOf } from './conversations'

const FIRST = 5
type Data = { rows: Row[]; prs: Record<string, PurchaseRequest | null>; partial: boolean; asOf: string }

// 구매 담당자의 첫 화면(U-030). 누르면 그 내용을 묻는 문장을 보냄
export function BriefingList({ onAsk, onSignedOut }: { onAsk: (text: string) => void; onSignedOut: () => void }) {
  const [data, setData] = useState<Data | null>(null)
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const running = useRef<AbortController>(undefined)
  const box = useRef<HTMLElement>(null)

  // shortcut: 구매요청마다 U-021을 한 번씩 부름. U-030이 PR 번호와 품목명을 주면 없앰
  const readPrs = async (rows: Row[], known: Data['prs'], signal: AbortSignal) => {
    const ids = [...new Set(rows.map((r) => r.purchaseRequestId))].filter((id) => !(id in known))
    const read = await Promise.all(ids.map((id) => api<PurchaseRequest>('GET', `/purchase-requests/${encodeURIComponent(id)}`, { signal }).catch((e: ApiError) => {
      signal.throwIfAborted()
      if (e.code === 'AUTH_REQUIRED') throw e
      return null
    })))
    return { ...known, ...Object.fromEntries(ids.map((id, i) => [id, read[i]])) }
  }

  const run = async (read: (signal: AbortSignal) => Promise<void>) => {
    running.current?.abort()
    const { signal } = (running.current = new AbortController())
    setBusy(true)
    setError('')
    try {
      await read(signal)
    } catch (e) {
      if (signal.aborted) return
      if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
      setError((e as ApiError).message)
    }
    setBusy(false)
  }
  const load = () => run(async (signal) => {
    const { data: b, partial } = await apiPart<Briefing>('/briefing', { signal })
    const rows = rowsOf(b)
    setData({ rows, prs: await readPrs(all ? rows : rows.slice(0, FIRST), {}, signal), partial, asOf: b.asOf })
  })
  const showAll = () => run(async (signal) => {
    const prs = await readPrs(data!.rows, data!.prs, signal)
    setData({ ...data!, prs })
    setAll(true)
  })

  useEffect(() => {
    void load()
    return () => running.current?.abort()
  }, [])

  const shown = data ? all ? data.rows : data.rows.slice(0, FIRST) : []
  const unread = shown.some((r) => !describe(r, data!.prs[r.purchaseRequestId]).ask)
  // 누른 버튼이 사라져도 초점이 목록에 남음
  const press = (go: () => void) => () => { if (!busy) { box.current!.focus({ preventScroll: true }); go() } }
  return (
    <section className="todo" ref={box} tabIndex={-1} aria-label="오늘 할 일" aria-busy={busy}>
      {data && <p className="note">{whenOf(data.asOf)} 기준</p>}
      {(Object.keys(GROUPS) as Row['group'][]).map((g) => shown.some((r) => r.group === g) && (
        <Fragment key={g}>
          <h3>{GROUPS[g]}</h3>
          <ul>
            {shown.filter((r) => r.group === g).map((r, i) => {
              const { label, title, ask } = describe(r, data!.prs[r.purchaseRequestId])
              const text = <span><b>{title}</b><span>{[title !== label && label, data!.prs[r.purchaseRequestId]?.erpPrNo, r.dueAt && `기한 ${whenOf(r.dueAt)}`, r.onHold && '보류 중', !ask && '구매요청 정보를 불러오지 못함'].filter(Boolean).join(' · ')}</span></span>
              return <li key={i}>{ask ? <button type="button" onClick={() => onAsk(ask)}>{text}<em>보기</em></button> : <div>{text}</div>}</li>
            })}
          </ul>
        </Fragment>
      ))}
      <div role="status">
        {busy && !data && <p className="note">할 일을 불러오고 있어요.</p>}
        {!busy && !error && data && !data.rows.length && !data.partial && <p>지금 처리할 일이 없어요.</p>}
        {!busy && !error && data?.partial && <p className="note">일부를 불러오지 못했어요. 빠진 일이 있을 수 있어요.</p>}
        {error && <p className="err">할 일을 불러오지 못했어요. {error}</p>}
      </div>
      {data && !all && data.rows.length > FIRST && <button type="button" className="btn btn-sec" aria-disabled={busy} onClick={press(showAll)}>{data.rows.length - FIRST}건 더 보기</button>}
      {(error || data?.partial || unread) && <button type="button" className="btn btn-sec" aria-disabled={busy} onClick={press(load)}>다시 불러오기</button>}
    </section>
  )
}
