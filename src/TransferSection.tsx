import { useEffect, useId, useRef, useState } from 'react'
import { AfterQuotes } from './AfterQuotes'
import { api, type ApiError } from './api'
import { whenOf } from './conversations'
import { keyFor } from './hold'
import { unsure } from './mail'
import { excludedOf, type Targets } from './select'
import { ReceiptForm } from './ReceiptForm'
import { ResendForm } from './ResendForm'
import { addableOf, keptOut, openOf, readTransfers, receiptOf, recheckedOf, resentOf, resolutionOf, settledOf, stateOf, unaddedOf, uncheckedOf, unsentOf, unsettledOf, type Checked, type Receipt, type Transfer } from './transfer'

const keys = new Map<string, string>() // 응답을 못 받고 다시 눌러도 한 번만 저장되게 화면 밖에 둠

// 선정한 품목의 ERP 전송과 업체별 접수 결과(U-022, U-097)
export function TransferSection({ lineId, draftId, held, onSignedOut }: { lineId?: string; draftId?: string; held?: boolean; onSignedOut: () => void }) {
  const [list, setList] = useState<Transfer[]>()
  const [busy, setBusy] = useState<string>()
  const [stale, setStale] = useState(false) // 목록을 새로 읽지 못함
  const [error, setError] = useState<string>()
  const [said, setSaid] = useState<string>()
  const [tries, setTries] = useState(0)
  const [round, setRound] = useState(0)
  const box = useRef<HTMLElement>(null)
  const aimed = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    setBusy('ERP 접수 결과를 불러오고 있어요.')
    setError(undefined)
    readTransfers(lineId, draftId, signal).then(
      (data) => {
        if (signal.aborted) return
        setList(data)
        setStale(false)
        setBusy(undefined)
      },
      (e: ApiError) => {
        if (signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        if (e.code === 'NOT_FOUND' || e.code === 'FORBIDDEN' || e.code === 'ERP_FORBIDDEN') setList(undefined)
        setStale(true)
        setBusy(undefined)
      },
    )
    return () => stop.abort()
  }, [lineId, draftId, tries])
  useEffect(() => { aimed.current?.scrollIntoView({ block: 'nearest' }) }, [!list])

  // 성공과 실패 모두 지금 결과를 다시 읽음. work가 돌려준 말이 없으면 읽은 결과로 말함
  const run = async (what: string, { draftId }: Transfer, work: (path: string) => Promise<string | void>, refused: (e: ApiError) => string) => {
    box.current!.focus({ preventScroll: true }) // 처리하는 동안 누른 버튼을 쓸 수 없음
    setBusy(what)
    setError(undefined)
    setSaid(undefined)
    const path = `/erp-transfers/${encodeURIComponent(draftId)}`
    let text: string | void = undefined
    let failed: string | undefined
    let lost = false // 응답을 못 받아 처리됐는지 모름
    try {
      text = await work(path)
    } catch (e) {
      if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
      failed = refused(e as ApiError)
      lost = unsure(e as ApiError)
    }
    try {
      const now = await api<Transfer>('GET', path)
      setList((old) => old!.map((t) => t.draftId === draftId ? now : t))
      if (!failed) text ??= recheckedOf(now)
    } catch (e) {
      if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
      if (!failed || lost) failed = '지금 결과를 불러오지 못했어요. 아래는 앞서 확인한 결과예요. 창을 닫았다 다시 열어 주세요.'
    }
    setSaid(text ?? undefined)
    setError(failed)
    setRound((n) => n + 1)
    setBusy(undefined)
  }

  // U-098. 결과만 다시 물어보고 견적을 다시 보내지 않음
  const recheck = (t: Transfer) => run('ERP에 다시 확인하고 있어요.', t, async (path) => { await api('POST', `${path}/reconcile`, { body: {}, idempotencyKey: crypto.randomUUID() }) }, uncheckedOf)

  // U-147
  const settle = (t: Transfer, r: Receipt, checked: Checked) => run('저장하고 있어요.', t, async (path) => {
    const target = `${path}/receipts/${encodeURIComponent(r.handoffReceiptId)}/resolve`
    const body = resolutionOf(checked)
    return settledOf(await api<Parameters<typeof settledOf>[0]>('POST', target, { body, idempotencyKey: keyFor(keys, target + JSON.stringify(body)) }))
  }, unsettledOf)

  // U-129. 접수되지 않았거나 다르게 접수된 업체, 그사이 새 견적을 보낸 업체로 새 목록을 만듦. 만들기만 하고 보내지 않음
  const prepare = (t: Transfer) => run('보낼 견적을 준비하고 있어요.', t, async (path) => {
    if (!lineId) return
    const found = await api<Targets>('GET', `/purchase-request-lines/${encodeURIComponent(lineId)}/erp-transfer-targets`)
    const { targets } = await api<Pick<Targets, 'targets'>>('PATCH', path, { body: { excluded: t.status === 'REPLY_REVIEW_WAIT' ? keptOut(found) : [] }, ifMatch: found.payloadHash }) // 새 회신만 기다리는 전송은 앞서 뺀 업체를 되돌리지 않음
    return targets.length ? '목록을 새로 준비했어요. 아직 보내지 않았어요.' : '보낼 수 있는 견적이 없어요. 업체가 새로 보낸 견적이 있으면 회신에서 금액과 납기를 먼저 확인해 주세요.'
  }, unsentOf)
  const exclude = (t: Transfer, found: Targets, out: { rfqVendorId: string; reason: string }) => run('저장하고 있어요.', t, async (path) => {
    await api('PATCH', path, { body: { excluded: [...keptOut(found), out] }, ifMatch: found.payloadHash })
    return '보낼 목록에서 뺐어요.'
  }, unsentOf)

  // U-130. 목록만 만들고 보내지 않음. 앞선 전송은 그대로 두고 새 전송이 생겨 전부 다시 읽음
  const add = (rfqVendorId: string) => run('추가로 보낼 목록을 만들고 있어요.', list![0], async () => {
    if (!lineId) return
    const path = `/purchase-request-lines/${encodeURIComponent(lineId)}/erp-transfer-drafts`
    try {
      await api('POST', path, { body: { rfqVendorIds: [rfqVendorId] }, idempotencyKey: keyFor(keys, path + rfqVendorId + list!.length) })
    } finally {
      setTries((n) => n + 1)
    }
    return '추가로 보낼 목록을 만들었어요. 아직 보내지 않았어요.'
  }, unaddedOf)

  // U-131
  const send = (t: Transfer, { versionNo, payloadHash }: Targets) => run('ERP로 보내고 있어요.', t, async (path) => {
    const body = { versionNo, approvedPayloadHash: payloadHash }
    const { status } = await api<{ status: string }>('POST', `${path}/approve`, { body, idempotencyKey: keyFor(keys, path + JSON.stringify(body)) })
    return resentOf(status)
  }, unsentOf)

  const active = list?.some((t) => !['DONE', 'CLOSED'].includes(t.status)) ?? false
  const addable = active || !list || !lineId ? [] : addableOf(list)
  return (
    <section ref={box} tabIndex={-1} aria-labelledby={id}>
      <h3 id={id}>ERP 전송 결과</h3>
      <div role="status">
        {busy && <p className="note">{busy}</p>}
        {stale && !busy && <p className="err">ERP 접수 결과를 불러오지 못했어요.{list && ' 아래는 앞서 확인한 결과예요.'}</p>}
        {error && <p className="err">{error}</p>}
        {said && <p>{said}</p>}
        {list && !list.length && <p>ERP로 보낸 기록이 없어요.</p>}
      </div>
      {stale && <button type="button" className="btn btn-sec" disabled={!!busy} onClick={() => { box.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 불러오기</button>}
      {lineId && !!list?.length && <AfterQuotes lineId={lineId} latest={list[0].draftId} round={round} active={active} locked={!!busy} onChanged={() => { setSaid(undefined); setTries((n) => n + 1) }} onSignedOut={onSignedOut} />}
      {!!addable.length && (
        <div>
          <p>ERP 거래처로 등록된 것을 확인하지 못해 보내지 않은 업체가 있어요. 그사이 확인됐으면 추가로 보낼 수 있어요.</p>
          {addable.map((v) => <p key={v.rfqVendorId}><button type="button" className="btn btn-sec" disabled={!!busy} onClick={() => void add(v.rfqVendorId)}>{v.vendorName} 추가로 보낼 목록 만들기</button></p>)}
        </div>
      )}
      {list?.map((t, i) => (
        <div key={t.draftId} ref={t.draftId === draftId ? aimed : undefined}>
          <p>{list.length > 1 && t.approvedAt && `${whenOf(t.approvedAt)}에 승인한 전송. `}{stateOf(t)}</p>
          {!!t.receipts.length && (
            <ul>
              {t.receipts.map((r) => (
                <li key={r.handoffReceiptId}>
                  <p><b>{r.vendorName ?? '업체명 없음'}</b></p>
                  <p>{receiptOf(r)}</p>
                  {r.lastCheckedAt && <p className="note">마지막 확인 {whenOf(r.lastCheckedAt)}</p>}
                  {lineId && r.status === 'UNKNOWN' && <ReceiptForm receipt={r} locked={!!busy} onSave={(checked) => void settle(t, r, checked)} />}
                </li>
              ))}
            </ul>
          )}
          {t.status !== 'APPROVAL_WAIT' && !!t.excluded.length && <p className="note">보내지 않은 견적: {excludedOf(t).join(', ')}</p>}
          {lineId && openOf(t) && <button type="button" className="btn btn-sec" disabled={!!busy} onClick={() => void recheck(t)}>ERP에 다시 확인</button>}
          {lineId && i === 0 && !openOf(t) && ['CORRECTION_WAIT', 'REPLY_REVIEW_WAIT'].includes(t.status) && <button type="button" className="btn btn-sec" disabled={!!busy} onClick={() => void prepare(t)}>다시 보낼 견적 준비하기</button>}
          {lineId && i === 0 && t.status === 'APPROVAL_WAIT' && <ResendForm lineId={lineId} draftId={t.draftId} held={!!held} round={round} received={list.flatMap((t) => t.receipts).filter((r) => r.status === 'RECEIVED').map((r) => r.rfqVendorId)} locked={!!busy} onPrepare={() => void prepare(t)} onExclude={(found, out) => void exclude(t, found, out)} onSend={(found) => void send(t, found)} onSignedOut={onSignedOut} />}
        </div>
      ))}
    </section>
  )
}
