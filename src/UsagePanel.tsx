import { useEffect, useId, useRef, useState } from 'react'
import { api, goneOf, requestIdOf, type ApiError, type Gone } from './api'
import { usageOf, type Usage } from './usage'

type Props = { prNo: string; lineId: string; onClose: () => void; onSignedOut: () => void }

// U-112. 구매요청 전체에서 쓴 AI 사용량과 한도
export function UsagePanel({ prNo, lineId, onClose, onSignedOut }: Props) {
  const [usage, setUsage] = useState<Usage>()
  const [failed, setFailed] = useState<{ gone?: Gone }>()
  const [tries, setTries] = useState(0)
  const box = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => { box.current!.showModal() }, [])
  useEffect(() => {
    const stop = new AbortController()
    const { signal } = stop
    setFailed(undefined)
    requestIdOf(prNo, signal).then((request) => api<Usage>('GET', `/purchase-requests/${encodeURIComponent(request)}/usage`, { signal })).then(
      setUsage,
      (e: ApiError) => {
        if (signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        setFailed({ gone: goneOf(e, 'AI 사용량을') })
      },
    )
    return () => stop.abort()
  }, [prNo, tries])

  const { stop, total, searched, models } = usage ? usageOf(usage, lineId) : {}
  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>AI 사용량</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
        <div role="status">
          {!usage && !failed && <p className="note">AI 사용량을 불러오고 있어요.</p>}
          {failed && <p className="err">{failed.gone?.text ?? 'AI 사용량을 불러오지 못했어요.'}</p>}
          {stop && <p className="err">{stop}</p>}
          {models?.length === 0 && <p className="note">아직 AI를 쓰지 않았어요.</p>}
        </div>
        {failed && (!failed.gone || failed.gone.again) && <button type="button" className="btn btn-sec" onClick={() => { body.current!.focus({ preventScroll: true }); setTries((n) => n + 1) }}>다시 확인</button>}
        {models && (
          <>
            <dl>
              <div><dt>전체 비용</dt><dd>{total}<span>이 구매요청의 모든 품목을 더한 값</span></dd></div>
              {searched && <div><dt>추가 조사</dt><dd>{searched}<span>이 품목의 업체 정보를 더 찾은 횟수</span></dd></div>}
            </dl>
            {models.map((m) => (
              <section key={m.id}>
                <h3>{m.id}</h3>
                {m.reached && <p>{m.reached}</p>}
                <dl>
                  <div><dt>호출</dt><dd>{m.calls}</dd></div>
                  <div><dt>토큰</dt><dd>{m.tokens}<span>{m.split}</span></dd></div>
                  <div><dt>비용</dt><dd>{m.cost}</dd></div>
                </dl>
              </section>
            ))}
          </>
        )}
      </div>
    </dialog>
  )
}
