import { useEffect, useId, useRef, useState } from 'react'
import { api, type ApiError } from './api'
import { whenOf } from './conversations'
import { excludedOf } from './select'
import { openOf, receiptOf, recheckedOf, stateOf, uncheckedOf, type Transfer } from './transfer'

// 선정한 품목의 ERP 전송과 업체별 접수 결과(U-022, U-097)
export function TransferSection({ lineId, onSignedOut }: { lineId: string; onSignedOut: () => void }) {
  const [list, setList] = useState<Transfer[]>()
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()
  const [said, setSaid] = useState<string>()
  const [tries, setTries] = useState(0)
  const box = useRef<HTMLElement>(null)
  const id = useId()

  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    setBusy('ERP 접수 결과를 불러오고 있어요.')
    setError(undefined)
    api<{ erpTransfers: { draftId: string }[] }>('GET', `/purchase-request-lines/${encodeURIComponent(lineId)}`, { signal })
      .then(({ erpTransfers }) => Promise.all(erpTransfers.map((t) => api<Transfer>('GET', `/erp-transfers/${encodeURIComponent(t.draftId)}`, { signal }))))
      .then((data) => { // 오래된 전송부터 옴
         setList(data.reverse()); setBusy(undefined) }, (e: ApiError) => {
        if (signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        setError('ERP 접수 결과를 불러오지 못했어요.')
        setBusy(undefined)
      })
    return () => stop.abort()
  }, [lineId, tries])

  // U-098. 결과만 다시 물어보고 견적을 다시 보내지 않음
  const recheck = async (draftId: string) => {
    box.current!.focus({ preventScroll: true }) // 확인하는 동안 누른 버튼을 쓸 수 없음
    setBusy('ERP에 다시 확인하고 있어요.')
    setError(undefined)
    setSaid(undefined)
    const path = `/erp-transfers/${encodeURIComponent(draftId)}`
    try {
      await api('POST', `${path}/reconcile`, { body: {}, idempotencyKey: crypto.randomUUID() })
      const now = await api<Transfer>('GET', path)
      setList((old) => old!.map((t) => t.draftId === draftId ? now : t))
      setSaid(recheckedOf(now))
    } catch (e) {
      if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
      setError(uncheckedOf(e as ApiError))
    }
    setBusy(undefined)
  }

  return (
    <section ref={box} tabIndex={-1} aria-labelledby={id}>
      <h3 id={id}>ERP 전송 결과</h3>
      <div role="status">
        {busy && <p className="note">{busy}</p>}
        {error && <p className="err">{error}</p>}
        {said && <p>{said}</p>}
        {list && !list.length && <p>ERP로 보낸 기록이 없어요.</p>}
      </div>
      {!list && error && <button type="button" className="btn btn-sec" onClick={() => { box.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 불러오기</button>}
      {list?.map((t) => (
        <div key={t.draftId}>
          <p>{list.length > 1 && t.approvedAt && `${whenOf(t.approvedAt)}에 승인한 전송. `}{stateOf(t)}</p>
          {!!t.receipts.length && (
            <ul>
              {t.receipts.map((r) => (
                <li key={r.handoffReceiptId}>
                  <p><b>{r.vendorName ?? '업체명 없음'}</b></p>
                  <p>{receiptOf(r)}</p>
                  {r.lastCheckedAt && <p className="note">마지막 확인 {whenOf(r.lastCheckedAt)}</p>}
                </li>
              ))}
            </ul>
          )}
          {!!t.excluded.length && <p className="note">보내지 않은 견적: {excludedOf(t).join(', ')}</p>}
          {openOf(t) && <button type="button" className="btn btn-sec" disabled={!!busy} onClick={() => void recheck(t.draftId)}>ERP에 다시 확인</button>}
        </div>
      ))}
    </section>
  )
}
