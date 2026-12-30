import { useId, useRef, useState } from 'react'
import { api, goneOf, type ApiError } from './api'
import { lockedOf, pickableOf, isRead, titleOf, type Quote } from './quote'

// 회신에 붙은 PDF 중에서 견적서를 고름(U-146). 같은 요청을 다시 보내도 결과가 같음
export function SourceForm({ quote, onChanged, onSignedOut }: { quote: Quote; onChanged: (text: string) => void; onSignedOut: () => void }) {
  const [open, setOpen] = useState(quote.sourceSelectionRequired)
  const [picked, setPicked] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const box = useRef<HTMLElement>(null)
  const id = useId()
  const files = pickableOf(quote)
  const again = quote.status === 'EXTRACT_FAILED' ? 'PDF를 골라 다시 읽기' : '다른 PDF로 읽기'
  if (!files.length) return null

  const save = async () => {
    if (!picked) return setError('견적서로 읽을 PDF를 골라 주세요.')
    box.current!.focus({ preventScroll: true }) // 저장하는 동안 누른 버튼을 쓸 수 없음
    setSaving(true)
    setError(undefined)
    try {
      await api('PUT', `/quotes/${encodeURIComponent(quote.quoteId)}/source-selection`, { body: { rawDocId: picked } })
      onChanged('고른 PDF로 견적을 읽기 시작했어요. 견적 내용을 펼치면 결과를 볼 수 있어요.')
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      if (code === 'NOT_FOUND') return onChanged(goneOf({ code }, '그 견적을')!.text)
      if (code === 'VALIDATION_FAILED') return onChanged(message) // 그사이 견적이 바뀌었거나 PDF가 막힘
      setError(lockedOf({ code, message }, 'PDF를'))
      setSaving(false)
    }
  }

  return (
    <section ref={box} tabIndex={-1} aria-label={`${titleOf(quote)} 견적서 고르기`}>
      {!open && <p><button type="button" className="link" aria-label={`${titleOf(quote)} ${again}`} onClick={() => { box.current!.focus({ preventScroll: true }); setOpen(true) }}>{again}</button></p>}
      {open && (
        <form className="resolve" aria-label="견적서 고르기" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <fieldset disabled={saving}>
            <legend>어느 PDF가 견적서인가요?</legend>
            {files.map((c) => <label key={c.rawDocId}><input type="radio" name={id} checked={picked === c.rawDocId} onChange={() => { setPicked(c.rawDocId); setError(undefined) }} />{c.name}</label>)}
          </fieldset>
          {isRead(quote) && <p className="note">고른 PDF로 새 견적을 만들어요. 지금 견적은 이전 견적으로 남고 비교와 전송에 쓰이지 않아요.</p>}
          <div role="status">
            {saving && <p className="note">저장하고 있어요.</p>}
            {error && <p className="err">{error}</p>}
          </div>
          <button type="submit" className="btn btn-pri" disabled={saving}>이 PDF로 읽기</button>
        </form>
      )}
    </section>
  )
}
