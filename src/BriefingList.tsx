import { Fragment, useEffect, useRef, useState } from 'react'
import { api, apiPart, goneOf, type ApiError, type Gone } from './api'
import { describe, GROUPS, rowsOf, type Briefing, type PurchaseRequest, type Row } from './briefing'
import { whenOf } from './conversations'

const FIRST = 5
type Data = { rows: Row[]; partial: boolean; asOf: string }

// 구매 담당자의 첫 화면(U-030). 누르면 그 내용을 묻는 문장을 보냄
export function BriefingList({ changes, onDetail, onAsk, onSignedOut }: { changes: number; onDetail: (id: string) => void; onAsk: (text: string) => void; onSignedOut: () => void }) {
  const [data, setData] = useState<Data | null>(null)
  const [prs, setPrs] = useState<Record<string, PurchaseRequest | null>>({}) // 없으면 읽는 중, null이면 실패
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState<Gone>()
  const running = useRef<AbortController>(undefined)
  const box = useRef<HTMLElement>(null)

  const signOut = () => { running.current!.abort(); onSignedOut() }
  const idsOf = (rows: Row[]) => [...new Set(rows.map((r) => r.purchaseRequestId))]
  // 하나가 늦어도 목록은 먼저 보이게 도착하는 대로 채움
  // shortcut: 구매요청마다 U-021을 한 번씩 부름. U-030이 PR 번호와 품목명을 주면 없앰
  const readPrs = (ids: string[]) => {
    const { signal } = running.current!
    for (const id of ids) {
      api<PurchaseRequest>('GET', `/purchase-requests/${encodeURIComponent(id)}`, { signal })
        .then((pr) => setPrs((old) => ({ ...old, [id]: pr })))
        .catch((e: ApiError) => {
          if (signal.aborted) return
          if (e.code === 'AUTH_REQUIRED') return signOut()
          setPrs((old) => ({ ...old, [id]: null }))
        })
    }
  }

  const load = async () => {
    running.current?.abort()
    const { signal } = (running.current = new AbortController())
    setBusy(true)
    setError(undefined)
    try {
      const { data: b, partial } = await apiPart<Briefing>('/briefing', { signal })
      const rows = rowsOf(b)
      setData({ rows, partial, asOf: b.asOf })
      setPrs((old) => Object.fromEntries(Object.entries(old).filter(([, pr]) => pr))) // 읽어 둔 것은 새로 올 때까지 그대로 보임
      readPrs(idsOf(all ? rows : rows.slice(0, FIRST)))
    } catch (e) {
      if (signal.aborted) return
      if ((e as ApiError).code === 'AUTH_REQUIRED') return signOut()
      const gone = goneOf(e as ApiError, '할 일을')
      setError(gone ?? { text: `할 일을 불러오지 못했어요. ${(e as ApiError).message}`, again: true })
      if (gone) setData(null)
      if (data) setPrs((old) => ({ ...Object.fromEntries(idsOf(data.rows).map((id) => [id, null])), ...old })) // 읽다가 멈춘 것은 실패로 바꿈
    }
    setBusy(false)
  }
  const showAll = () => {
    setAll(true)
    const asked = idsOf(data!.rows.slice(0, FIRST))
    readPrs(idsOf(data!.rows).filter((id) => !asked.includes(id)))
  }

  useEffect(() => {
    void load()
    return () => running.current?.abort()
  }, [changes])

  const shown = data ? all ? data.rows : data.rows.slice(0, FIRST) : []
  const unread = shown.some((r) => prs[r.purchaseRequestId] !== undefined && !describe(r, prs[r.purchaseRequestId]).ask)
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
              const pr = prs[r.purchaseRequestId]
              const { label, title, ask } = describe(r, pr)
              const text = <span><b>{title}</b><span>{[title !== label && label, pr?.erpPrNo, r.dueAt && `기한 ${whenOf(r.dueAt)}`, r.onHold && '보류 중', !ask && (pr === undefined ? '구매요청 정보를 불러오는 중' : '구매요청 정보를 불러오지 못함')].filter(Boolean).join(' · ')}</span></span>
              return <li key={i}>
                {ask ? <button type="button" onClick={() => onAsk(ask)}>{text}<em>보기</em></button> : <div>{text}</div>}
                {pr && <button type="button" className="link" aria-haspopup="dialog" aria-label={`${pr.erpPrNo} 구매요청 상세`} onClick={() => onDetail(r.purchaseRequestId)}>상세</button>}
              </li>
            })}
          </ul>
        </Fragment>
      ))}
      <div role="status">
        {busy && <p className="note">할 일을 불러오고 있어요.</p>}
        {!busy && !error && data && !data.rows.length && !data.partial && <p>지금 처리할 구매요청이 없어요.</p>}
        {!busy && !error && data?.partial && <p className="note">일부를 불러오지 못했어요. 빠진 일이 있을 수 있어요.</p>}
        {error && <p className="err">{error.text}</p>}
      </div>
      {data && !all && data.rows.length > FIRST && <button type="button" className="btn btn-sec" aria-disabled={busy} onClick={press(showAll)}>{data.rows.length - FIRST}건 더 보기</button>}
      {(error ? error.again : data?.partial || unread) && <button type="button" className="btn btn-sec" aria-disabled={busy} onClick={press(load)}>다시 불러오기</button>}
    </section>
  )
}
