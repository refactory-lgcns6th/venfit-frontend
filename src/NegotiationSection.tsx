import { useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { api, type ApiError } from './api'
import { reasonFrom, type Hold } from './hold'
import type { Mail } from './mail'
import { rejectedOf, vendorsOf, type Sync, type Vendor } from './nego'
import type { Rfq } from './rfq'
import { useTask } from './useTask'

const HALTED = 'AI가 목표를 제안하지 못했어요. 협상 목표에서 직접 넣을 수 있어요.'

type Props = {
  lineId: string
  comparisonId: string
  ready: string[] // 유효한 견적이 있는 업체
  locked: boolean
  waiting: boolean // 비교표를 다시 계산하는 중
  changes: number // 협상 상태가 바뀌었을 수 있을 때마다 늘어남
  vendors?: Vendor[]
  sync: Sync
  hold?: Hold // 보류 중이면 있음
  onHeld: Dispatch<SetStateAction<Hold | undefined>>
  onSync: (sync: Sync) => void
  onVendors: Dispatch<SetStateAction<Vendor[] | undefined>>
  onOpen: (rfqVendorId: string) => void
  onChanged: () => void
  onSignedOut: () => void
}

// 협상할 업체를 골라 목표를 제안받음(U-075). 업체의 협상 상태와 보류 여부는 U-022로 읽음
export function NegotiationSection({ lineId, comparisonId, ready, locked, waiting, changes, vendors, sync, hold, onHeld, onSync, onVendors, onOpen, onChanged, onSignedOut }: Props) {
  const [tries, setTries] = useState(0)
  const [picked, setPicked] = useState<string[]>([])
  const box = useRef<HTMLElement>(null)
  const id = useId()
  const path = `/purchase-request-lines/${encodeURIComponent(lineId)}`

  useEffect(() => {
    const stop = new AbortController()
    onSync('reading')
    api<{ rfq: Rfq | null; onHold: boolean; closedAt?: string | null }>('GET', path, { signal: stop.signal }).then(({ rfq, onHold, closedAt }) => {
      const held = onHold && !closedAt // 끝난 업무는 재개할 수 없음
      onVendors(vendorsOf(rfq))
      onSync('done')
      onHeld((old) => held ? old ?? {} : undefined)
      const draftId = held && reasonFrom(rfq)
      // 사유를 읽지 못해도 보류 중인 것은 알림
      if (draftId) api<Mail>('GET', `/mail-drafts/${encodeURIComponent(draftId)}`, { signal: stop.signal }).then(({ holdReason }) => onHeld({ reason: holdReason ?? undefined }), () => {})
    }, (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      onSync('failed')
    })
    return () => stop.abort()
  }, [path, changes, tries])

  // 접수되면 서버가 바로 협상 중으로 바꾸고 빈 목표를 만들어, 제안을 기다리지 않고 직접 넣을 수 있음
  const ask = useTask<string[]>(`${path}/negotiation-targets`, {
    unsure: 'AI가 목표를 다 제안했는지 확인하지 못했어요. 협상 목표에서 직접 확인해 주세요.',
    halted: HALTED,
    refusedOf: rejectedOf,
    onAccepted: (ids) => {
      onVendors((all) => all?.map((v) => ids.includes(v.rfqVendorId) ? { ...v, negotiating: true } : v)) // 다시 읽지 못해도 같은 업체를 또 고르지 않게 함
      onChanged()
    },
    onEnd: onChanged,
    onSignedOut,
  })
  const failed = sync === 'failed'
  const talking = vendors?.filter((v) => v.negotiating) ?? []
  const open = ready.flatMap((id) => vendors?.find((v) => v.rfqVendorId === id && !v.negotiating) ?? []) // 비교표와 같은 순서
  const chosen = open.filter((v) => picked.includes(v.rfqVendorId))
  // 제안을 기다리다 협상을 모두 끝냈으면 더 알리지 않음. 접수되지 않은 이유는 알림
  const asking = !!ask.task && (!ask.task.taskRunId || !!talking.length)
  const stuck = talking.length || !(ask.task?.taskRunId || ask.stuck?.text === HALTED) ? ask.stuck : undefined
  if (locked && !talking.length) return null
  return (
    <section ref={box} tabIndex={-1} aria-labelledby={id}>
      <h3 id={id}>협상</h3>
      <div role="status">
        {!vendors && !failed && <p className="note">협상 상태를 불러오고 있어요.</p>}
        {failed && <p className="err">협상 상태를 불러오지 못했어요.</p>}
        {asking && !stuck && <p>{hold ? '보류 중이라 AI가 협상 목표를 제안하지 않고 있어요. 재개하면 제안하고, 지금 직접 넣어도 돼요.' : `AI가 ${ask.task!.about.length}곳의 협상 목표를 제안하고 있어요. 기다리지 않고 직접 넣어도 돼요.`}</p>}
        {stuck && <p className="err">{stuck.text}</p>}
        {!!talking.length && !locked && <p>협상이 끝나야 최종 검토를 진행할 수 있어요.</p>}
      </div>
      {(failed || stuck?.recheck) && <button type="button" className="btn btn-sec" onClick={() => {
        box.current!.focus({ preventScroll: true })
        if (stuck?.recheck) ask.recheck()
        setTries((n) => n + 1)
      }}>다시 확인</button>}
      {!!talking.length && <ul>{talking.map((v) => <li key={v.rfqVendorId}><p><b>{v.name}</b><button type="button" className="link" aria-label={`${v.name} 협상 목표 보기`} aria-haspopup="dialog" onClick={() => onOpen(v.rfqVendorId)}>협상 목표 보기</button></p></li>)}</ul>}
      {!locked && !!open.length && !asking && (
        <form className="nego" onSubmit={(e) => {
          e.preventDefault()
          box.current!.focus({ preventScroll: true }) // 접수하는 동안 누른 버튼이 사라짐
          setPicked([])
          const ids = chosen.map((v) => v.rfqVendorId)
          ask.start({ rfqVendorIds: ids, quoteComparisonId: comparisonId }, ids)
        }}>
          <fieldset>
            <legend>협상할 업체</legend>
            {open.map((v) => <label key={v.rfqVendorId}><input type="checkbox" checked={picked.includes(v.rfqVendorId)} onChange={(e) => setPicked((p) => e.target.checked ? [...p, v.rfqVendorId] : p.filter((x) => x !== v.rfqVendorId))} />{v.name}</label>)}
          </fieldset>
          <button className="btn btn-sec" disabled={waiting || !chosen.length}>협상 목표 제안받기</button>
        </form>
      )}
    </section>
  )
}
