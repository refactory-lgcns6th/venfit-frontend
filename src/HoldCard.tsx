import { useId, useRef, useState } from 'react'
import { api, type ApiError } from './api'
import { whenOf } from './conversations'
import { keyFor, pathOf, type HoldAction } from './hold'
import { useResult } from './useResult'

type Props = {
  action: HoldAction
  stale: boolean // 같은 대상의 새 버튼이 아래에 나옴
  locked: boolean // 답변을 받는 중이거나 저장하는 중
  onSaving: (saving: boolean) => void
  onSignedOut: () => void
}

// 보류와 재개는 담당자가 여기서 누를 때만 적용됨(U-121~U-124)
export function HoldCard({ action, stale, locked, onSaving, onSignedOut }: Props) {
  const [type, setType] = useState(action.type) // 다음에 누를 일
  const [reason, setReason] = useState('')
  const [done, setDone] = useState<{ title: string; notes: string[]; resumable: boolean } | null>(null)
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null)
  const last = useRef<{ reason: string; key: string } | null>(null)
  const { box, live } = useResult(done ?? (status?.error && status))
  const id = useId()
  const verb = type === 'HOLD' ? '보류' : '재개'
  const scope = action.scope === 'LINE' ? '이 품목' : '구매요청 전체'

  const apply = async () => {
    last.current = keyFor(last.current, reason.trim())
    onSaving(true)
    setStatus({ text: '저장하고 있어요.' })
    try {
      const saved = await api<{ createdAt: string; reapprovalDraftIds?: string[] }>('POST', pathOf(action, type), { body: { reason: last.current.reason }, idempotencyKey: last.current.key })
      const again = saved.reapprovalDraftIds?.length
      setDone({
        title: `${scope} ${verb}함 · ${whenOf(saved.createdAt)}`,
        notes: [`사유: ${last.current.reason}`, again ? `그사이 내용이 바뀐 ${again}건은 다시 승인해야 진행돼요.` : ''].filter(Boolean),
        resumable: type === 'HOLD',
      })
      setStatus(null)
      setReason('')
      last.current = null
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      setStatus({ text: code === 'NOT_RESUMABLE' ? '끝났거나 삭제된 업무라 재개할 수 없어요.' : message, error: true })
    } finally {
      onSaving(false)
    }
  }

  return (
    <div className="choice" ref={box} tabIndex={-1} role="group" aria-label={`${scope} ${verb}`}>
      {!done && <p>{stale ? '아래에 새로 나온 버튼을 써 주세요.' : <b>{scope}{action.scope === 'LINE' ? '을' : '를'} {verb}할까요?</b>}</p>}
      {!done && !stale && <p className="note">{type === 'HOLD'
        ? '진행 중인 작업이 멈추고, 승인한 메일과 ERP 전송도 재개할 때까지 나가지 않아요.'
        : action.scope === 'PR' ? '멈춘 곳부터 이어 가요. 따로 보류한 품목은 그대로 보류돼 있어요.' : '멈춘 곳부터 이어 가요.'}</p>}
      <div ref={live} role="status">
        {done ? <><p><b>{done.title}</b></p>{done.notes.map((n) => <p key={n} className="note">{n}</p>)}</> : !stale && status && <p className={status.error ? 'err' : 'note'}>{status.text}</p>}
      </div>
      {done?.resumable && !stale && <button type="button" className="btn btn-sec" disabled={locked} onClick={() => { setType('RESUME'); setDone(null); box.current!.focus() }}>재개하기</button>}
      {!done && !stale && (
        <form onSubmit={(e) => { e.preventDefault(); if (!locked && reason.trim()) void apply() }}>
          <label htmlFor={id}>{verb} 사유</label>
          {/* 한글을 조합하는 중의 Enter로 적용되지 않게 함 */}
          <input id={id} value={reason} required readOnly={locked} autoComplete="off" onChange={(e) => setReason(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault() }} />
          <button type="submit" className="btn btn-pri" disabled={locked || !reason.trim()}>{scope} {verb}</button>
        </form>
      )}
    </div>
  )
}
