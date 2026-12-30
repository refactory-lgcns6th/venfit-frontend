import { useEffect, useRef, useState } from 'react'
import { api, type ApiError } from './api'
import { noticeOf, type Mail } from './mail'
import { mailOf, mailRejectedOf, type Sync, type Vendor, type Written } from './nego'
import { useTask } from './useTask'

type Props = { versionId: string; draft: Vendor['mail']; sync: Sync; held: boolean; readOnly: boolean; onOpen: (draftId: string) => void; onChanged: () => void; onSignedOut: () => void }

// 승인한 목표로 협상 메일 초안을 쓰게 함(U-078). 메일은 메일 창에서 따로 승인해야 나감
export function NegotiationMail({ versionId, draft, sync, held, readOnly, onOpen, onChanged, onSignedOut }: Props) {
  const [written, setWritten] = useState<Written>()
  const [opened, setOpened] = useState<string>() // 메일 창에서 본 초안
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
    api<Mail>('GET', `/mail-drafts/${encodeURIComponent(draftId!)}`, { signal: stop.signal }).then((m) => { const { empty, rejected } = noticeOf(m); setWritten({ status: m.status, empty, rejected }) }, (e: ApiError) => {
      if (stop.signal.aborted) return
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      setFailed(true)
    })
    return () => stop.abort()
  }, [unsure, draft, tries]) // draft는 U-022를 읽을 때마다 새 값이라, 상태가 그대로여도 다시 읽음

  const { text, viewable, creatable } = mailOf(draft, written)
  const checking = unsure && !written
  const broken = !writing.task && ((unsure && failed) || sync === 'failed')
  return (
    <section ref={box} tabIndex={-1} aria-label="협상 메일">
      <h3>협상 메일</h3>
      <div role="status">
        {writing.task && !writing.stuck && <p>{held ? '보류 중이라 협상 메일 초안을 쓰지 않고 있어요. 재개하면 써요.' : '협상 메일 초안을 쓰고 있어요.'}</p>}
        {writing.stuck && <p className="err">{writing.stuck.text}</p>}
        {broken && <p className="err">협상 메일 초안을 확인하지 못했어요.</p>}
        {!writing.task && !writing.stuck && !broken && (text ? <p>{text}</p> : (checking || sync === 'reading') && <p className="note">협상 메일 초안을 확인하고 있어요.</p>)}
      </div>
      {(broken || writing.stuck?.recheck) && <button type="button" className="btn btn-sec" onClick={() => {
        box.current!.focus({ preventScroll: true })
        if (writing.stuck?.recheck) writing.recheck()
        else if (sync === 'failed') onChanged()
        else setTries((n) => n + 1)
      }}>다시 확인</button>}
      {/* 거절한 뒤 다시 확인하는 동안에도 남겨, 메일 창을 닫으면 초점이 돌아오게 함 */}
      {!writing.task && (viewable || (checking && opened === draftId)) && <button type="button" className="btn btn-sec" aria-haspopup="dialog" onClick={() => { setOpened(draftId); onOpen(draftId!) }}>협상 메일 보기</button>}
      {!writing.task && !readOnly && sync === 'done' && creatable && <button type="button" className="btn btn-pri" onClick={() => {
        box.current!.focus({ preventScroll: true }) // 접수하는 동안 누른 버튼이 사라짐
        writing.start(undefined, true)
      }}>{draft?.status === 'DONE' ? '협상 메일 한 번 더 쓰기' : '협상 메일 초안 만들기'}</button>}
    </section>
  )
}
