import { useEffect, useId, useRef, useState } from 'react'
import { api, goneOf, type ApiError, type Gone } from './api'
import { whenOf } from './conversations'
import { specValueOf } from './draft'
import { TradeHistory } from './TradeHistory'
import { VendorDetail } from './VendorDetail'
import { ERP, evidenceOf, judgmentsOf, SPEC_RESULT, DIG_NOTE, unknownsOf, type Evidence, type Run, type Vendor } from './recommend'

type Props = { lineId: string; run: Run; vendor: Vendor; busy: boolean; /* 표를 다시 읽는 중 */ onDig?: (metaCodes: string[]) => void; /* 지금 조사를 요청할 수 있을 때만 있음 */ onGone: () => void; /* 표도 볼 수 없게 됐을 수 있음 */ onClose: () => void; onSignedOut: () => void }

// U-041. 표에서 보던 추천 결과의 근거를 보여 주려고 evalRunId를 함께 보냄
export function EvidencePanel({ lineId, run: { evalRunId, criteria }, vendor, busy, onDig, onGone, onClose, onSignedOut }: Props) {
  const [found, setFound] = useState<Evidence>()
  const [state, setState] = useState<'loading' | 'done' | 'failed'>('loading')
  const [gone, setGone] = useState<Gone>()
  const [tries, setTries] = useState(0)
  const [picked, setPicked] = useState<string[]>([])
  const box = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const veiled = useRef(false) // 표도 가리게 했음. 다시 보이면 표도 다시 읽음
  const id = useId()

  useEffect(() => { box.current!.showModal() }, [])
  useEffect(() => {
    const stop = new AbortController()
    setState('loading')
    api<Evidence>('GET', `/purchase-request-lines/${encodeURIComponent(lineId)}/recommendation/vendors/${vendor.vendorId}?${new URLSearchParams({ evalRunId })}`, { signal: stop.signal }).then(
      (data) => {
        setFound(data)
        setGone(undefined)
        setState('done')
        if (veiled.current) onGone()
        veiled.current = false
      },
      (e: ApiError) => {
        if (stop.signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        const gone = goneOf(e, '이 근거를')
        setGone(gone)
        setState('failed')
        if (!gone) return
        setFound(undefined)
        veiled.current = true
        onGone()
      },
    )
    return () => stop.abort()
  }, [lineId, evalRunId, vendor.vendorId, tries])

  const judgments = found && judgmentsOf(found, vendor, criteria)
  const unknowns = judgments ? unknownsOf(judgments, criteria) : []
  const chosen = picked.filter((code) => unknowns.some((u) => u.metaCode === code)) // 다시 읽는 사이 확인된 조건은 뺌
  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>{vendor.vendorName ?? '업체명 없음'} 추천 근거</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        <div role="status">
          {state === 'loading' && <p className="note">근거를 불러오고 있어요.</p>}
          {state === 'failed' && <p className="err">{gone?.text ?? (found ? '최신 근거를 불러오지 못했어요.' : '근거를 불러오지 못했어요.')}</p>}
          {found?.isRefreshing && <p>이 업체의 근거를 새로 모으고 있어요. 아래 내용이 바뀔 수 있어요.</p>}
        </div>
        {(!gone || gone.again) && (state === 'failed' || found?.isRefreshing) && <button type="button" className="btn btn-sec" disabled={state === 'loading'} onClick={() => { body.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 확인</button>}
        {found && judgments && (
          <>
            <dl>
              <div><dt>평가 당시 업체명</dt><dd>{found.vendorNameAtEvaluation ?? '확인 안 됨'}</dd></div>
              <div><dt>영업 상태</dt><dd>{found.bizStatus ?? '확인 안 됨'}{found.bizStatusAsOf && <span>{whenOf(found.bizStatusAsOf)} 확인</span>}</dd></div>
              <div><dt>ERP 거래</dt><dd>{ERP[found.erpTradingStatus ?? ''] ?? '확인 안 됨'}</dd></div>
              {found.itemMatch && <div><dt>비교한 품목</dt><dd>{found.itemMatch.internalName}{found.itemMatch.vendorRaw && <span>업체 표기: {found.itemMatch.vendorRaw}</span>}</dd></div>}
            </dl>
            <section>
              <h3>스펙 비교</h3>
              {found.specMatches.length ? (
                <ul>
                  {found.specMatches.map((s, i) => (
                    <li key={i}>
                      <p><b>{s.specName}</b><span className={`verdict ${s.result}`}>{SPEC_RESULT[s.result]}</span></p>
                      <p>요청 {s.requested ? specValueOf(s.requested) : '없음'}{(s.vendorValue || s.result === 'UNKNOWN') && ` · 업체 ${s.vendorValue?.rawValue ?? '확인 안 됨'}`}</p>
                      {!s.vendorValue && s.result !== 'UNKNOWN' && <p className="note">업체 값이 하나로 남아 있지 않아요. 아래 판정 근거를 확인해 주세요.</p>}
                      {s.reviewRequired && <p className="note">담당자가 한 번 더 확인해야 해요.</p>}
                    </li>
                  ))}
                </ul>
              ) : <p className="note">{vendor.specMatch === 'PENDING' ? '스펙 대조를 마치지 못했어요. 맞지 않는다는 뜻은 아니에요.' : '비교한 스펙이 없어요.'}</p>}
            </section>
            <section>
              <h3>조건별 판정</h3>
              {judgments.length ? (
                <ul>
                  {judgments.map((j, i) => (
                    <li key={i}>
                      <p><b>{j.label}</b><span className={`verdict ${j.verdict}`}>{j.result}</span></p>
                      {j.reason && <p>{j.reason}</p>}
                      {j.missing && <p className="note">{j.missing}</p>}
                      {j.validUntil && <p className="note">근거 유효기간: {j.validUntil}까지</p>}
                      {j.limited && <p className="note">일부 모델이나 사업장에만 적용되는 판정이에요.</p>}
                      {j.evidences.map((e) => {
                        const { href, host, text } = evidenceOf(e)
                        return (
                          <div className="source" key={e.evidenceId}>
                            {e.snippet && <p>“{e.snippet}”</p>}
                            <p className="note">{href && <a href={href} target="_blank" rel="noreferrer">{host}<span className="sr"> 새 창</span></a>}{href && text && ' · '}{text || !href && '출처 정보 없음'}</p>
                          </div>
                        )
                      })}
                    </li>
                  ))}
                </ul>
              ) : <p className="note">판정한 조건이 없어요.</p>}
            </section>
            {onDig && !!unknowns.length && (
              <section>
                <h3>더 조사할 조건</h3>
                <form className="resolve" aria-label="더 조사하기" onSubmit={(e) => {
                  e.preventDefault()
                  if (busy) return
                  box.current!.close() // 열려 있으면 표로 초점을 옮길 수 없음
                  onDig(chosen)
                }}>
                  <fieldset>
                    <legend className="sr">더 조사할 조건</legend>
                    {unknowns.map(({ metaCode, items }) => (
                      <label key={metaCode}>
                        <input type="checkbox" checked={picked.includes(metaCode)} onChange={(e) => setPicked(e.target.checked ? [...picked, metaCode] : picked.filter((x) => x !== metaCode))} />
                        <span>{items.map((u, i) => <span key={i}>{u.label}<span className="note">{u.text}</span></span>)}</span>
                      </label>
                    ))}
                  </fieldset>
                  <p className="note">{DIG_NOTE}</p>
                  <button type="submit" className="btn btn-sec" disabled={!chosen.length} aria-disabled={busy}>{chosen.length ? `${chosen.length}개 더 조사하기` : '조건을 골라 주세요'}</button>
                </form>
              </section>
            )}
          </>
        )}
        {!gone && <VendorDetail vendorId={vendor.vendorId} onSignedOut={onSignedOut} />}
        {!gone && <TradeHistory lineId={lineId} vendorId={vendor.vendorId} onSignedOut={onSignedOut} />}
        <p className="note">현재 단가, 납기, 공급 가능 수량은 견적요청으로 확인해요.</p>
      </div>
    </dialog>
  )
}
