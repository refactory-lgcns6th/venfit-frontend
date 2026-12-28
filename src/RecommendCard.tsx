import { useEffect, useRef, useState } from 'react'
import { api, type ApiError } from './api'
import { EvidencePanel } from './EvidencePanel'
import { choosable, excludedOf, findingOf, judgedOf, needsAck, refusedOf, specOf, stateOf, type Run, type Vendor } from './recommend'

type Props = {
  lineId: string
  changes: number // 추천이 바뀌었을 수 있을 때마다 늘어남
  readOnly: boolean
  onStay: () => void // 누른 뒤 표 아래가 길어져도 표가 밀리지 않게 함
  onSignedOut: () => void
}

type Pending = { vendorId?: number; on?: boolean } // 재확인을 저장하는 중이면 업체가 없음

const nameOf = (v: Vendor) => v.vendorName ?? '업체명 없음'

// 품목마다 차례로 저장함. 다른 대화에 다녀와도 남은 저장이 끝난 뒤 조회하도록 카드 밖에 둠
const queues = new Map<string, Promise<void>>()

// 품목마다 추가 후보를 찾는 작업. 다른 대화에 다녀와도 이어서 확인하고, 응답을 못 받아도 같은 키로 보내 한 번만 찾게 함
type Search = { evalRunId: string; before: number; key: string; taskRunId?: string }
const searches = new Map<string, Search>()

