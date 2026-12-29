import { useId, useRef, useState } from 'react'
import { api, goneOf, type ApiError } from './api'
import { lockedOf, titleOf, type Quote } from './quote'

type Props = { quote: Quote; onDone: (text: string) => void; onGone: (text: string) => void; onSignedOut: () => void }

// 어느 견적이 최신인지 담당자가 정함(U-128). 같은 요청을 다시 보내도 결과가 같음
export function LatestForm({ quote, onDone, onGone, onSignedOut }: Props) {
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const box = useRef<HTMLElement>(null)
  const sure = useRef<HTMLDialogElement>(null)
  const openedAt = useRef(0)
  const id = useId()

  const save = async () => {
    if (Date.now() - openedAt.current < 500) return // 창을 여는 단추를 두 번 눌러 바로 넘어가지 않게 함
    sure.current!.close()
    box.current!.focus({ preventScroll: true }) // 저장하는 동안 누른 버튼을 쓸 수 없음
    setSaving(true)
    setError(undefined)
    try {
      await api('PUT', `/rfq-vendors/${encodeURIComponent(quote.rfqVendorId)}/latest-quote`, { body: { quoteId: quote.quoteId, ...(reason.trim() && { reason: reason.trim() }) } })
      onDone(`${titleOf(quote)}: 최신 견적으로 정했어요.`)
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      if (code === 'NOT_FOUND') return onGone(goneOf({ code }, '그 견적을')!.text)
      if (code === 'VALIDATION_FAILED') return onDone(message) // 그사이 정해졌거나 정할 수 없는 견적이 됨
      setError(lockedOf({ code, message }, '최신 견적을'))
      setSaving(false)
    }
  }

  return (
    <section ref={box} tabIndex={-1} aria-label={`${titleOf(quote)} 최신으로 정하기`}>
      <p><button type="button" className="btn btn-sec" disabled={saving} aria-label={`${titleOf(quote)} 이 견적을 최신으로 정하기`} onClick={() => { openedAt.current = Date.now(); sure.current!.showModal() }}>이 견적을 최신으로 정하기</button></p>
      <div role="status">
        {saving && <p className="note">저장하고 있어요.</p>}
        {error && <p className="err">{error}</p>}
      </div>
      <dialog ref={sure} aria-labelledby={id + 'ask'} onClose={(e) => e.stopPropagation() /* React에서는 바깥 창의 onClose까지 올라감 */}>
        <h2 id={id + 'ask'}>이 견적을 최신으로 정할까요?</h2>
        <p>{titleOf(quote)}</p>
        <p>이 업체의 다른 견적은 이전 견적이 되고 되돌릴 수 없어요. 정한 견적도 최종 금액과 납기가 확인돼야 비교에 들어가요.</p>
        <form onSubmit={(e) => e.preventDefault()}>
          <div>
            <label htmlFor={id + 'reason'}>사유 (선택)</label>
            <input id={id + 'reason'} value={reason} autoFocus maxLength={500} autoComplete="off" onChange={(e) => setReason(e.target.value)} />
          </div>
          <button type="button" className="btn btn-sec" onClick={() => sure.current!.close()}>돌아가기</button>
          <button type="button" className="btn btn-pri" onClick={() => void save()}>최신으로 정하기</button>
        </form>
      </dialog>
    </section>
  )
}
