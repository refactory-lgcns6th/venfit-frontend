import { useId, useRef, useState } from 'react'
import { api, goneOf, type ApiError } from './api'
import { whenOf } from './conversations'
import { endedOf, keyFor, pathOf, type HoldAction } from './hold'
import { keepUnsent, unsentOf } from './unsent'
import { useResult } from './useResult'

export type HoldResult = 'done' | 'retry' | 'denied'

type Props = {
  empNo: string
  action: HoldAction
  stale: boolean // 같은 대상의 새 버튼이 아래에 나옴
  locked: boolean // 답변을 받는 중이거나 저장하는 중
  onSaving: (saving: boolean, result?: HoldResult) => void
  inDetail?: boolean
  onSignedOut: () => void
}

// 보류와 재개는 담당자가 여기서 누를 때만 적용됨(U-121~U-124)
export function HoldCard({ empNo, action, stale, locked, onSaving, inDetail, onSignedOut }: Props) {
  const [type, setType] = useState(action.type) // 다음에 누를 일
  const path = pathOf(action, type)
  const [reason, setReason] = useState(() => unsentOf(empNo, path)) // 같은 대상에 쓰다 만 사유
  const [done, setDone] = useState<{ title: string; notes: string[]; resumable: boolean } | null>(null)
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null)
  const keys = useRef(new Map<string, string>())
  const { box, live } = useResult((status?.error && status) || done)
  const id = useId()
  const verb = type === 'HOLD' ? '보류' : '재개'
  const scope = action.scope === 'LINE' ? '이 품목' : '구매요청 전체'
  const asking = !stale && (!done || (done.resumable && type === 'RESUME'))

  const apply = async () => {
    const why = reason.trim()
    let result: HoldResult | undefined
    onSaving(true)
    keepUnsent(empNo, path, '') // 적용하는 동안 새 카드가 나와도 같은 사유를 또 내지 않게 함
    setStatus({ text: '저장하고 있어요.' })
    try {
      const saved = await api<{ createdAt: string; reapprovalDraftIds?: string[] }>('POST', path, { body: { reason: why }, idempotencyKey: keyFor(keys.current, why) })
      const again = saved.reapprovalDraftIds?.length
      setDone({
        title: `${scope} ${verb}함 · ${whenOf(saved.createdAt)}`,
        notes: [`사유: ${why}`, again ? `그사이 내용이 바뀐 ${again}건은 다시 승인해야 진행돼요.` : ''].filter(Boolean),
        resumable: type === 'HOLD' && !inDetail,
      })
      setStatus(null)
      setReason('')
      keys.current.clear()
      result = 'done'
    } catch (e) {
      const { code, message } = e as ApiError
      const ended = code === 'NOT_RESUMABLE' || code === 'LINE_CLOSED'
      if (inDetail && goneOf({ code }, '구매요청을')) {
        result = 'denied'
        return
      }
      if (code === 'NETWORK' || code === 'UNKNOWN') result = 'retry'
      if (!ended && !unsentOf(empNo, path)) keepUnsent(empNo, path, reason)
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      if (ended) {
        const cause = inDetail ? undefined : await api<Parameters<typeof endedOf>[1]>('GET', path.slice(0, path.lastIndexOf('/')), { signal: AbortSignal.timeout(10_000) }).then((d) => endedOf(action.scope, d), () => undefined) // 이유를 못 읽어도 결과는 보임. 상세에는 같은 이유가 이미 나옴
        // 끝난 업무인지 보류 중이 아닌지는 서버 문장으로만 구분됨
        setDone({ title: message, notes: cause ? [cause] : [], resumable: false })
        setStatus(null)
        result = 'done'
      } else setStatus({ text: message, error: true })
    } finally {
      onSaving(false, result)
    }
  }

  return (
    <div className="choice" ref={box} tabIndex={-1} role="group" aria-label={`${scope} ${verb}`}>
      {stale && !done && <p>아래에 새로 나온 버튼을 써 주세요.</p>}
      <div ref={live} role="status">
        {done && <><p><b>{done.title}</b></p>{done.notes.map((n) => <p key={n} className="note">{n}</p>)}</>}
        {!stale && status && <p className={status.error ? 'err' : 'note'}>{status.text}</p>}
      </div>
      {!stale && !asking && done?.resumable && <button type="button" className="btn btn-sec" disabled={locked} onClick={() => { setType('RESUME'); setReason(unsentOf(empNo, pathOf(action, 'RESUME'))); box.current!.focus() }}>재개하기</button>}
      {asking && (
        <>
          <p><b>{scope}{action.scope === 'LINE' ? '을' : '를'} {verb}할까요?</b></p>
          <p className="note">{type === 'HOLD'
            ? '진행 중인 작업이 멈추고, 승인한 메일과 ERP 전송도 재개할 때까지 나가지 않아요.'
            : action.scope === 'PR' ? '멈춘 곳부터 이어 가요. 따로 보류한 품목은 그대로 보류돼 있어요.' : '멈춘 곳부터 이어 가요. 구매요청 전체도 보류했다면 전체를 재개해야 이어져요.'}</p>
          <form onSubmit={(e) => { e.preventDefault(); if (!locked && reason.trim()) void apply() }}>
            <label htmlFor={id}>{verb} 사유</label>
            {/* 한글을 조합하는 중의 Enter로 적용되지 않게 함 */}
            <input id={id} value={reason} required readOnly={locked} autoComplete="off" onChange={(e) => { setReason(e.target.value); keepUnsent(empNo, path, e.target.value) }} onKeyDown={(e) => { if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault() }} />
            <button type="submit" className="btn btn-pri" disabled={locked || !reason.trim()}>{scope} {verb}</button>
          </form>
        </>
      )}
    </div>
  )
}
