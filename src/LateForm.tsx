import { useId, useRef, useState } from 'react'
import { api, goneOf, type ApiError } from './api'
import { comparedOf, lockedOf, titleOf, type Quote } from './quote'

type Props = { quote: Quote; onDone: (text: string) => void; onGone: (text: string) => void; onSignedOut: () => void }

// 기한이 지나서 온 견적을 비교에 넣을지 담당자가 정함(U-064). 선정하기 전에는 다시 바꿀 수 있고, 같은 결정을 또 보내도 결과가 같음
export function LateForm({ quote, onDone, onGone, onSignedOut }: Props) {
  const [take, setTake] = useState(false) // 비교에 넣을지
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const box = useRef<HTMLElement>(null)
  const sure = useRef<HTMLDialogElement>(null)
  const id = useId()
  const compared = comparedOf(quote) // 유효하지 않은 견적은 넣기로 정했는지 조회로 알 수 없음
  const drop = compared ? '비교에서 빼기' : '비교에 넣지 않기'

  const open = (next: boolean) => {
    setTake(next)
    setError(undefined)
    sure.current!.showModal()
  }
  const save = async () => {
    sure.current!.close()
    box.current!.focus({ preventScroll: true }) // 저장하는 동안 누른 버튼을 쓸 수 없음
    setSaving(true)
    try {
      await api('POST', `/quotes/${encodeURIComponent(quote.quoteId)}/late-decision`, { body: { decision: take ? 'ACCEPTED' : 'DECLINED', reason: reason.trim() }, idempotencyKey: crypto.randomUUID() })
      onDone(`${titleOf(quote)}: ${take ? `비교에 넣기로 했어요.${quote.status === 'VALID' ? '' : ' 최종 금액과 납기가 확인돼야 비교에 들어가요.'}` : compared ? '비교에서 뺐어요.' : '비교에 넣지 않기로 했어요.'}`)
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      if (code === 'NOT_FOUND') return onGone(goneOf({ code }, '그 견적을')!.text)
      if (code === 'NOT_LATE' || code === 'VALIDATION_FAILED') return onDone(message) // 그사이 다른 견적으로 바뀜
      setError(lockedOf({ code, message }, '반영 여부를'))
      setSaving(false)
    }
  }

  return (
    <section ref={box} tabIndex={-1} aria-label={`${titleOf(quote)} 비교에 넣을지 정하기`}>
      <p>{compared ? '회신 기한이 지나서 왔지만 비교에 넣은 견적이에요.' : `회신 기한이 지나서 온 견적이라 담당자가 넣기로 정${quote.status === 'VALID' ? '해야' : '하고 최종 금액과 납기도 확인돼야'} 비교에 들어가요.`}</p>
      <p>
        {!compared && <><button type="button" className="btn btn-sec" disabled={saving} aria-label={`${titleOf(quote)} 비교에 넣기`} onClick={() => open(true)}>비교에 넣기</button> </>}
        <button type="button" className="btn btn-sec" disabled={saving} aria-label={`${titleOf(quote)} ${drop}`} onClick={() => open(false)}>{drop}</button>
      </p>
      <div role="status">
        {saving && <p className="note">저장하고 있어요.</p>}
        {error && <p className="err">{error}</p>}
      </div>
      <dialog ref={sure} aria-labelledby={id + 'ask'} onClose={(e) => e.stopPropagation() /* React에서는 바깥 창의 onClose까지 올라감 */}>
        <h2 id={id + 'ask'}>{take ? '이 견적을 비교에 넣을까요?' : compared ? '이 견적을 비교에서 뺄까요?' : '이 견적을 비교에 넣지 않을까요?'}</h2>
        <p>{titleOf(quote)}</p>
        <p>{take ? '이 업체의 가장 최근 견적이면 앞서 받은 견적 대신 비교에 들어가요.' + (quote.status === 'VALID' ? '' : ' 최종 금액과 납기를 확인할 때까지 앞서 받은 견적도 비교에서 빠져요.') : '이 업체에 앞서 받은 유효한 견적이 있으면 그 견적으로 비교해요.'} 업체를 선정하기 전에는 다시 바꿀 수 있어요.</p>
        <form onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div>
            <label htmlFor={id + 'reason'}>사유</label>
            <input id={id + 'reason'} value={reason} autoFocus required pattern=".*\S.*" title="사유를 써 주세요." maxLength={500} autoComplete="off" onChange={(e) => setReason(e.target.value)} />
          </div>
          <button type="button" className="btn btn-sec" onClick={() => sure.current!.close()}>돌아가기</button>
          <button className="btn btn-pri">{take ? '비교에 넣기' : drop}</button>
        </form>
      </dialog>
    </section>
  )
}
