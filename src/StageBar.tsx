import { useEffect, useState, type CSSProperties } from 'react'
import { apiPage, type ApiError, type Channel } from './api'
import { whenOf } from './conversations'
import { receivedOf } from './reply'
import { stagesOf, type RequestRow } from './stages'

type Props = {
  channel: Channel
  prNo?: string
  status?: string // 이 대화에서 만드는 초안의 상태. 있으면 조회하지 않음
  changes: number // 단계가 바뀌었을 수 있을 때마다 늘어남
  onSignedOut: () => void
}

type Read = { prNo: string; row?: RequestRow; failed?: boolean } // failed인데 row가 있으면 앞서 읽은 것
const rowIn = (read: Read | undefined, prNo: string) => read?.prNo === prNo ? read.row : undefined

export function StageBar({ channel, prNo, status, changes, onSignedOut }: Props) {
  const [read, setRead] = useState<Read>()
  const [tries, setTries] = useState(0)
  const asked = status ? undefined : prNo

  useEffect(() => {
    if (!asked) return
    const stop = new AbortController()
    apiPage<RequestRow>(`/purchase-requests?${new URLSearchParams({ prNo: asked })}`, { signal: stop.signal }).then(
      ({ items, partial }) => {
        const row = items.find((r) => r.erpPrNo === asked)
        setRead((old) => row || !partial ? { prNo: asked, row } : { prNo: asked, row: rowIn(old, asked), failed: true })
      },
      (e: ApiError) => {
        if (stop.signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        // 볼 권한이 없어졌으면 앞서 읽은 단계도 보이지 않음
        setRead((old) => ({ prNo: asked, row: ['FORBIDDEN', 'NETWORK_NOT_ALLOWED'].includes(e.code) ? undefined : rowIn(old, asked), failed: true }))
      },
    )
    return () => stop.abort()
  }, [asked, changes, tries])

  const got = asked && read?.prNo === asked ? read : undefined
  const missed = got?.failed && (
    <>
      <p className="top-note" role="status">{got.row ? `${whenOf(got.row.asOf)} 기준 · 최신 단계를 불러오지 못했어요.` : '진행 단계를 불러오지 못했어요.'}</p>
      <button type="button" className="btn btn-sec" onClick={(e) => { e.currentTarget.closest<HTMLElement>('.top')!.focus(); setRead(got.row && { ...got, failed: false }); setTries((n) => n + 1) }}>다시 확인</button>
    </>
  )
  if (missed && !got.row) return missed
  if (got && !got.row) return <p className="top-note" role="status">이 구매요청의 진행 단계를 볼 수 없어요.</p> // 담당자가 바뀌면 빈 목록이 옴
  const at = status ?? got?.row?.status
  if (at === 'DELETED') return <><p className="top-note">ERP에서 삭제됨{got?.row?.deletedAt && ` · ${receivedOf(got.row.deletedAt)}`}</p>{missed}</>
  const stages = at && stagesOf(channel, at, got?.row?.stage)
  if (!stages) return null
  const { steps, done } = stages
  const held = channel === 'BUYER' && !!got?.row?.onHold
  return (
    <>
      <ol className="stages" aria-label="진행 단계">
        {held && done === steps.length && <li className="stage now held"><i /><span>보류</span></li>}
        {steps.map((s, i) => (
          <li key={s} className={`stage${i < done ? ' done' : i === done ? ` now${held ? ' held' : ''}` : ''}`} style={{ '--i': i } as CSSProperties} aria-current={i === done ? 'step' : undefined}>
            <i /><span>{s}{i === done && held && ' · 보류'}</span>
            <span className="sr">{i < done ? '끝남' : i === done ? '지금 단계' : '남음'}</span>
          </li>
        ))}
      </ol>
      {missed}
    </>
  )
}
