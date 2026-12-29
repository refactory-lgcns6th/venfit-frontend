import { useId, useRef, useState } from 'react'
import { noticeRefusedOf, noticesOf, type Rfq } from './rfq'
import { keepUnsent, unsentOf } from './unsent'
import { useTask } from './useTask'

type Props = { empNo: string; rfq: Rfq; busy: boolean; onOpen: (mail: { vendorId: number; name: string; draftId: string }) => void; onChanged: () => void; onSignedOut: () => void }

// U-125. 삭제로 끝난 업무에서 견적요청을 보냈던 업체에 알리는 메일. 초안만 만들고 승인은 메일 창에서 함
export function NoticeSection({ empNo, rfq, busy, onOpen, onChanged, onSignedOut }: Props) {
  const path = `/rfqs/${encodeURIComponent(rfq.rfqId)}/notice-drafts`
  const vendors = noticesOf(rfq)
  const [picked, setPicked] = useState<string[]>([])
  const [reason, setReason] = useState(() => unsentOf(empNo, path))
  const box = useRef<HTMLElement>(null)
  const form = useRef<HTMLDialogElement>(null)
  const id = useId()
  const write = (text: string) => {
    setReason(text)
    keepUnsent(empNo, path, text)
  }
  const task = useTask<number>(path, {
    unsure: '통지 메일 초안을 다 썼는지 확인하지 못했어요.',
    halted: '통지 메일 초안을 끝까지 쓰지 못했어요. 업체를 골라 다시 만들어 주세요.',
    refusedOf: noticeRefusedOf,
    onEnd: (done) => {
      if (done) {
        setPicked([])
        write('')
      }
      onChanged()
    },
    onSignedOut,
  })
  const open = vendors.filter((v) => v.pickable)
  const chosen = open.filter((v) => picked.includes(v.rfqVendorId))
  const send = () => {
    form.current!.close()
    box.current!.focus({ preventScroll: true }) // 누른 버튼이 사라짐
    task.start({ rfqVendorIds: chosen.map((v) => v.rfqVendorId), reason: reason.trim() }, chosen.length)
  }

  return (
    <section ref={box} tabIndex={-1} aria-label="통지 메일">
      {open.length > 0 && <p>견적요청을 보낸 업체에 업무가 끝났다고 메일로 알릴 수 있어요.</p>}
      {vendors.map((v) => v.draftId && (
        <p className="note" key={v.rfqVendorId}>{v.name} 통지 메일 · {v.text} <button type="button" className="link" aria-label={`${v.name} 통지 메일 보기`} aria-haspopup="dialog" onClick={() => onOpen({ vendorId: v.vendorId, name: v.name, draftId: v.draftId! })}>메일 보기</button></p>
      ))}
      <div role="status">
        {task.task && !task.stuck && <p>{task.task.about}곳의 통지 메일 초안을 쓰고 있어요.</p>}
        {task.stuck && <p className="err">{task.stuck.text}</p>}
      </div>
      {task.stuck?.recheck && <button type="button" className="btn btn-sec" onClick={() => { box.current!.focus({ preventScroll: true }); task.recheck() }}>초안 다시 확인</button>}
      {!task.task && open.length > 0 && <button type="button" className="btn btn-sec" aria-haspopup="dialog" disabled={busy} onClick={() => form.current!.showModal()}>통지 메일 쓰기</button>}
      <dialog className="evidence" ref={form} aria-labelledby={id}>
        <header>
          <h2 id={id}>통지 메일 쓰기</h2>
          <button type="button" className="btn btn-sec" onClick={() => form.current!.close()}>닫기</button>
        </header>
        <div className="evidence-body">
          <form className="resolve" aria-labelledby={id} onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault() }} onSubmit={(e) => { e.preventDefault(); if (!busy) send() }}>
            <fieldset>
              <legend>알릴 업체</legend>
              {open.map((v) => (
                <label key={v.rfqVendorId}>
                  <input type="checkbox" checked={picked.includes(v.rfqVendorId)} onChange={(e) => setPicked(e.target.checked ? [...picked, v.rfqVendorId] : picked.filter((x) => x !== v.rfqVendorId))} />
                  <span>{v.name}{v.draftId && <span className="note">{v.text} · 다시 쓰면 새 내용으로 바뀌어요.</span>}</span>
                </label>
              ))}
            </fieldset>
            <div>
              <label htmlFor={id + 'why'}>업체에 알릴 사유</label>
              <input id={id + 'why'} required pattern=".*\S.*" title="사유를 써 주세요." maxLength={500} autoComplete="off" value={reason} onChange={(e) => write(e.target.value)} />
            </div>
            <p className="note">초안을 확인하고 승인하기 전에는 메일이 나가지 않아요. 이 메일이 ERP의 견적요청을 취소하지는 않아요. ERP에서 취소하기 전에 보내 주세요.</p>
            <button type="submit" className="btn btn-pri" disabled={!chosen.length} aria-disabled={busy}>{chosen.length ? `${chosen.length}곳 초안 만들기` : '업체를 골라 주세요'}</button>
          </form>
        </div>
      </dialog>
    </section>
  )
}
