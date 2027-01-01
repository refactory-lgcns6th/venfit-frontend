import { useEffect, useId, useRef, useState } from 'react'
import { apiPart, ApiError, goneOf, requestIdOf, type Gone, type Me } from './api'
import { recordOf } from './audit'
import { alertTargets, endedOf, readHolds, type HoldAction, type HoldDetail } from './hold'
import { HoldCard, type HoldResult } from './HoldCard'
import { receivedOf } from './reply'
import { lineProgress } from './stages'

type Props = {
  me: Me
  source: { requestId: string; alertLineIds?: readonly string[] } | { prNo: string; lineId: string }
  changes: number
  locked: boolean
  saving: boolean
  onSaving: (on: boolean, refresh?: boolean) => void
  onClose: () => void
  onSignedOut: () => void
}

type Detail = { requestId: string; pr: HoldDetail; partial: boolean; holds: Awaited<ReturnType<typeof readHolds>> }

export function HoldPanel({ me, source, changes, locked, saving, onSaving, onClose, onSignedOut }: Props) {
  const box = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const id = useId()
  const [detail, setDetail] = useState<Detail>()
  const [error, setError] = useState<Gone>()
  const [tries, setTries] = useState(0)
  const [action, setAction] = useState<HoldAction>()
  const [done, setDone] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [loading, setLoading] = useState(true)
  const waitingForResult = saving || uncertain
  const alert = detail && 'requestId' in source && source.requestId === detail.requestId && source.alertLineIds
    ? alertTargets(detail.pr.lines, source.alertLineIds)
    : undefined

  useEffect(() => { box.current!.showModal() }, [])
  useEffect(() => {
    // 다른 탭에서 먼저 갱신해도 재개 응답과 재시도 키를 가진 카드를 유지함.
    if (waitingForResult) return
    const stop = new AbortController()
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(15_000)])
    setLoading(true)
    setError(undefined)
    const load = async () => {
      const requestId = 'requestId' in source ? source.requestId : await requestIdOf(source.prNo, signal)
      const { data: pr, partial } = await apiPart<HoldDetail>(`/purchase-requests/${encodeURIComponent(requestId)}`, { signal })
      if (!pr.lines?.length || pr.lines.some((line) => typeof line.onHold !== 'boolean') ||
        'lineId' in source && !pr.lines.some((line) => line.purchaseRequestLineId === source.lineId)) {
        throw new ApiError('NOT_FOUND', '')
      }
      const holds = await readHolds(requestId, pr, signal)
      return { requestId, pr, partial, holds }
    }
    load().then((next) => {
      if (stop.signal.aborted) return
      setDetail(next)
      setLoading(false)
    }, (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      setDetail(undefined)
      setAction(undefined)
      setDone(false)
      setError(e.code === 'ERP_FORBIDDEN' ? { text: 'ERP에서 이 구매요청을 볼 권한이 없어요.' } :
        goneOf(e, '구매요청을') ?? { text: '구매요청과 보류 기록을 확인하지 못했어요. 다시 불러와 주세요.', again: true })
      setLoading(false)
    })
    return () => stop.abort()
  }, [source, changes, tries, waitingForResult])

  const select = (next?: HoldAction) => {
    body.current!.focus({ preventScroll: true })
    if (uncertain) onSaving(false)
    setUncertain(false)
    setAction(next)
    setDone(false)
  }
  // 응답이 유실되면 같은 카드에서 같은 키로 결과를 다시 확인할 수 있게 둠.
  const cardSaving = (on: boolean, result?: HoldResult) => {
    setUncertain(result === 'retry')
    if (result === 'denied') {
      setDetail(undefined)
      setAction(undefined)
    }
    if (result === 'done') setDone(true)
    onSaving(on, result !== 'retry')
  }
  const showScope = (target: string, name: string, line?: HoldDetail['lines'][number]) => {
    const { pr, holds, requestId } = detail!
    const scope = line ? 'LINE' : 'PR'
    const ended = line ? endedOf(scope, line) || (line.closedAt && '종료된 품목이에요.') : endedOf(scope, pr) ||
      (pr.lines.every((l) => l.closedAt || l.closedReason) && '진행할 품목이 없어요.')
    const record = holds.get(target)
    const info = record && recordOf(record, new Map(), me)
    const whole = line && holds.has(requestId)
    const type = record ? 'RESUME' : 'HOLD'
    const verb = record ? '재개' : '보류'
    const selected = action?.target === target
    const stale = selected && !done && (action.type !== type || ended || whole && !record)
    return (
      <section className="hold-scope" key={target}>
        <h3>{name}{line && alert?.targets.has(target) && ' · 알림 대상'}</h3>
        {ended ? <p>{ended}</p> : <>
          {line && <p>{lineProgress(line)}</p>}
          {(record || !whole) && <p>{record ? line ? '개별 보류 중' : '전체 보류 중' : line ? '보류 없음' : '전체 보류 없음'}</p>}
          {record && info && <>
            <p className="note">{info.who} · {receivedOf(record.createdAt)}</p>
            <p>{record.detail?.reason ? `사유: ${record.detail.reason}` : '보류 사유를 확인할 수 없어요.'}</p>
          </>}
          {whole && <p>구매요청 전체가 보류 중이에요. 전체를 재개해야 진행돼요.</p>}
        </>}
        {selected ? <>
          {stale ? <p>보류 상태가 바뀌었어요. 다시 선택해 주세요.</p> :
            <HoldCard empNo={me.empNo} action={action} stale={false} locked={locked || loading} onSaving={cardSaving} inDetail onSignedOut={onSignedOut} />}
          <button type="button" className="btn btn-sec" disabled={locked || loading} onClick={() => select()}>{done || stale ? '확인' : '취소'}</button>
        </> : !ended && (!whole || record) &&
          <button type="button" className="btn btn-sec" disabled={locked || loading || !!action} aria-label={`${name} ${verb}`} onClick={() => select({ type, target, scope })}>{verb}하기</button>}
      </section>
    )
  }

  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={() => { if (uncertain) onSaving(false); onClose() }} onCancel={(e) => { if (saving) e.preventDefault() }}>
      <header>
        <h2 id={id}>구매요청 상세</h2>
        <button type="button" className="btn btn-sec" disabled={saving} onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        <div role="status">
          {loading && <p>구매요청과 보류 기록을 확인하고 있어요.</p>}
          {error && <p className="err">{error.text}</p>}
        </div>
        {error?.again && <button type="button" className="btn btn-sec" disabled={loading} onClick={() => setTries((n) => n + 1)}>다시 불러오기</button>}
        {detail && <>
          <b>{detail.pr.erpPrNo}</b>
          {detail.partial && (
            <p role="status">ERP에서 최신 정보를 확인하지 못했어요. 저장된 내용을 표시해요.
              {detail.pr.asOf && ` · ${receivedOf(detail.pr.asOf)} 기준`}</p>
          )}
          {!!alert?.missing && <p role="status">알림에 포함된 품목 {alert.missing}개의 정보를 확인하지 못했어요.</p>}
          {(detail.partial || !!alert?.missing) && (
            <button type="button" className="btn btn-sec" disabled={loading || waitingForResult || !!action}
              onClick={() => { body.current!.focus(); setTries((n) => n + 1) }}>다시 불러오기</button>
          )}
          {showScope(detail.requestId, '구매요청 전체')}
          {detail.pr.lines.map((line) => showScope(line.purchaseRequestLineId, `${line.lineNo}행 · ${line.itemName}`, line))}
        </>}
      </div>
    </dialog>
  )
}
