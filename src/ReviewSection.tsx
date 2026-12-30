import { useEffect, useId, useRef, useState } from 'react'
import { api, apiPage, type ApiError } from './api'
import { whenOf } from './conversations'
import { SelectForm } from './SelectForm'
import { NOT_SELECTED } from './select'
import { TransferSection } from './TransferSection'
import { rankedOf, rankingOf, refusedOf, unrankedOf, type Review } from './review'

type Props = {
  lineId: string
  comparisonId: string
  locked: boolean
  held: boolean // 보류 중이라 선정과 전송을 승인할 수 없음
  ready: boolean // 유효한 견적이 있음
  waiting: boolean // 비교표를 다시 계산하는 중
  reason: string // 비교표가 바뀌어도 쓰던 이유를 잃지 않게 밖에 둠
  onReason: (text: string) => void
  onRefused: (code: string, why?: string) => boolean // 비교표도 바뀌어야 하면 true. why는 다시 계산한 뒤 보여 줄 말
  onSending: (sending: boolean) => void
  onSelected: (text: string) => void
  onSignedOut: () => void
}

// U-090. 비교표와 조건이 그대로면 서버가 새로 만들지 않고 앞서 만든 검토판을 돌려줌.
// 검토판만 봐서는 어느 비교표로 만든 것인지 알 수 없어, 새로 만들 수 있을 때는 저장된 것을 먼저 보여 주지 않음
export function ReviewSection({ lineId, comparisonId, locked, held, ready, waiting, reason, onReason, onRefused, onSending, onSelected, onSignedOut }: Props) {
  const [review, setReview] = useState<Review | null>() // null이면 만든 검토판이 없음
  const [busy, setBusy] = useState(locked)
  const [asks, setAsks] = useState(false) // 회신 기한 전이라 사유가 필요함
  const [error, setError] = useState<string>()
  const [tries, setTries] = useState(0)
  const box = useRef<HTMLElement>(null)
  const making = useRef<AbortController>(undefined)
  const id = useId()
  const path = `/purchase-request-lines/${encodeURIComponent(lineId)}/final-reviews`

  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    if (!locked) {
      // 이미 선정했으면 바로 결과를 보여 줌. 읽지 못해도 순위를 요청하면 알 수 있음
      apiPage<{ status: string }>(`${path}?latest=true`, { signal }).then(({ items }) => { if (!signal.aborted && items[0]?.status === 'CONFIRMED') onRefused('ALREADY_SELECTED') }, () => {})
      return () => stop.abort()
    }
    setBusy(true)
    setError(undefined)
    apiPage<{ quoteComparisonId: string }>(`${path}?latest=true`, { signal })
      .then(({ items }) => items[0] ? api<Review>('GET', `/final-reviews/${encodeURIComponent(items[0].quoteComparisonId)}`, { signal }) : null)
      .then((data) => { setReview(data); setBusy(false) }, (e: ApiError) => {
        if (signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        setError('최종 검토판을 불러오지 못했어요.')
        setBusy(false)
      })
    return () => stop.abort()
  }, [path, locked, tries])

  useEffect(() => () => making.current?.abort(), [waiting]) // 비교표를 다시 계산하거나 창을 닫으면 앞선 요청의 결과를 쓰지 않음

  const make = async () => {
    const { signal } = (making.current = new AbortController())
    box.current!.focus({ preventScroll: true }) // 만드는 동안 누른 버튼을 쓸 수 없음
    setBusy(true)
    setError(undefined)
    try {
      setReview(await api<Review>('POST', path, { body: { basisQuoteComparisonId: comparisonId, ...(asks && { earlyDecision: { reason: reason.trim() } }) }, idempotencyKey: crypto.randomUUID(), signal }))
      setBusy(false)
    } catch (e) {
      const { code, message } = e as ApiError
      setBusy(false)
      if (signal.aborted) return
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      if (onRefused(code)) return
      if (code === 'REASON_REQUIRED' && !asks) setAsks(true)
      else setError(refusedOf({ code, message }))
    }
  }

  const ranked = review && rankedOf(review.rows)
  const unranked = review && unrankedOf(review.rows)
  const picked = review?.selection
  return (
    <section ref={box} tabIndex={-1} aria-labelledby={id}>
      <h3 id={id}>최종 검토</h3>
      <div role="status">
        {busy && <p className="note">{locked ? '최종 검토판을 불러오고 있어요.' : '순위를 정하고 있어요.'}</p>}
        {error && <p className="err">{error}</p>}
        {asks && !review && !busy && <p>회신 기한이 남았는데 견적을 받지 못한 업체가 있어요. 지금 진행하는 이유를 써 주세요.</p>}
        {locked && review === null && <p>만들어 둔 최종 검토판이 없어요.</p>}
        {review && !busy && (ranked!.length ? <p>{rankingOf(review)}</p> : <p>순위를 매길 수 있는 업체가 없어요.</p>)}
      </div>
      {!locked && !review && (ready ? (
        <form onSubmit={(e) => { e.preventDefault(); void make() }}>
          {asks && (
            <div>
              <label htmlFor={id + 'reason'}>먼저 진행하는 이유</label>
              <input id={id + 'reason'} value={reason} required pattern=".*\S.*" title="이유를 써 주세요" maxLength={500} autoComplete="off" onChange={(e) => onReason(e.target.value)} />
            </div>
          )}
          <button type="submit" className="btn btn-sec" disabled={busy || waiting}>{asks ? '이유 남기고 순위 보기' : '순위 보기'}</button>
        </form>
      ) : <p className="note">유효한 견적이 있어야 순위를 볼 수 있어요.</p>)}
      {locked && error && <button type="button" className="btn btn-sec" onClick={() => { box.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 확인</button>}
      {review && (
        <>
          {picked && <p><b>선정한 업체: {review.rows.find((r) => r.rfqVendorId === picked.rfqVendorId)?.vendorName ?? '업체명 없음'}</b>{picked.reason && ` · ${picked.reason}`} · {whenOf(picked.selectedAt)}</p>}
          <ul>
            {ranked!.map((r) => (
              <li key={r.id}>
                <p><b>{r.title}</b></p>
                {r.facts && <p>{r.facts}</p>}
                <p className={r.reason ? undefined : 'note'}>{r.reason ?? '추천 이유가 아직 없어요.'}</p>
              </li>
            ))}
          </ul>
          {!!unranked!.length && <p className="note">순위에 없는 업체: {unranked!.join(', ')}</p>}
          {review.rankingBasisReason && <p className="note">순위 기준: {review.rankingBasisReason}</p>}
          {review.earlyDecision?.reason && <p className="note">회신 기한 전에 진행한 이유: {review.earlyDecision.reason}</p>}
          {review.isFallbackModel && <p className="note">추천 이유는 대체 모델이 썼어요.</p>}
          {picked && <TransferSection lineId={lineId} held={held} onSignedOut={onSignedOut} />}
          {!locked && !picked && !!ranked!.length && (
            <SelectForm lineId={lineId} review={review} held={held} waiting={waiting} onReview={setReview} onSending={onSending} onSelected={onSelected} onSignedOut={onSignedOut} onRefused={(code) => {
              if (!onRefused(code, NOT_SELECTED)) return false
              setReview(undefined) // 비교표가 그대로여도 검토판은 새로 받아야 함
              return true
            }} />
          )}
        </>
      )}
    </section>
  )
}
