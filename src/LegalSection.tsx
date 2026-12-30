import { useEffect, useId, useRef, useState } from 'react'
import { factsOf, legalOf, legalRefusedOf, type Mail } from './mail'
import { keepUnsent, unsentOf } from './unsent'
import { useTask } from './useTask'

type Props = { empNo: string; path: string; mail: Mail; writable: boolean; locked: boolean; onReviewing: (reviewing: boolean) => void; onChanged: () => void; onSaid: (said?: { text: string; error: true }) => void; onAck: (note: string) => void; onSignedOut: () => void }

const HALTED = '법률 근거를 끝까지 검토하지 못했어요. 다시 검토해 주세요.'

// U-079, U-080. 단가를 낮춰 달라는 메일의 법률 근거. 검토도 사유 확인도 발송 승인이 아님
export function LegalSection({ empNo, path, mail, writable, locked, onReviewing, onChanged, onSaid, onAck, onSignedOut }: Props) {
  const target = `${path}/legal-review`
  const [note, setNote] = useState(() => unsentOf(empNo, target))
  const box = useRef<HTMLElement>(null)
  const id = useId()
  const { task, stuck: ended, start, recheck } = useTask<true>(target, {
    unsure: '법률 근거 검토가 끝났는지 확인하지 못했어요.',
    halted: HALTED,
    refusedOf: (e) => {
      const refused = legalRefusedOf(e)
      if (!refused.lost) onSaid({ text: refused.text, error: true }) // 메일을 다시 읽으면 이 영역이 새로 만들어지거나 사라짐
      return refused
    },
    onAccepted: onChanged, // 앞 결과가 지워짐
    onEnd: onChanged,
    onSignedOut,
    scope: mail.draftVersionId, // 검토하는 동안 고치면 새 판은 따로 검토함
  })
  const reviewing = !!task
  useEffect(() => {
    onReviewing(reviewing)
    return () => onReviewing(false)
  }, [reviewing])
  const { review, rating, asking, elsewhere, again, needsAck, acked } = legalOf(mail)
  const stuck = ended?.recheck || (ended?.text === HALTED && !review) ? ended : undefined
  const act = (go: () => void) => {
    onSaid()
    box.current!.focus({ preventScroll: true }) // 누른 버튼이 사라짐
    go()
  }
  const request = () => act(() => start({ versionNo: mail.versionNo, payloadHash: mail.payloadHash }, true))

  return (
    <section ref={box} tabIndex={-1} aria-labelledby={id}>
      <h3 id={id}>법률 근거 검토</h3>
      <div role="status">
        {task && !stuck && <p>{mail.holdReason ? '보류 중이라 법률 근거를 검토하지 않고 있어요. 재개하면 검토해요.' : '법률 근거를 검토하고 있어요.'}</p>}
        {stuck && <p className="err">{stuck.text}</p>}
        {!task && !stuck && elsewhere && <p>검토를 요청했고 아직 결과가 없어요.</p>}
        {!task && asking && !elsewhere && <p>단가를 낮춰 달라는 내용이 있어서 보내기 전에 법률 근거를 검토해야 해요.</p>}
      </div>
      {stuck?.recheck && <button type="button" className="btn btn-sec" onClick={() => act(recheck)}>검토 다시 확인</button>}
      {!task && elsewhere && <button type="button" className="btn btn-sec" disabled={locked} onClick={() => act(onChanged)}>검토 결과 확인</button>}
      {!task && writable && asking && <button type="button" className={`btn ${elsewhere ? 'btn-sec' : 'btn-pri'}`} disabled={locked} onClick={request}>{elsewhere ? '다시 검토하기' : '법률 근거 검토하기'}</button>}
      {review && !task && (
        <>
          <p><b>{rating}</b></p>
          <p className="mail-text">{review.reasonText}</p>
          {review.missingInfo.length > 0 && <><h4>더 확인할 정보</h4><ul>{review.missingInfo.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
          {review.revisionSuggestion && <><h4>고쳐 쓸 내용</h4><p className="mail-text">{review.revisionSuggestion}</p></>}
          {review.facts.length > 0 && <><h4>검토에 쓴 거래 내용</h4><dl>{factsOf(review.facts).map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl></>}
          <h4>근거 조문</h4>
          {!review.legalRefs.length && <p className="note">찾은 근거가 없어요.</p>}
          {review.legalRefs.map((r) => (
            <details key={r.legalChunkId}>
              <summary>{[r.docTitle, r.articleNo].filter(Boolean).join(' ')}</summary>
              <p className="mail-text">{r.excerpt}</p>
              <p className="note">{r.effectiveDate ? `${r.effectiveDate} 기준` : '기준일 확인 안 됨'} · {r.docVersion}{/^https?:\/\//.test(r.sourceUrl ?? '') && <> · <a href={r.sourceUrl!} target="_blank" rel="noreferrer">원문 보기</a></>}</p>
            </details>
          ))}
          <p className="note">법률 자문이 아니라 참고용 검토예요.</p>
          {acked && <p>사유를 확인했어요.</p>}
          {needsAck && writable && (
            <form className="resolve" aria-label="사유 확인" onSubmit={(e) => { e.preventDefault(); if (!locked) act(() => onAck(note.trim())) }}>
              <div>
                <label htmlFor={id + 'note'}>메모 (선택)</label>
                <textarea id={id + 'note'} rows={2} maxLength={1000} value={note} readOnly={locked} onChange={(e) => { setNote(e.target.value); keepUnsent(empNo, target, e.target.value) }} />
              </div>
              <button type="submit" className="btn btn-pri" disabled={locked}>사유를 확인했어요</button>
              <p className="note">확인한 뒤 메일을 따로 승인해야 나가요.</p>
            </form>
          )}
          {again && writable && (
            <>
              <p className="note">{acked ? '다시 검토하면 지금 결과와 사유 확인이 없어져요.' : '다시 검토하면 지금 결과가 없어져요.'}</p>
              <button type="button" className="btn btn-sec" disabled={locked} onClick={request}>다시 검토하기</button>
            </>
          )}
        </>
      )}
    </section>
  )
}
