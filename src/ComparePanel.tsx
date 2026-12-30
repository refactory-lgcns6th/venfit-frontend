import { useEffect, useId, useRef, useState } from 'react'
import { api, apiPage, goneOf, type ApiError, type Gone } from './api'
import { amountFrom, cellsOf, matchOf, summaryOf, type Comparison } from './compare'
import { whenOf } from './conversations'
import { amount, specsOf } from './draft'
import type { Hold } from './hold'
import { MailPanel } from './MailPanel'
import type { Sync, Vendor } from './nego'
import { NegotiationSection } from './NegotiationSection'
import { day, type Quote } from './quote'
import { ReviewSection } from './ReviewSection'
import { dateOf } from './rfq'
import { TargetPanel } from './TargetPanel'
import { useDownload } from './useDownload'

type Props = { empNo: string; lineId: string; frozen: boolean; /* 새로 계산할 수 없는 업무 */ onGone: () => void; onClose: () => void; onSignedOut: () => void }

const FROZEN: Record<string, string> = { ALREADY_SELECTED: '업체를 이미 선정해', LINE_CLOSED: '끝난 업무라' }

// U-072. 견적과 가정 발주일이 그대로면 서버가 새로 만들지 않고 앞서 만든 비교표를 돌려줌
export function ComparePanel({ empNo, lineId, frozen, onGone, onClose, onSignedOut }: Props) {
  const [found, setFound] = useState<Comparison | null>() // null이면 만든 비교표가 없음
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading')
  const [error, setError] = useState<string>()
  const [gone, setGone] = useState<Gone>()
  const [locked, setLocked] = useState(frozen ? '새로 계산할 수 없는 업무라' : undefined)
  const [typed, setTyped] = useState<string>() // 없으면 비교표의 가정 발주일을 보여 줌
  const [asked, setAsked] = useState<{ date?: string }>({}) // 처음에는 서버가 오늘로 계산함
  const [reason, setReason] = useState('') // 최종 검토를 먼저 진행하는 이유
  const [sending, setSending] = useState(false) // 업체를 선정하는 중
  const [said, setSaid] = useState<string>() // 선정한 결과나 거절된 이유. 비교표를 다시 계산하지 못해도 남김
  const [talks, setTalks] = useState(0) // 협상 상태가 바뀌었을 수 있을 때마다 늘어남
  const [vendors, setVendors] = useState<Vendor[]>()
  const [sync, setSync] = useState<Sync>('reading')
  const [hold, setHold] = useState<Hold>() // 보류 중이면 있음
  const [targetId, setTargetId] = useState<string>() // 협상 목표를 보는 업체
  const [mailId, setMailId] = useState<string>() // 보고 있는 협상 메일
  const [quotes, setQuotes] = useState<Record<string, Quote | null>>() // 비교한 견적(U-070). null이면 불러오지 못함
  const file = useDownload(onSignedOut)
  const target = vendors?.find((v) => v.rfqVendorId === targetId)
  const box = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const veiled = useRef(false) // 표도 가리게 했음. 다시 보이면 표도 다시 읽음
  const id = useId()
  const path = `/purchase-request-lines/${encodeURIComponent(lineId)}/comparisons`

  const lock = (code: string) => {
    setLocked(FROZEN[code])
    setSaid(undefined) // 앞서 거절된 안내가 맞지 않게 됨
    if (code === 'LINE_CLOSED') onGone() // 뒤의 표도 끝난 업무로 바꿈
  }
  useEffect(() => { box.current!.showModal() }, [])
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    const last = async () => {
      const { items } = await apiPage<{ quoteComparisonId: string }>(`${path}?latest=true`, { signal })
      return items[0] ? api<Comparison>('GET', `/comparisons/${encodeURIComponent(items[0].quoteComparisonId)}`, { signal }) : null
    }
    setState('loading')
    setError(undefined)
    void (locked ? last() : api<Comparison>('POST', path, { body: { assumedOrderDate: asked.date }, signal }).catch((e: ApiError) => {
      if (signal.aborted || !FROZEN[e.code]) throw e
      lock(e.code)
      return last()
    })).then(
      (data) => {
        if (signal.aborted) return
        setFound(data)
        setTyped(undefined)
        setGone(undefined)
        setState('done')
        if (veiled.current) onGone()
        veiled.current = false
      },
      (e: ApiError) => {
        if (signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        setState('failed')
        if (e.code === 'NO_VALID_QUOTE') {
          setFound(undefined)
          setGone(undefined)
          if (veiled.current) onGone()
          veiled.current = false
          return setError('아직 받은 견적이 없어 비교할 수 없어요.')
        }
        const gone = goneOf(e, '이 비교표를')
        setGone(gone)
        setError(gone?.text ?? (e.code === 'VALIDATION_FAILED' ? e.message : '비교표를 불러오지 못했어요.'))
        if (!gone) return
        setFound(undefined)
        veiled.current = true
        onGone()
      },
    )
    return () => stop.abort()
  }, [path, asked]) // locked가 바뀐 것만으로 다시 읽지 않음

  useEffect(() => {
    if (!found) return
    const stop = new AbortController()
    const { signal } = stop
    setQuotes(undefined)
    void Promise.all([...new Set(found.rows.flatMap((r) => r.quoteId ?? []))].map((id) =>
      api<Quote>('GET', `/quotes/${encodeURIComponent(id)}`, { signal }).catch((e: ApiError) => {
        if (!signal.aborted && e.code === 'AUTH_REQUIRED') onSignedOut()
        return null
      }).then((q) => [id, q] as const))).then((all) => { if (!signal.aborted) setQuotes(Object.fromEntries(all)) })
    return () => stop.abort()
  }, [found])

  const again = (date?: string, why?: string) => {
    body.current!.focus({ preventScroll: true }) // 계산하는 동안 누른 버튼을 쓸 수 없음
    setSaid(why)
    setAsked({ date })
  }
  const talked = () => {
    setTalks((n) => n + 1)
    setSync('reading')
    onGone() // 뒤의 표에도 협상 상태가 나옴
  }
  const specs = specsOf(found?.item.specs)
  const today = dateOf(new Date())
  return (
    <>
    <dialog className="evidence wide" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>견적 비교</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        <div role="status">
          {state === 'loading' && <p className="note">견적을 비교하고 있어요.</p>}
          {error && <p className="err">{error}</p>}
          {hold && <p>보류 중이에요.{hold.reason && ` 사유: ${hold.reason}`}</p>}
          {said && <p>{said}</p>}
          {state === 'done' && found && <p>{summaryOf(found.rows)}</p>}
          {state === 'done' && locked && <p>{locked} {found ? '마지막으로 만든 비교표를 보여 드려요.' : '비교표를 새로 만들 수 없어요. 만들어 둔 비교표도 없어요.'}</p>}
        </div>
        {state === 'failed' && (!gone || gone.again) && <button type="button" className="btn btn-sec" disabled={sending} onClick={() => again(asked.date, said)}>다시 확인</button>}
        {found && (
          <>
            <dl>
              <div><dt>품목</dt><dd>{found.item.itemName ?? '품목명 없음'}{found.item.erpItemCode && ` (${found.item.erpItemCode})`}{specs && <span>{specs}</span>}</dd></div>
              <div><dt>요청 수량</dt><dd>{amount(found.basisQty, found.basisUom)}</dd></div>
              <div><dt>희망 입고일</dt><dd>{found.requestedDeliveryDate ? day(found.requestedDeliveryDate) : '정하지 않음'}</dd></div>
              <div><dt>가정 발주일</dt><dd>{day(found.assumedOrderDate)}</dd></div>
            </dl>
            {!locked && (
              <form onSubmit={(e) => { e.preventDefault(); again(typed ?? found.assumedOrderDate) }}>
                <div>
                  <label htmlFor={id + 'date'}>가정 발주일 바꾸기</label>
                  <input id={id + 'date'} type="date" required max="9999-12-31" value={typed ?? found.assumedOrderDate} onChange={(e) => setTyped(e.target.value)} />
                </div>
                <button type="submit" className="btn btn-sec" disabled={state === 'loading' || sending}>다시 계산</button>
              </form>
            )}
            <div className="tbl-wrap">
              <table>
                <thead><tr><th>업체</th><th>최종 금액</th><th>예상 입고일</th><th>조건</th></tr></thead>
                <tbody>
                  {found.rows.map((r) => {
                    const c = cellsOf(r, found.basisUom, today)
                    const q = r.quoteId ? quotes?.[r.quoteId] : undefined
                    const match = matchOf(r, q)
                    const from = amountFrom(r, q)
                    const name = `${r.vendorName ?? '업체명 없음'} 견적서`
                    return (
                      <tr key={r.quoteComparisonRowId}>
                        <th scope="row">{r.vendorName ?? '업체명 없음'}<span className="going">{c.standing}</span>{r.rawItemText && <span className="going">업체 표기: {r.rawItemText}</span>}{match && <span className="going">{match}</span>}</th>
                        <td>{c.amount}{c.unitPrice && <span>{c.unitPrice}</span>}{from && <span className="going">{from}</span>}
                          {/* 메일 본문만으로 읽은 견적은 받을 원본이 없음 */}
                          {(q === null || q?.sourceDocId) && <span><button type="button" className="link" aria-label={`${name} 원본 내려받기`} aria-disabled={file.busy} onClick={() => void file.take(`/quotes/${encodeURIComponent(r.quoteId!)}/source?format=pdf`, name)}>견적서 원본 내려받기</button></span>}
                        </td>
                        <td>{c.arrival}{c.meets && <span className="going">{c.meets}</span>}{c.basis && <span className="going">{c.basis}</span>}</td>
                        <td className="why">{c.terms.length ? c.terms.map((t) => <span key={t}>{t}</span>) : '-'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            {file.status}
            {quotes && Object.values(quotes).includes(null) && <p className="note">일부 견적은 금액의 원문 위치와 담당자가 확인한 근거를 불러오지 못했어요.</p>}
            <p className="note">업체가 제시한 최종 금액만 비교하고 단가는 참고로 보여 드려요.{found.rows.some((r) => r.arrivalBasis?.kind === 'BUSINESS_DAYS' && r.expectedArrivalDate) && ` 영업일 계산에 쓴 달력: ${found.calendarKey}`}</p>
            <p className="note">{whenOf(found.createdAt)}에 만든 비교표</p>
            <NegotiationSection lineId={lineId} comparisonId={found.quoteComparisonId} ready={found.rows.filter((r) => r.inclusion === 'INCLUDED').map((r) => r.rfqVendorId)} locked={!!locked} waiting={state === 'loading' || sending} changes={talks} vendors={vendors} sync={sync} hold={hold} onHeld={setHold} onSync={setSync} onVendors={setVendors} onOpen={setTargetId} onChanged={talked} onSignedOut={onSignedOut} />
            {/* 협상을 시작하면 서버가 앞서 만든 검토판을 쓰지 않아, 협상 중인 업체가 바뀔 때만 새로 엶 */}
            <ReviewSection key={[found.quoteComparisonId, !!locked, ...(vendors ?? []).filter((v) => v.negotiating).map((v) => v.rfqVendorId)].join()} lineId={lineId} comparisonId={found.quoteComparisonId} locked={!!locked} held={!!hold} ready={found.rows.some((r) => r.inclusion === 'INCLUDED')} waiting={state === 'loading'} reason={reason} onReason={setReason} onRefused={(code, why) => {
              if (FROZEN[code]) {
                body.current!.focus({ preventScroll: true }) // 누른 버튼이 사라짐
                lock(code) // 조건이 같으면 서버가 비교표는 그대로 돌려주므로 다시 요청하지 않음
              }
              else if (code === 'REVIEW_VERSION_STALE') again(found.assumedOrderDate, why ?? '그사이 견적이 바뀌었어요. 비교표에서 바뀐 견적을 확인해 주세요.')
              else if (code === 'NOT_FOUND') again(found.assumedOrderDate, why)
              else return false
              return true
            }} onSending={(now) => { setSending(now); if (now) setSaid(undefined) }} onSelected={(text) => {
              onGone() // 뒤의 표와 진행 상태도 바뀜
              if (!body.current) return // 그사이 창을 닫음
              lock('ALREADY_SELECTED')
              setSaid(text)
              body.current.focus()
              body.current.scrollTop = 0
            }} onSignedOut={onSignedOut} />
          </>
        )}
      </div>
    </dialog>
    {/* 창 안에 두면 바깥 창의 모양과 onClose를 물려받음 */}
    {target && <TargetPanel empNo={empNo} vendor={target} sync={sync} held={!!hold} readOnly={!!locked} changes={talks} onMail={setMailId} onChanged={talked} onClose={() => {
      setTargetId(undefined)
      if (!document.activeElement?.matches('.evidence .link')) body.current?.focus({ preventScroll: true }) // 협상이 끝나 누른 버튼이 사라짐
    }} onSignedOut={onSignedOut} />}
    {target && mailId && <MailPanel empNo={empNo} name={target.name} what="협상" draftId={mailId} readOnly={!!locked} onSent={talked} onClose={() => {
      setMailId(undefined)
      talked() // 고쳐 저장하면 초안의 상태가 바뀜
    }} onSignedOut={onSignedOut} />}
    </>
  )
}
