import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, goneOf, type ApiError, type Gone } from './api'
import { ComparePanel } from './ComparePanel'
import { ConditionSection } from './ConditionSection'
import { EvidencePanel } from './EvidencePanel'
import { ExtendPanel } from './ExtendPanel'
import { MailPanel } from './MailPanel'
import { NoticeSection } from './NoticeSection'
import type { Aim } from './notifications'
import { forget, RfqForm } from './RfqForm'
import { broken, choosable, closedOf, DIG, DIG_LIMIT, DIG_NOTE, diggable, digRefusedOf, excludedOf, findingOf, judgedOf, needsAck, refusedOf, renewed, RERUN, rerunnable, rerunRefusedOf, shownOf, specOf, stateOf, usedUp, WORK, type Run, type Vendor } from './recommend'
import { ReplyPanel } from './ReplyPanel'
import { RunCompare } from './RunCompare'
import { TransferPanel } from './TransferPanel'
import { extendable, noticesOf, reinquiryRefusedOf, rejectedOf, repliedTo, underway, written, type Rfq } from './rfq'
import { useTask, type Stuck } from './useTask'

type Props = {
  empNo: string
  lineId: string
  aim?: Aim // 누른 알림이 가리키는 것. 누를 때마다 새 값
  changes: number // 추천이 바뀌었을 수 있을 때마다 늘어남
  readOnly: boolean
  onDetail?: () => void
  onStay: () => void // 누른 뒤 표 아래가 길어져도 표가 밀리지 않게 함
  onReread: () => void // 표를 다시 읽을 때 진행 단계도 다시 읽게 함
  onSignedOut: () => void
}

type Pending = { vendorId?: number; on?: boolean } // 재확인을 저장하는 중이면 업체가 없음

type Target = { vendorId: number; vendorName: string | null; evalCandidateId?: string } // 평가 번호는 고를 때만 필요함

const nameOf = (v: Target) => v.vendorName ?? '업체명 없음'

// 품목마다 차례로 저장함. 다른 대화에 다녀와도 남은 저장이 끝난 뒤 조회하도록 카드 밖에 둠
const queues = new Map<string, Promise<void>>()
// 품목마다 마지막으로 본 추천. 새로 평가하는 동안 다른 대화에 다녀와도 앞 추천을 보여 줌
const seen = new Map<string, Run>()

