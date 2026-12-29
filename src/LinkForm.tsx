import { useEffect, useId, useRef, useState } from 'react'
import { api, type ApiError } from './api'
import { labelOf, TYPES, unpicked, type Candidate, type Item } from './reply'

type Props = { mailMessageId: string; candidates: Candidate[]; here: string; onLinked: (rfqVendorIds?: string[]) => void; onSignedOut: () => void }

// 어느 견적요청의 회신인지 담당자가 정함(U-062)
export function LinkForm({ mailMessageId, candidates, here, onLinked, onSignedOut }: Props) {
  const [items, setItems] = useState<Map<string, Item>>()
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const [picked, setPicked] = useState<string[]>([])
  const [type, setType] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const title = useRef<HTMLHeadingElement>(null)
  const id = useId()

  // 같은 업체에 여러 품목을 요청했을 수 있어 U-051로 품목을 함께 보여 줌
  useEffect(() => {
    const stop = new AbortController()
    setFailed(false)
    Promise.all([...new Set(candidates.map((c) => c.rfqId))].map(async (rfqId) => [rfqId, await api<Item>('GET', `/rfqs/${encodeURIComponent(rfqId)}`, { signal: stop.signal })] as const)).then((list) => setItems(new Map(list)), (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      setFailed(true)
    })
    return () => stop.abort()
  }, [tries])

  const missing = unpicked(picked, type)
  const link = async () => {
    if (saving || missing) return
    setSaving(true)
    setError(undefined)
    try {
      await api('POST', `/received-messages/${encodeURIComponent(mailMessageId)}/links`, { body: { rfqVendorIds: picked, replyType: type } })
      onLinked(picked)
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      if (code === 'ALREADY_ATTRIBUTED') return onLinked()
      setError(message)
      setSaving(false)
    }
  }

  return (
    <section>
      <h3 ref={title} tabIndex={-1}>견적요청에 연결</h3>
      <div role="status">
        {!items && !failed && <p className="note">후보의 품목을 불러오고 있어요.</p>}
        {failed && <p className="err">후보의 품목을 불러오지 못했어요.</p>}
      </div>
      {failed && <button type="button" className="btn btn-sec" onClick={() => { title.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 확인</button>}
      {items && (
        // 되돌릴 수 없어서 버튼으로만 저장함
        <form className="resolve" aria-label="견적요청에 연결" onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault() }} onSubmit={(e) => { e.preventDefault(); void link() }}>
          <fieldset disabled={saving}>
            <legend>어느 견적요청의 회신인가요? 여러 개를 고를 수 있어요.</legend>
            {candidates.map((c) => (
              <label key={c.rfqVendorId}>
                <input type="checkbox" checked={picked.includes(c.rfqVendorId)} onChange={(e) => setPicked(e.target.checked ? [...picked, c.rfqVendorId] : picked.filter((x) => x !== c.rfqVendorId))} />
                <span>{labelOf(items.get(c.rfqId)!)}<span className="note">{[c.vendorName ?? '업체명 없음', c.rfqVendorId === here && '지금 보는 견적요청', c.clue, c.conflict].filter(Boolean).join(' · ')}</span></span>
              </label>
            ))}
          </fieldset>
          <div>
            <label htmlFor={id + 'type'}>회신 종류</label>
            <select id={id + 'type'} value={type} disabled={saving} onChange={(e) => setType(e.target.value)}>
              <option value="" disabled>골라 주세요</option>
              {Object.entries(TYPES).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
            </select>
          </div>
          <p id={id + 'why'} className="note">{missing ?? '연결하면 되돌릴 수 없어요.'}</p>
          <div role="status">
            {saving && <p className="note">연결하고 있어요.</p>}
            {error && <p className="err">{error}</p>}
          </div>
          <button type="submit" className="btn btn-pri" disabled={!!missing} aria-disabled={saving} aria-describedby={id + 'why'}>연결하기</button>
        </form>
      )}
    </section>
  )
}
