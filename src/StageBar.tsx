import { useEffect, useState, type CSSProperties } from 'react'
import { apiPage, type ApiError, type Channel } from './api'
import { receivedOf } from './reply'
import { stagesOf, type RequestRow } from './stages'

type Props = {
  channel: Channel
  prNo?: string
  status?: string // 이 대화에서 만드는 초안의 상태. 있으면 조회하지 않음
  changes: number // 단계가 바뀌었을 수 있을 때마다 늘어남
  onSignedOut: () => void
}

export function StageBar({ channel, prNo, status, changes, onSignedOut }: Props) {
  const [read, setRead] = useState<{ prNo: string; row?: RequestRow; failed?: boolean }>()
  const [tries, setTries] = useState(0)
  const asked = status ? undefined : prNo

  useEffect(() => {
    if (!asked) return
    const stop = new AbortController()
    apiPage<RequestRow>(`/purchase-requests?${new URLSearchParams({ prNo: asked })}`, { signal: stop.signal }).then(
      ({ items, partial }) => {
        const row = items.find((r) => r.erpPrNo === asked)
        setRead({ prNo: asked, row, failed: !row && partial })
      },
      (e: ApiError) => {
        if (stop.signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        setRead({ prNo: asked, failed: true })
      },
    )
    return () => stop.abort()
  }, [asked, changes, tries])

  const got = asked && read?.prNo === asked ? read : undefined
  if (got?.failed) return (
    <>
      <p className="top-note" role="status">진행 단계를 불러오지 못했어요.</p>
      <button type="button" className="btn btn-sec" onClick={(e) => { e.currentTarget.closest<HTMLElement>('.top')!.focus(); setRead(undefined); setTries((n) => n + 1) }}>다시 확인</button>
    </>
  )
  if (got && !got.row) return <p className="top-note" role="status">이 구매요청의 진행 단계를 볼 수 없어요.</p> // 담당자가 바뀌면 빈 목록이 옴
  const at = status ?? got?.row?.status
  if (at === 'DELETED') return <p className="top-note">ERP에서 삭제됨{got?.row?.deletedAt && ` · ${receivedOf(got.row.deletedAt)}`}</p>
  const stages = at && stagesOf(channel, at, got?.row?.stage)
  if (!stages) return null
  const { steps, done } = stages
  const held = channel === 'BUYER' && !!got?.row?.onHold
  return (
    <ol className="stages" aria-label="진행 단계">
      {held && done === steps.length && <li className="stage now held"><i /><span>보류</span></li>}
      {steps.map((s, i) => (
        <li key={s} className={`stage${i < done ? ' done' : i === done ? ` now${held ? ' held' : ''}` : ''}`} style={{ '--i': i } as CSSProperties} aria-current={i === done ? 'step' : undefined}>
          <i /><span>{s}{i === done && held && ' · 보류'}</span>
          <span className="sr">{i < done ? '끝남' : i === done ? '지금 단계' : '남음'}</span>
        </li>
      ))}
    </ol>
  )
}