export function RecommendCard({ empNo, lineId, aim, changes, readOnly, onDetail, onStay, onReread, onSignedOut }: Props) {
  const [run, setRun] = useState<Run | null>() // 없으면 처음 불러오는 중, null이면 추천 기록이 없음
  const [prior, setPrior] = useState<Run>() // 다시 평가하기 전의 추천
  const [failed, setFailed] = useState(false)
  const [hidden, setHidden] = useState<Gone>() // 볼 수 없게 된 품목
  const [busy, setBusy] = useState(true)
  const [tries, setTries] = useState(0)
  const [selected, setSelected] = useState<number[]>([])
  const [pending, setPending] = useState<Pending[]>([]) // 아직 저장하지 못한 것. 누른 순서대로임
  const [refused, setRefused] = useState<string[]>([])
  const [shown, setShown] = useState<{ run: Run; vendor: Vendor }>() // 근거를 보는 업체. 표가 바뀌어도 누른 때의 결과를 보여 줌
  const [mail, setMail] = useState<{ vendorId: number; name: string; draftId: string; what?: string }>() // 메일을 보는 업체
  const [replies, setReplies] = useState<{ rfqId: string; rfqVendorId: string; name: string; quoteId?: string }>() // 회신을 보는 업체
  const [comparing, setComparing] = useState(false)
  const [transferId, setTransferId] = useState<string>() // 결과를 보는 ERP 전송
  const [extending, setExtending] = useState(false)
  const [asked, setAsked] = useState<string>() // 방금 재문의 초안을 만든 업체
  const [found, setFound] = useState<{ evalRunId: string; before: number }>() // 방금 끝난 추가 후보 찾기
  const [fresh, setFresh] = useState<string>() // 방금 끝까지 한 일. 근거 조사나 재추천
  const [rfq, setRfq] = useState<Rfq | null>() // 없으면 아직 조회하지 못함, null이면 만든 견적요청이 없음
  const [rfqFailed, setRfqFailed] = useState(false)
  const [rfqBusy, setRfqBusy] = useState(true)
  const [closed, setClosed] = useState<string>() // ERP에서 삭제돼 끝난 품목의 사유와 시각
  const [holding, setHolding] = useState<{ on: boolean }>() // 담당자가 보류한 품목인지. 읽을 때마다 새 값
  const held = holding?.on
  const [drafted, setDrafted] = useState<{ vendorIds: number[]; seen?: true }>() // 방금 초안을 만든 업체. 그 뒤의 상태를 읽었으면 seen
  const edits = useRef(0) // 고르거나 재확인하기 전에 시작한 조회가 옛 값으로 되돌리지 않게 함
  const answered = useRef<string[]>([]) // 답변을 마친 업체. 저장하기 전에 시작한 조회가 옛 값으로 되돌리지 않게 함
  const aimed = useRef<Aim>(undefined) // 이미 연 알림
  const box = useRef<HTMLDivElement>(null)
  const inside = useRef(false) // 다시 읽은 결과나 실패를 그리기 전에 초점이 카드 안에 있었음
  const path = `/purchase-request-lines/${encodeURIComponent(lineId)}`

  useEffect(() => {
    const stop = new AbortController()
    let before = 0
    let known = 0
    setBusy(true)
    setRfqBusy(true)
    const ready = Promise.resolve(queues.get(lineId))
    const onError = (show: (failed: boolean) => void) => (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      inside.current = !!box.current?.contains(document.activeElement)
      show(true)
    }
    void ready.then(() => {
      before = edits.current
      return api<{ runs: Run[]; selectedVendorIds: number[] }>('GET', `${path}/recommendation`, { signal: stop.signal })
    }).then(
      ({ runs, selectedVendorIds }) => {
        inside.current = !!box.current?.contains(document.activeElement)
        const old = edits.current !== before // 조회하는 동안 고르거나 재확인함
        setRun((now) => {
          const next = shownOf(runs, now ?? seen.get(lineId))
          return next && next.evalRunId === now?.evalRunId ? { ...next, fallbackAckAt: next.fallbackAckAt ?? now.fallbackAckAt } : next
        })
        setPrior(runs[0] && renewed(runs[0]) ? runs[1] : undefined)
        if (!old) setSelected(selectedVendorIds)
        setFailed(false)
        setHidden(undefined)
      },
      (e: ApiError) => {
        if (stop.signal.aborted) return
        const gone = goneOf(e, '이 업무를')
        setHidden(gone)
        if (!gone) return onError(setFailed)(e)
        if (box.current?.contains(document.activeElement)) box.current.focus({ preventScroll: true }) // 곧 누른 칸이 사라짐
        setRun(undefined)
        setRfq(undefined)
      },
    ).then(() => { if (!stop.signal.aborted) setBusy(false) })
    // U-022. 추천과 따로 늦거나 실패해도 표는 쓸 수 있게 함
    void ready.then(() => {
      known = answered.current.length
      return api<{ rfq: Rfq | null; onHold?: boolean; closedReason?: string; closedAt?: string }>('GET', path, { signal: AbortSignal.any([stop.signal, AbortSignal.timeout(10_000)]) })
    }).then(
      ({ rfq, onHold = false, ...line }) => {
        inside.current = !!box.current?.contains(document.activeElement)
        setClosed(closedOf(line))
        setHolding({ on: onHold && !line.closedReason })
        setRfq(answered.current.slice(known).reduce(repliedTo, rfq))
        setRfqFailed(false)
      },
      onError(setRfqFailed),
    ).then(() => {
      if (stop.signal.aborted) return
      setRfqBusy(false)
      setDrafted((d) => d && { ...d, seen: true })
    })
    return () => stop.abort()
  }, [lineId, changes, tries])
  useEffect(() => { if (tries) onReread() }, [tries])
  useEffect(() => { if (run?.status === 'DONE') seen.set(lineId, run) }, [run])
  // 다시 읽은 뒤 초점이 있던 버튼이나 칸이 사라졌으면 카드로 옮김. 무엇이 바뀌어 사라졌는지 가리지 않게 그릴 때마다 봄
  useLayoutEffect(() => {
    if (inside.current && document.activeElement === document.body) box.current!.focus({ preventScroll: true })
    inside.current = false
  })

  // 알림이 가리키는 견적이나 ERP 전송을 엶. 견적은 업체를 알아야 해 견적요청을 읽을 때까지 기다림
  useEffect(() => {
    if (!aim || aimed.current === aim || busy || rfqBusy || hidden) return
    const vendor = 'quoteId' in aim ? rfq?.vendors.find((v) => v.rfqVendorId === aim.rfqVendorId) : undefined
    if ('quoteId' in aim && !vendor) return
    aimed.current = aim
    if (document.querySelector('dialog[open]')) return // 기다리는 사이 연 창과 거기 쓰던 값을 그대로 둠
    if ('draftId' in aim) setTransferId(aim.draftId)
    else setReplies({ rfqId: rfq!.rfqId, rfqVendorId: aim.rfqVendorId, name: vendor!.vendorName ?? '업체명 없음', quoteId: aim.quoteId })
  }, [aim, busy, rfqBusy, hidden, rfq])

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
        if (['LINE_CLOSED', 'NOT_FOUND'].includes((e as ApiError).code) && box.current?.contains(document.activeElement)) box.current.focus({ preventScroll: true }) // 곧 고르는 칸이 사라짐
        setTries((n) => n + 1) // 응답만 못 받았을 수 있어 저장된 값을 다시 읽음
      } finally {
        edits.current++
        setPending((p) => p.slice(1))
      }
    }))
  }

  // U-046
  const choose = (v: Target, on: boolean) => save({ vendorId: v.vendorId, on }, `${nameOf(v)}: `, async (signal) => {
    const { selectedVendorIds } = await api<{ selectedVendorIds: number[] }>('POST', `${path}/rfq-target-choices`, { body: { vendorId: v.vendorId, action: on ? 'SELECTED' : 'REMOVED', evalCandidateId: v.evalCandidateId }, signal })
    setSelected(selectedVendorIds)
    if (!on && sent.some((x) => x.vendorId === v.vendorId)) reload() // 초안도 함께 닫힘
    if (on && !selectedVendorIds.includes(v.vendorId)) setRefused((r) => [...r, `${nameOf(v)}: 이미 견적요청 초안이 있는 업체예요.`]) // 선택 목록에는 초안을 만들기 전인 업체만 옴
  })

  // U-141
  const acknowledge = ({ evalRunId }: Run) => save({}, '', async (signal) => {
    const { fallbackAckAt } = await api<{ fallbackAckAt: string }>('POST', `/eval-runs/${encodeURIComponent(evalRunId)}/fallback-review/acknowledge`, { body: {}, signal })
    setRun((now) => now?.evalRunId === evalRunId ? { ...now, fallbackAckAt } : now)
  })

  const isHeld = async () => {
    const { onHold, closedReason } = await api<{ onHold?: boolean; closedReason?: string }>('GET', path, { signal: AbortSignal.timeout(10_000) })
    return !!onHold && !closedReason
  }
  const hasDraft = async (kind: string, ids: (number | string)[]) => written((await api<{ rfq: Rfq | null }>('GET', path, { signal: AbortSignal.timeout(10_000) })).rfq, kind, ids)
  const reload = () => {
    setBusy(true) // 다시 읽기 전에 결과를 말하지 않음
    setRfqBusy(true)
    setTries((n) => n + 1)
  }
  // 저장된 것을 이미 알아 표를 다시 읽지 않음
  const markReplied = (rfqVendorId: string) => {
    answered.current.push(rfqVendorId)
    setRfq((now) => now && repliedTo(now, rfqVendorId))
  }
  // U-043
  const more = useTask<{ evalRunId: string; before: number }>(`${path}/recommendation/next-page`, {
    unsure: '추가 후보를 다 찾았는지 확인하지 못했어요.',
    halted: '추가 후보 찾기가 중간에 멈췄어요. 지금까지 추천한 업체는 그대로예요.',
    refusedOf: findingOf,
    onEnd: (done) => { setFound(done); reload() },
    onSignedOut, isHeld,
    early: true, // 접수할 때 다음 업체가 정해짐
    hasResult: async ({ evalRunId, before }) => {
      const { runs } = await api<{ runs: Run[] }>('GET', `${path}/recommendation`, { signal: AbortSignal.timeout(10_000) })
      const now = runs.find((r) => r.evalRunId === evalRunId)
      return !now || !now.hasMore || now.vendors.length > before
    },
  })
  // U-045
  const dig = useTask<true>(`${path}/evidence-requests`, {
    unsure: '조사를 마쳤는지 확인하지 못했어요.',
    halted: WORK[DIG].halted,
    refusedOf: digRefusedOf,
    onEnd: (done) => { setFresh(done && DIG); reload() },
    onSignedOut, isHeld,
  })
  // U-044
  const rerunPath = `${path}/recommendation/rerun`
  const rerun = useTask<true>(rerunPath, {
    unsure: '다시 추천했는지 확인하지 못했어요.',
    halted: WORK[RERUN].halted,
    refusedOf: rerunRefusedOf,
    onEnd: (done) => { setFresh(done && RERUN); reload() },
    onSignedOut, isHeld,
  })
  // U-050
  const draft = useTask<number[]>(`${path}/rfqs`, {
    unsure: '초안을 다 만들었는지 확인하지 못했어요.',
    halted: '초안을 끝까지 만들지 못했어요. 업체별 상태를 확인해 주세요.',
    refusedOf: rejectedOf,
    onEnd: (vendorIds) => {
      if (vendorIds) forget(lineId)
      setDrafted(vendorIds && { vendorIds })
      reload()
    },
    onSignedOut, isHeld,
    hasResult: (vendorIds) => hasDraft('RFQ_MAIL', vendorIds),
  })
  // U-074
  const reinquiry = useTask<string>(`${path}/reinquiries`, {
    unsure: '재문의 메일 초안을 다 썼는지 확인하지 못했어요.',
    halted: '재문의 메일 초안을 끝까지 쓰지 못했어요. 다시 만들어 주세요.',
    refusedOf: reinquiryRefusedOf,
    onEnd: (done) => { setAsked(done); reload() },
    onSignedOut, isHeld,
    hasResult: (rfqVendorId) => hasDraft('REINQUIRY_MAIL', [rfqVendorId]),
  })
  const tasks = [more, dig, rerun, draft, reinquiry]
  const paused = tasks.some((t) => t.stuck?.paused)
  useEffect(() => { if (paused) reload() }, [paused]) // 다른 곳에서 보류했으면 아직 모름
  useEffect(() => { for (const t of tasks) if (t.stuck?.taken || (t.stuck?.paused && holding?.on === false)) t.recheck() }, [holding]) // 재개했거나, 이어받은 작업의 결과가 표에 나왔을 수 있음
  const begin = () => {
    onStay()
    box.current?.focus({ preventScroll: true }) // 누른 버튼이 사라짐. 마감 결정을 저장하는 동안 다른 대화로 갔으면 카드가 없음
  }
  const findMore = ({ evalRunId, vendors }: Run) => {
    begin()
    setFound(undefined)
    setFresh(undefined)
    more.start({ evalRunId }, { evalRunId, before: vendors.length })
  }
  const digMore = (targets: { vendorId: number; metaCodes: string[] }[]) => {
    begin()
    setFound(undefined)
    setFresh(undefined)
    more.recheck() // 앞서 실패한 안내를 지움
    rerun.recheck()
    dig.start({ targets }, true)
  }
  const recommendAgain = (body: unknown) => {
    begin()
    setFound(undefined)
    setFresh(undefined)
    more.recheck()
    if (dig.stuck?.text !== DIG_LIMIT) dig.recheck() // 다시 추천해도 조사 횟수는 돌아오지 않음
    rerun.start(body, true)
  }
  const recheck = () => {
    begin()
    setFound(undefined)
    setFresh(undefined)
    setDrafted(undefined) // 다시 읽은 뒤에는 서버가 알려 준 상태를 따름
    more.recheck()
    dig.recheck()
    rerun.recheck()
    draft.recheck()
    reinquiry.recheck()
    setTries((n) => n + 1)
  }

  const onTrack = ({ stuck }: { stuck?: Stuck }) => !stuck || (held && stuck.paused) // 진행 중이거나 보류해서 기다림
  const added = found && run?.evalRunId === found.evalRunId ? run.vendors.length - found.before : undefined
  const late = added === 0 && !!run?.hasMore && !failed && !busy
  const sent = underway(rfq)
  const drafting = draft.task?.about ?? (drafted && !drafted.seen ? drafted.vendorIds : []) // 결과를 읽을 때까지 만드는 중으로 봄
  const made = drafted?.seen && !rfqFailed ? sent.filter((v) => drafted.vendorIds.includes(v.vendorId)) : undefined
  const waiting = made?.filter((v) => v.removable).length // 그사이 보낸 업체는 뺌
  const unseen = made?.length === 0 // 초안을 만들었는데 조회 결과가 늦음
  const chosen = selected.filter((id) => !drafting.includes(id) && !sent.some((v) => v.vendorId === id)) // 아직 초안을 요청하지 않은 업체
  const pickable = !!run && choosable(run) && !readOnly && !closed
  const working = dig.task ? DIG : rerun.task ? RERUN : run?.next?.stopped === false ? run.next.by : undefined
  const asking = dig.task ?? rerun.task // 이 화면에서 요청해 확인하는 중
  const canFind = !!run && choosable(run) && run.hasMore && !readOnly && !closed && !working && !more.task && !more.stuck?.recheck && !late
  const doing = working === DIG ? dig : rerun // 다른 화면에서 요청한 일이라 거절됐으면 그 일도 함께 알림
  const canDig = !!run && diggable(run) && !readOnly && !closed && !working && !more.task && dig.stuck?.text !== DIG_LIMIT
  const canRerun = !!run && rerunnable(run) && !readOnly && !closed && !working && !more.task && !failed // 다시 추천한 결과를 못 읽었으면 같은 조건을 또 보내지 않게 함
  const blocked = !!run && needsAck(run)
  const missing = (id: number) => !run?.vendors.some((v) => v.vendorId === id) // 다시 추천한 뒤 표에서 사라진 업체
  const elsewhere = chosen.filter(missing).map((vendorId) => ({ vendorId, vendorName: rfq?.vendors.find((v) => v.vendorId === vendorId)?.vendorName ?? null }))
  const gone = sent.filter((v) => missing(v.vendorId))
  const replyLink = (v: (typeof sent)[number]) => v.mailed && <> <button type="button" className="link" aria-label={`${v.name} 회신 보기`} aria-haspopup="dialog" onClick={() => { setAsked(undefined); setReplies({ rfqId: rfq!.rfqId, rfqVendorId: v.rfqVendorId, name: v.name }) }}>회신 보기</button></>
  const mailLink = ({ vendorId, name, draftId }: (typeof sent)[number]) => draftId && <> <button type="button" className="link" aria-label={`${name} 메일 보기`} aria-haspopup="dialog" onClick={() => setMail({ vendorId, name, draftId })}>메일 보기</button></>
  const askLink = ({ vendorId, name, followUps }: (typeof sent)[number]) => followUps.map((f) => <span key={f.what}> <button type="button" className="link" aria-label={`${name} ${f.what} 메일 보기`} aria-haspopup="dialog" onClick={() => setMail({ vendorId, name, draftId: f.draftId, what: f.what })}>{f.what} 메일 보기</button></span>)
  const outcome = run === undefined ? undefined : stateOf(run ?? undefined, held)
  const state = (closed && outcome?.wait) || (asking && run && broken(run)) ? undefined : outcome // 끝난 업무에는 더 기다릴 추천이 없고, 다시 요청하면 앞 실패는 알리지 않음
  const excluded = run && excludedOf(run)
  return (
    <div className="recommend" ref={box} tabIndex={-1} role="group" aria-label="추천 업체">
      <p><b>추천 업체</b>{!!run?.vendors.length && <span> {run.vendors.length}곳</span>}
        {onDetail && !hidden && <> <button type="button" className="link" aria-haspopup="dialog" onClick={onDetail}>구매요청 상세</button></>}
      </p>
      <div role="status">
        {hidden && <p className="err">{hidden.text}</p>}
        {run === undefined && !failed && !hidden && <p className="note">추천 결과를 불러오고 있어요.</p>}
        {failed && !hidden && <p className="err">{run === undefined ? '추천 결과를 불러오지 못했어요.' : '최신 추천 결과를 불러오지 못했어요.'}</p>}
        {closed && !hidden && <p>{closed}</p>}
        {state && <p>{state.text}</p>}
        {run?.criteria.filter((c) => c.isAmbiguous && c.text).map((c) => <p key={c.criterionKey}>“{c.text}”: 이 조건은 모든 업체에서 판단하지 못했어요.{!readOnly && !closed && ' 더 구체적으로 써 주세요.'}</p>)}
      </div>
      {!!run?.vendors.length && (
        <div className="tbl-wrap">
          <table>
            <thead><tr>{pickable && <th><span className="sr">견적요청 대상</span></th>}<th>업체</th><th>스펙</th><th>조건</th><th>추천 이유</th></tr></thead>
            <tbody>
              {run.vendors.map((v) => {
                const [spec, judged] = [specOf(v), judgedOf(v)]
                const going = sent.find((x) => x.vendorId === v.vendorId)
                const locked = !!going || drafting.includes(v.vendorId)
                const checked = locked || (pending.findLast((p) => p.vendorId === v.vendorId)?.on ?? selected.includes(v.vendorId))
                return (
                  <tr key={v.vendorId}>
                    {pickable && (
                      <td><label className="pick"><input type="checkbox" aria-label={`${nameOf(v)} 견적요청 대상`} checked={checked} disabled={locked || (blocked && !checked)} onChange={(e) => {
                        if (blocked) box.current!.focus({ preventScroll: true }) // 해제하면 잠겨서 초점을 잃음
                        choose(v, e.target.checked)
                      }} /></label></td>
                    )}
                    <th scope="row">{v.rank !== null && <span className="rank">{v.rank}위</span>}{nameOf(v)}<span>{v.isExistingSupplier ? '기존 거래처' : '신규 업체'}{v.erpTradingStatus === 'UNREGISTERED' && ' · ERP 미등록'}</span>{going && <span className="going">{going.text}{mailLink(going)}{replyLink(going)}{askLink(going)}</span>}</th>
                    <td>{spec.text}{spec.sub && <span>{spec.sub}</span>}</td>
                    <td>{judged.text}{judged.sub && <span>{judged.sub}</span>}</td>
                    <td className="why">{v.reason} <button type="button" className="link" aria-label={`${nameOf(v)} 근거 보기`} aria-haspopup="dialog" onClick={() => setShown({ run, vendor: v })}>근거 보기</button></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {pickable && (
        <div role="status">
          <p>{pending.length ? '저장하고 있어요.' : chosen.length ? `${chosen.length}곳 골랐어요. 메일은 아직 보내지 않았어요.` : drafting.length || usedUp(run, sent) ? '' : sent.length ? '더 요청할 업체가 있으면 골라 주세요.' : '견적을 요청할 업체를 골라 주세요.'}</p>
          {refused.map((text, i) => <p className="err" key={i}>{text}</p>)}
        </div>
      )}
      {pickable && elsewhere.map((v) => (
        <p className="note" key={v.vendorId}>표에 없는 업체도 골라져 있어요: {nameOf(v)} <button type="button" className="link" aria-label={`${nameOf(v)} 대상에서 빼기`} disabled={!!pending.length} onClick={() => {
          box.current!.focus({ preventScroll: true }) // 빼면 버튼이 사라짐
          choose(v, false)
        }}>대상에서 빼기</button></p>
      ))}
      {!!run && gone.length > 0 && <p className="note">표에 없는 견적요청 업체: {gone.map((v, i) => <span key={v.vendorId}>{i > 0 && ', '}{v.name} {v.text}{mailLink(v)}{replyLink(v)}{askLink(v)}</span>)}</p>}
      {sent.some((v) => v.replied) && <button type="button" className="btn btn-sec" aria-haspopup="dialog" onClick={() => setComparing(true)}>견적 비교하기</button>}
      {!readOnly && !closed && !!extendable(rfq).length && <button type="button" className="btn btn-sec" aria-haspopup="dialog" onClick={() => setExtending(true)}>{extendable(rfq).some((v) => v.overdue) ? '회신 마감 처리하기' : '회신 기한 늘리기'}</button>}
      {/* 삭제로 끝난 업무는 대화가 읽기 전용이 되지만 통지 메일은 보낼 수 있음 */}
      {closed && rfq && !!noticesOf(rfq).length && <NoticeSection empNo={empNo} rfq={rfq} busy={rfqBusy} onOpen={(m) => setMail({ ...m, what: '통지' })} onChanged={reload} onSignedOut={onSignedOut} />}
      {pickable && !blocked && !!chosen.length && !drafting.length && !unseen && !rfqFailed && rfq !== undefined && (
        <RfqForm lineId={lineId} rfq={rfq} vendorIds={chosen} locked={busy || rfqBusy || !!pending.length} onSubmit={(body) => { begin(); setDrafted(undefined); draft.start(body, chosen) }} />
      )}
      <div role="status">
        {!!drafting.length && onTrack(draft) && !hidden && <p>{held ? `보류 중이에요. 재개하면 ${drafting.length}곳의 견적요청 메일 초안을 만들어요.` : `${drafting.length}곳의 견적요청 메일 초안을 만들고 있어요.`}</p>}
        {rfq === undefined && !rfqFailed && pickable && !!chosen.length && <p className="note">견적요청 상태를 불러오고 있어요.</p>}
        {!!waiting && <p>{waiting}곳의 메일 초안을 만들었어요. 승인하기 전에는 메일이 나가지 않아요.</p>}
        {unseen && !hidden && <p>만든 초안이 아직 표에 나오지 않았어요.</p>}
        {draft.stuck && !onTrack(draft) && !hidden && <p className="err">{draft.stuck.text}</p>}
        {reinquiry.stuck && !hidden && <p className={reinquiry.stuck.paused ? undefined : 'err'}>{sent.find((v) => v.rfqVendorId === reinquiry.stuck!.about)?.name ?? '업체'}: {reinquiry.stuck.text}</p>}
        {rfqFailed && !hidden && <p className="err">견적요청 상태를 불러오지 못했어요.{pickable && !!chosen.length && ' 확인한 뒤에 초안을 만들 수 있어요.'}</p>}
      </div>
      {run?.isFallbackModel && !!run.vendors.length && <p className="note">대체 모델이 만든 결과예요. {blocked ? pickable ? '추천 이유를 확인한 뒤 업체를 고를 수 있어요.' : '아직 담당자가 추천 이유를 확인하지 않았어요.' : '담당자가 추천 이유를 확인했어요.'}</p>}
      {pickable && blocked && <button type="button" className="btn btn-sec" disabled={!!pending.length} onClick={() => { acknowledge(run); box.current!.focus({ preventScroll: true }) }}>추천 이유를 확인했어요</button>}
      {excluded && <p className="note">제외한 업체: {excluded}</p>}
      <div role="status">
        {more.task && onTrack(more) && !state && !hidden && <p>{held ? '보류 중이에요. 재개하면 추가 후보를 이어서 찾아요.' : '추가 후보를 찾고 있어요.'} 지금까지 추천한 업체는 그대로 있어요.</p>}
        {!!added && added > 0 && <p>{added}곳을 더 찾았어요.</p>}
        {late && <p>찾은 업체가 아직 표에 나오지 않았어요.</p>}
        {more.stuck && !onTrack(more) && !hidden && <p className="err">{more.stuck.text}</p>}
        {working && (onTrack(doing) || doing.stuck?.refused) && !state?.wait && !hidden && <p>{WORK[working][held ? 'held' : 'running']}{run?.status === 'DONE' && !broken(run) && ' 지금 추천 결과는 그대로 있어요.'}</p>}
        {dig.task && dig.callsLeft !== undefined && !hidden && <p className="note">조사를 요청할 때 남은 횟수는 {dig.callsLeft}번이에요.</p>}
        {rerun.task && rerun.callsLeft === 0 && !hidden && <p className="note">조사 횟수를 모두 써서 지금까지 확인한 근거로만 다시 추천해요.</p>}
        {fresh && run?.trigger === fresh && renewed(run) && !busy && !failed && <p>{WORK[fresh].done}</p>}
        {run?.next?.stopped && !asking && !hidden && <p>{WORK[run.next.by].halted} 앞에서 추천한 결과를 보여 드려요.</p>}
        {[{ by: DIG, job: dig }, { by: RERUN, job: rerun }].map(({ by, job: { stuck } }) => stuck && !(held && stuck.paused) && !hidden && (stuck.text !== WORK[by].halted || working === by) && <p className="err" key={by}>{stuck.text}</p>)}
      </div>
      {run?.status === 'DONE' && !!run.vendors.length && !run.hasMore && <p className="note">같은 조건에서 더 추천할 업체는 없어요.</p>}
      {canFind && <button type="button" className="btn btn-sec" disabled={busy} onClick={() => findMore(run)}>추가 후보 찾기</button>}
      {canDig && <>
        <p className="note">{DIG_NOTE}</p>
        <button type="button" className="btn btn-sec" disabled={busy} onClick={() => digMore([])}>확인 안 된 조건 모두 조사하기</button>
      </>}
      {prior && run && renewed(run) && <RunCompare key={`${run.evalRunId} 비교`} before={prior} now={run} chosen={[...selected, ...sent.map((v) => v.vendorId)]} onStay={onStay} />}
      {run?.criteria.some((c) => c.text) && <ConditionSection key={`${run.evalRunId} ${broken(run)}`} /* 실패하면 조건이 등록 때로 돌아가 쓰던 글을 다시 읽음 */ empNo={empNo} target={rerunPath} run={run} busy={busy} onStay={onStay} onSubmit={canRerun ? recommendAgain : undefined} />}
      {/* 누른 뒤 버튼이 사라져도 초점이 카드에 남고, 표가 길어도 위부터 보이게 함 */}
      {(hidden ? hidden.again : failed || state?.wait || more.stuck?.recheck || dig.stuck?.recheck || rerun.stuck?.recheck || (working && !asking) || late || draft.stuck?.recheck || reinquiry.stuck?.recheck || unseen || rfqFailed) && <button type="button" className="btn btn-sec" disabled={busy} onClick={recheck}>다시 확인</button>}
      {mail && <MailPanel {...mail} empNo={empNo} readOnly={readOnly && mail.what !== '통지'} closed={mail.what === '통지' ? undefined : closed} onSent={reload} onRemove={pickable && !pending.length && sent.some((v) => v.vendorId === mail.vendorId && v.removable) ? () => {
        box.current!.focus({ preventScroll: true }) // 곧 메일 보기 버튼이 사라짐
        setDrafted((d) => { // 뺀 업체만 늦게 나오는 초안으로 보지 않음
          const vendorIds = d?.vendorIds.filter((id) => id !== mail.vendorId)
          return d && vendorIds?.length ? { ...d, vendorIds } : undefined
        })
        choose({ vendorId: mail.vendorId, vendorName: mail.name }, false)
      } : undefined} onClose={() => {
        setMail(undefined)
        if (!document.activeElement?.matches('.recommend .link')) box.current!.focus({ preventScroll: true })
      }} onSignedOut={onSignedOut} />}
      {replies && <ReplyPanel {...replies} empNo={empNo} reinquiry={{ ...reinquiry, recheck: () => { reinquiry.recheck(); reload() }, held, made: asked, unsent: sent.some((v) => v.rfqVendorId === replies.rfqVendorId && v.followUps.some((f) => f.what === '재문의' && f.unsent)) }} needsReply={sent.some((v) => v.rfqVendorId === replies.rfqVendorId && v.needsReply)} unsure={sent.some((v) => v.rfqVendorId === replies.rfqVendorId && v.unsure)} readOnly={readOnly} closed={!!closed} onAnswered={() => markReplied(replies.rfqVendorId)} onLinked={reload} onClose={() => {
        setReplies(undefined)
        reload() // 그사이 온 회신과 견적이 표에도 나오게 함
        if (!document.activeElement?.matches('.recommend .link')) box.current!.focus({ preventScroll: true })
      }} onSignedOut={onSignedOut} />}
      {comparing && <ComparePanel empNo={empNo} lineId={lineId} frozen={readOnly || !!closed} onGone={reload} onClose={() => {
        setComparing(false)
        reload()
        if (!document.activeElement?.matches('.recommend .btn')) box.current!.focus({ preventScroll: true })
      }} onSignedOut={onSignedOut} />}
      {transferId && <TransferPanel lineId={lineId} draftId={transferId} held={!!held} onClose={() => {
        setTransferId(undefined)
        reload()
        if (document.activeElement === document.body) box.current!.focus({ preventScroll: true }) // 읽기 전용 대화에는 돌아갈 입력창이 없음
      }} onSignedOut={onSignedOut} />}
      {extending && rfq && <ExtendPanel empNo={empNo} rfq={rfq} frozen={readOnly || !!closed} busy={rfqBusy} onChanged={reload} onSearchMore={canFind ? () => findMore(run) : undefined} onClose={() => {
        setExtending(false)
        if (!document.activeElement?.matches('.recommend .btn')) box.current!.focus({ preventScroll: true })
      }} onSignedOut={onSignedOut} />}
      {shown && <EvidencePanel lineId={lineId} {...shown} busy={busy} onDig={canDig ? (metaCodes) => digMore([{ vendorId: shown.vendor.vendorId, metaCodes }]) : undefined} onGone={reload} onClose={() => {
        setShown(undefined)
        if (!document.activeElement?.matches('.why .link')) box.current!.focus({ preventScroll: true }) // 보는 동안 표가 바뀌어 누른 버튼이 사라짐
      }} onSignedOut={onSignedOut} />}
    </div>
  )
}