export function RecommendCard({ lineId, changes, readOnly, onStay, onSignedOut }: Props) {
  const [run, setRun] = useState<Run | null>() // 없으면 처음 불러오는 중, null이면 추천 기록이 없음
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(true)
  const [tries, setTries] = useState(0)
  const [selected, setSelected] = useState<number[]>([])
  const [pending, setPending] = useState<Pending[]>([]) // 아직 저장하지 못한 것. 누른 순서대로임
  const [refused, setRefused] = useState<string[]>([])
  const [shown, setShown] = useState<{ evalRunId: string; vendor: Vendor }>() // 근거를 보는 업체. 표가 바뀌어도 누른 때의 결과를 보여 줌
  const [search, setSearch] = useState(() => searches.get(lineId))
  const [checks, setChecks] = useState(0)
  const [found, setFound] = useState<Search>() // 방금 끝난 추가 후보 찾기
  const [stuck, setStuck] = useState<{ text: string; recheck?: true }>()
  const edits = useRef(0) // 고르거나 재확인하기 전에 시작한 조회가 옛 값으로 되돌리지 않게 함
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const stop = new AbortController()
    let before = 0
    setBusy(true)
    Promise.resolve(queues.get(lineId)).then(() => {
      before = edits.current
      return api<{ runs: Run[]; selectedVendorIds: number[] }>('GET', `/purchase-request-lines/${encodeURIComponent(lineId)}/recommendation`, { signal: stop.signal })
    }).then(
      ({ runs, selectedVendorIds }) => {
        const next = runs[0] ?? null
        const old = edits.current !== before // 조회하는 동안 고르거나 재확인함
        setRun((now) => old && next && next.evalRunId === now?.evalRunId ? { ...next, fallbackAckAt: next.fallbackAckAt ?? now.fallbackAckAt } : next)
        if (!old) setSelected(selectedVendorIds)
        setFailed(false)
        setBusy(false)
      },
      (e: ApiError) => {
        if (stop.signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        setFailed(true)
        setBusy(false)
      },
    )
    return () => stop.abort()
  }, [lineId, changes, tries])

  // 저장하는 동안 누른 것도 버리지 않고 차례로 저장함
  const save = (what: Pending, name: string, work: (signal: AbortSignal) => Promise<void>) => {
    onStay()
    edits.current++
    if (!pending.length) setRefused([])
    setPending((p) => [...p, what])
    queues.set(lineId, Promise.resolve(queues.get(lineId)).then(async () => {
      try {
        await work(AbortSignal.timeout(10_000))
      } catch (e) {
        if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
        setRefused((r) => [...r, name + refusedOf(e as ApiError)])
        setTries((n) => n + 1) // 응답만 못 받았을 수 있어 저장된 값을 다시 읽음
      } finally {
        edits.current++
        setPending((p) => p.slice(1))
      }
    }))
  }

  // U-046
  const choose = (v: Vendor, on: boolean) => save({ vendorId: v.vendorId, on }, `${nameOf(v)}: `, async (signal) => {
    const { selectedVendorIds } = await api<{ selectedVendorIds: number[] }>('POST', `/purchase-request-lines/${encodeURIComponent(lineId)}/rfq-target-choices`, { body: { vendorId: v.vendorId, action: on ? 'SELECTED' : 'REMOVED', evalCandidateId: v.evalCandidateId }, signal })
    setSelected(selectedVendorIds)
    if (on && !selectedVendorIds.includes(v.vendorId)) setRefused((r) => [...r, `${nameOf(v)}: 이미 견적요청 초안이 있는 업체예요.`]) // 선택 목록에는 초안을 만들기 전인 업체만 옴
  })

  // U-141
  const acknowledge = ({ evalRunId }: Run) => save({}, '', async (signal) => {
    const { fallbackAckAt } = await api<{ fallbackAckAt: string }>('POST', `/eval-runs/${encodeURIComponent(evalRunId)}/fallback-review/acknowledge`, { body: {}, signal })
    setRun((now) => now?.evalRunId === evalRunId ? { ...now, fallbackAckAt } : now)
  })

  // U-043, U-116. 떠났다 돌아오거나 다시 확인하면 멈춘 데부터 이어서 함
  useEffect(() => {
    if (!search) return
    const stop = new AbortController()
    const signal = () => AbortSignal.any([stop.signal, AbortSignal.timeout(10_000)])
    const end = () => {
      searches.delete(lineId)
      setSearch(undefined)
    }
    const follow = async () => {
      search.taskRunId ??= (await api<{ taskRunId: string }>('POST', `/purchase-request-lines/${encodeURIComponent(lineId)}/recommendation/next-page`, { body: { evalRunId: search.evalRunId }, idempotencyKey: search.key, signal: signal() })).taskRunId
      for (;;) {
        const { status } = await api<{ status: string }>('GET', `/operations/${encodeURIComponent(search.taskRunId)}`, { signal: signal() })
        if (status !== 'PENDING' && status !== 'RUNNING') {
          end()
          if (status === 'DONE') setFound(search)
          else setStuck({ text: '추가 후보 찾기가 중간에 멈췄어요. 지금까지 추천한 업체는 그대로예요.' })
          setBusy(true) // 표를 다시 읽기 전에 결과를 말하지 않음
          return setTries((n) => n + 1)
        }
        await new Promise((r) => setTimeout(r, 2000))
        if (stop.signal.aborted) return
      }
    }
    follow().catch((e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      const next = search.taskRunId ? { text: '추가 후보를 다 찾았는지 확인하지 못했어요.', recheck: true as const, lost: e.code !== 'NOT_FOUND' } : findingOf(e)
      if (!next.lost) end()
      setStuck(next)
    })
    return () => stop.abort()
  }, [search, checks])

  const findMore = ({ evalRunId, vendors }: Run) => {
    onStay()
    box.current!.focus({ preventScroll: true }) // 누른 버튼이 사라짐
    setStuck(undefined)
    setFound(undefined)
    const next = { evalRunId, before: vendors.length, key: crypto.randomUUID() }
    searches.set(lineId, next)
    setSearch(next)
  }
  const recheck = () => {
    onStay()
    box.current!.focus({ preventScroll: true })
    setStuck(undefined)
    setFound(undefined)
    setChecks((n) => n + 1)
    setTries((n) => n + 1)
  }

  const added = found && run?.evalRunId === found.evalRunId ? run.vendors.length - found.before : undefined
  const late = added === 0 && !!run?.hasMore && !failed && !busy
  const pickable = !!run && choosable(run) && !readOnly
  const blocked = !!run && needsAck(run)
  const elsewhere = selected.filter((id) => !run?.vendors.some((v) => v.vendorId === id)).length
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
            <thead><tr>{pickable && <th><span className="sr">견적요청 대상</span></th>}<th>업체</th><th>스펙</th><th>조건</th><th>추천 이유</th></tr></thead>
            <tbody>
              {run.vendors.map((v) => {
                const [spec, judged] = [specOf(v), judgedOf(v)]
                const checked = pending.findLast((p) => p.vendorId === v.vendorId)?.on ?? selected.includes(v.vendorId)
                return (
                  <tr key={v.vendorId}>
                    {pickable && (
                      <td><label className="pick"><input type="checkbox" aria-label={`${nameOf(v)} 견적요청 대상`} checked={checked} disabled={blocked && !checked} onChange={(e) => {
                        if (blocked) box.current!.focus({ preventScroll: true }) // 해제하면 잠겨서 초점을 잃음
                        choose(v, e.target.checked)
                      }} /></label></td>
                    )}
                    <th scope="row">{v.rank !== null && <span className="rank">{v.rank}위</span>}{nameOf(v)}<span>{v.isExistingSupplier ? '기존 거래처' : '신규 업체'}{v.erpTradingStatus === 'UNREGISTERED' && ' · ERP 미등록'}</span></th>
                    <td>{spec.text}{spec.sub && <span>{spec.sub}</span>}</td>
                    <td>{judged.text}{judged.sub && <span>{judged.sub}</span>}</td>
                    <td className="why">{v.reason} <button type="button" className="link" aria-label={`${nameOf(v)} 근거 보기`} aria-haspopup="dialog" onClick={() => setShown({ evalRunId: run.evalRunId, vendor: v })}>근거 보기</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {pickable && (
        <div role="status">
          <p>{pending.length ? '저장하고 있어요.' : selected.length ? `${selected.length}곳 골랐어요. 메일은 아직 보내지 않았어요.` : '견적을 요청할 업체를 골라 주세요.'}</p>
          {elsewhere > 0 && <p className="note">이 표에 없는 업체 {elsewhere}곳도 들어 있어요.</p>}
          {refused.map((text, i) => <p className="err" key={i}>{text}</p>)}
        </div>
      )}
      {run?.isFallbackModel && !!run.vendors.length && <p className="note">대체 모델이 만든 결과예요. {blocked ? pickable ? '추천 이유를 확인한 뒤 업체를 고를 수 있어요.' : '아직 담당자가 추천 이유를 확인하지 않았어요.' : '담당자가 추천 이유를 확인했어요.'}</p>}
      {pickable && blocked && <button type="button" className="btn btn-sec" disabled={!!pending.length} onClick={() => { acknowledge(run); box.current!.focus({ preventScroll: true }) }}>추천 이유를 확인했어요</button>}
      {excluded && <p className="note">제외한 업체: {excluded}</p>}
      <div role="status">
        {search && !stuck && !state && <p>추가 후보를 찾고 있어요. 지금까지 추천한 업체는 그대로 있어요.</p>}
        {!!added && added > 0 && <p>{added}곳을 더 찾았어요.</p>}
        {late && <p>찾은 업체가 아직 표에 나오지 않았어요.</p>}
        {stuck && <p className="err">{stuck.text}</p>}
      </div>
      {run?.status === 'DONE' && !!run.vendors.length && !run.hasMore && <p className="note">같은 조건에서 더 추천할 업체는 없어요.</p>}
      {run && choosable(run) && run.hasMore && !readOnly && !search && !stuck?.recheck && !late && <button type="button" className="btn btn-sec" disabled={busy} onClick={() => findMore(run)}>추가 후보 찾기</button>}
      {/* 누른 뒤 버튼이 사라져도 초점이 카드에 남고, 표가 길어도 위부터 보이게 함 */}
      {(failed || state?.wait || stuck?.recheck || late) && <button type="button" className="btn btn-sec" disabled={busy} onClick={recheck}>다시 확인</button>}
      {shown && <EvidencePanel lineId={lineId} {...shown} onClose={() => {
        setShown(undefined)
        if (!document.activeElement?.matches('.why .link')) box.current!.focus({ preventScroll: true }) // 보는 동안 표가 바뀌어 누른 버튼이 사라짐
      }} onSignedOut={onSignedOut} />}
    </div>
  )
}
