import { useEffect, useRef, useState } from 'react'
import { api, type ApiError } from './api'
import type { Mail } from './mail'
import { mailOf, mailRejectedOf, type Vendor } from './nego'
import { useTask } from './useTask'

type Props = { versionId: string; draft: Vendor['mail']; readOnly: boolean; onOpen: (draftId: string) => void; onChanged: () => void; onSignedOut: () => void }

// 승인한 목표로 협상 메일 초안을 쓰게 함(U-078). 메일은 메일 창에서 따로 승인해야 나감
export function NegotiationMail({ versionId, draft, readOnly, onOpen, onChanged, onSignedOut }: Props) {
  const [written, setWritten] = useState<boolean>() // 작성 중인 초안에 글이 있는지. 거절한 초안도 작성 중으로 옴
  const [failed, setFailed] = useState(false)
  const [tries, setTries] = useState(0)
  const box = useRef<HTMLElement>(null)
  const writing = useTask<true>(`/negotiation-targets/${encodeURIComponent(versionId)}/drafts`, {
    unsure: '협상 메일 초안을 다 썼는지 확인하지 못했어요.',
    halted: '협상 메일 초안을 끝까지 쓰지 못했어요. 다시 만들어 주세요.',
    refusedOf: mailRejectedOf,
    onAccepted: onChanged,
    onEnd: onChanged,
    onSignedOut,
  })
  const unsure = draft?.status === 'WRITING' && !writing.task
  const draftId = draft?.draftId

  // U-052
  useEffect(() => {
    if (!unsure) return
    const stop = new AbortController()
    setWritten(undefined)
    setFailed(false)
    api<Mail>('GET', `/mail-drafts/${encodeURIComponent(draftId!)}`, { signal: stop.signal }).then((m) => setWritten(m.versionNo > 0), (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      setFailed(true)
    })
    return () => stop.abort()
  }, [unsure, draftId, tries])

  const { text, viewable, creatable } = mailOf(draft, written)
  return (
    <section ref={box} tabIndex={-1} aria-label="협상 메일">
      <h3>협상 메일</h3>
      <div role="status">
        {writing.task && !writing.stuck && <p>협상 메일 초안을 쓰고 있어요.</p>}
        {writing.stuck && <p className="err">{writing.stuck.text}</p>}
        {failed && <p className="err">협상 메일 초안을 확인하지 못했어요.</p>}
        {!writing.task && !writing.stuck && !failed && text && <p>{text}</p>}
      </div>
      {(failed || writing.stuck?.recheck) && <button type="button" className="btn btn-sec" onClick={() => {
        box.current!.focus({ preventScroll: true })
        if (writing.stuck?.recheck) writing.recheck()
        else setTries((n) => n + 1)
      }}>다시 확인</button>}
      {!writing.task && viewable && <button type="button" className="btn btn-sec" aria-haspopup="dialog" onClick={() => onOpen(draft!.draftId)}>협상 메일 보기</button>}
      {!writing.task && !readOnly && creatable && <button type="button" className="btn btn-pri" onClick={() => {
        box.current!.focus({ preventScroll: true }) // 접수하는 동안 누른 버튼이 사라짐
        writing.start(undefined, true)
      }}>{draft?.status === 'DONE' ? '협상 메일 한 번 더 쓰기' : '협상 메일 초안 만들기'}</button>}
    </section>
  )
}
