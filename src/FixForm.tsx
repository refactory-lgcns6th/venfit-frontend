import { useId, useRef, useState } from 'react'
import { api, goneOf, type ApiError } from './api'
import { lackOf, lockedOf, NAMES, patchOf, titleOf, type Fix, type Quote } from './quote'
import { keepUnsent, unsentOf } from './unsent'

type Props = { empNo: string; quote: Quote; onSaved: (text: string) => void; onGone: (text: string) => void; onSignedOut: () => void }

const UNITS: Record<string, string> = { finalAmount: ' (원)', unitPrice: ' (원)', leadTimeDays: ' (일)' }

// 견적 값을 근거와 함께 확인하거나 맞지 않다고 표시함(U-127). 원본은 남고 다시 고칠 수 있음. 같은 요청을 다시 보내도 결과가 같음
export function FixForm({ empNo, quote, onSaved, onGone, onSignedOut }: Props) {
  const path = `/quotes/${encodeURIComponent(quote.quoteId)}/fields`
  const [fix, setFix] = useState<Fix | undefined>(() => JSON.parse(unsentOf(empNo, path) || 'null') ?? undefined) // 닫기 전에 쓰던 값
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string>()
  const box = useRef<HTMLElement>(null)
  const id = useId()
  const change = (next?: Fix) => {
    setFix(next)
    setError(undefined)
    keepUnsent(empNo, path, next ? JSON.stringify(next) : '')
  }
  const lack = fix && lackOf(fix)
  // 이미 다르다고 나온 값을 다시 표시하면 본문과 PDF의 값이 지워짐
  const unlike = !!fix && quote.mismatches.some((m) => m.name === fix.name)

  const save = async () => {
    if (!fix || lack || saving) return
    box.current!.focus({ preventScroll: true }) // 저장하는 동안 누른 버튼을 쓸 수 없음
    setSaving(true)
    setError(undefined)
    try {
      await api('PATCH', path, { body: patchOf(fix) })
      keepUnsent(empNo, path, '')
      onSaved(`${NAMES[fix.name]}: ${fix.status === 'MISMATCH' ? '맞지 않는 값으로 표시했어요.' : '확인한 값을 저장했어요.'}`)
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      if (code === 'NOT_FOUND') return onGone(goneOf({ code }, '그 견적을')!.text)
      setError(lockedOf({ code, message }, '값을'))
      setSaving(false)
    }
  }

  return (
    <section ref={box} tabIndex={-1} aria-label={`${titleOf(quote)} 값 고치기`}>
      {!fix && <p><button type="button" className="link" aria-label={`${titleOf(quote)} 값 고치기`} onClick={() => { box.current!.focus({ preventScroll: true }); change({ name: '', value: '', evidence: '' }) }}>값 고치기</button></p>}
      {fix && (
        <form className="resolve" aria-label="값 고치기" onSubmit={(e) => { e.preventDefault(); void save() }}>
          <div>
            <label htmlFor={id + 'name'}>고칠 항목</label>
            <select id={id + 'name'} value={fix.name} disabled={saving} onChange={(e) => change({ name: e.target.value, value: '', evidence: fix.evidence, status: quote.mismatches.some((m) => m.name === e.target.value) ? 'BUYER_CONFIRMED' : undefined })}>
              <option value="" disabled>골라 주세요</option>
              {Object.entries(NAMES).map(([name, text]) => <option key={name} value={name}>{text}</option>)}
            </select>
          </div>
          {fix.name && !unlike && (
            <fieldset disabled={saving}>
              <legend>어떻게 고칠까요?</legend>
              <label><input type="radio" name={id} checked={fix.status === 'BUYER_CONFIRMED'} onChange={() => change({ ...fix, status: 'BUYER_CONFIRMED' })} />{fix.name === 'itemMatch' ? '요청한 품목과 같은 것을 확인했어요' : '맞는 값을 확인했어요'}</label>
              <label><input type="radio" name={id} checked={fix.status === 'MISMATCH'} onChange={() => change({ ...fix, status: 'MISMATCH' })} />{fix.name === 'itemMatch' ? '요청한 품목과 달라요' : '맞지 않는 값이에요'}</label>
              {fix.status === 'MISMATCH' && <p className="note">맞는 값을 확인할 때까지 이 값은 비교와 계산에 쓰지 않아요.</p>}
            </fieldset>
          )}
          {fix.name && unlike && fix.name === 'itemMatch' && <p>요청한 품목과 같은 것으로 확인해요.</p>}
          {fix.status === 'BUYER_CONFIRMED' && fix.name !== 'itemMatch' && (
            <div>
              <label htmlFor={id + 'value'}>확인한 값{UNITS[fix.name]}</label>
              {fix.name === 'leadTimeBasis' ? (
                <select id={id + 'value'} value={fix.value} disabled={saving} onChange={(e) => change({ ...fix, value: e.target.value })}>
                  <option value="" disabled>골라 주세요</option>
                  <option value="BUSINESS_DAYS">영업일</option>
                  <option value="CALENDAR_DAYS">달력일</option>
                </select>
              ) : (
                <input id={id + 'value'} type={['deliveryDate', 'validUntil'].includes(fix.name) ? 'date' : 'text'} inputMode={['finalAmount', 'unitPrice', 'quotedQty', 'moq', 'leadTimeDays'].includes(fix.name) ? 'decimal' : undefined} autoComplete="off" value={fix.value} readOnly={saving} onChange={(e) => change({ ...fix, value: e.target.value })} />
              )}
              {['deliveryDate', 'leadTimeDays'].includes(fix.name) && <p className="note">납기일과 납기 일수는 확인한 쪽만 남아요.</p>}
              {fix.name === 'leadTimeBasis' && quote.deliveryDate && quote.leadTimeDays != null && <p className="note">확인하면 납기 일수를 쓰고 납기일은 비워요.</p>}
            </div>
          )}
          <div>
            <label htmlFor={id + 'evidence'}>확인한 근거</label>
            <textarea id={id + 'evidence'} rows={3} maxLength={1000} value={fix.evidence} readOnly={saving} onChange={(e) => change({ ...fix, evidence: e.target.value })} />
          </div>
          <div role="status">
            {saving && <p className="note">저장하고 있어요.</p>}
            {error && <p className="err">{error}</p>}
          </div>
          {lack && <p id={id + 'lack'} className="note">{lack}</p>}
          <button type="submit" className="btn btn-pri" disabled={saving || !!lack} aria-describedby={lack && id + 'lack'}>저장</button>
          <button type="button" className="btn btn-sec" disabled={saving} onClick={() => { box.current!.focus({ preventScroll: true }); change() }}>그만두기</button>
        </form>
      )}
    </section>
  )
}
