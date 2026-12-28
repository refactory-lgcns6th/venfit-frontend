import { useEffect, useRef, useState } from 'react'
import { api, type ApiError } from './api'
import { excludedOf, judgedOf, specOf, stateOf, type Run } from './recommend'

type Props = {
  lineId: string
  changes: number // 추천이 바뀌었을 수 있을 때마다 늘어남
  onRetry: () => void
  onSignedOut: () => void
}

export function RecommendCard({ lineId, changes, onRetry, onSignedOut }: Props) {
  const [run, setRun] = useState<Run | null>() // 없으면 처음 불러오는 중, null이면 추천 기록이 없음
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(true)
  const [tries, setTries] = useState(0)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const stop = new AbortController()
    setBusy(true)
    api<{ runs: Run[] }>('GET', `/purchase-request-lines/${encodeURIComponent(lineId)}/recommendation`, { signal: stop.signal }).then(
      ({ runs }) => { setRun(runs[0] ?? null); setFailed(false); setBusy(false) },
      (e: ApiError) => {
        if (stop.signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        setFailed(true)
        setBusy(false)
      },
    )
    return () => stop.abort()
  }, [lineId, changes, tries])

  const state = run === undefined ? undefined : stateOf(run ?? undefined)
  const excluded = run && excludedOf(run)
  return (
    <div className="recommend" ref={box} tabIndex={-1} role="group" aria-label="추천 업체">
      <p><b>추천 업체</b>{!!run?.vendors.length && <span> {run.vendors.length}곳</span>}</p>
      <div role="status">
        {run === undefined && !failed && <p className="note">추천 결과를 불러오고 있어요.</p>}
        {failed && <p className="err">{run === undefined ? '추천 결과를 불러오지 못했어요.' : '최신 추천 결과를 불러오지 못했어요.'}</p>}
        {state && <p>{state.text}</p>}
      </div>
      {!!run?.vendors.length && (
        <div className="tbl-wrap">
          <table>
            <thead><tr><th>업체</th><th>스펙</th><th>조건</th><th>추천 이유</th></tr></thead>
            <tbody>
              {run.vendors.map((v) => {
                const [spec, judged] = [specOf(v), judgedOf(v)]
                return (
                  <tr key={v.vendorId}>
                    <th scope="row">{v.rank !== null && <span className="rank">{v.rank}위</span>}{v.vendorName ?? '업체명 없음'}<span>{v.isExistingSupplier ? '기존 거래처' : '신규 업체'}{v.erpTradingStatus === 'UNREGISTERED' && ' · ERP 미등록'}</span></th>
                    <td>{spec.text}{spec.sub && <span>{spec.sub}</span>}</td>
                    <td>{judged.text}{judged.sub && <span>{judged.sub}</span>}</td>
                    <td className="why">{v.reason}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {run?.isFallbackModel && !!run.vendors.length && <p className="note">대체 모델이 만든 결과예요. 추천 이유를 한 번 더 확인해 주세요.</p>}
      {excluded && <p className="note">제외한 업체: {excluded}</p>}
      {run?.status === 'DONE' && !!run.vendors.length && !run.hasMore && <p className="note">같은 조건에서 더 추천할 업체는 없어요.</p>}
      {/* 누른 뒤 버튼이 사라져도 초점이 카드에 남고, 표가 길어도 위부터 보이게 함 */}
      {(failed || state?.wait) && <button type="button" className="btn btn-sec" disabled={busy} onClick={() => { onRetry(); setTries((n) => n + 1); box.current!.focus({ preventScroll: true }) }}>다시 확인</button>}
    </div>
  )
}
