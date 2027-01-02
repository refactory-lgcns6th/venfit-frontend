import { useEffect, useId, useRef } from 'react'
import { TransferSection } from './TransferSection'

type Props = { draftId: string; onClose: () => void; onSignedOut: () => void } &
  ({ lineId: string; held: boolean } | { lineId?: never; held?: never })

// 알림에서 바로 여는 ERP 전송 결과(U-097). 견적 비교 창을 거치지 않음
export function TransferPanel({ lineId, draftId, held, onClose, onSignedOut }: Props) {
  const box = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => { box.current!.showModal() }, [])
  return (
    <dialog className="evidence" ref={box} aria-labelledby={id} onClose={onClose}>
      <header>
        <h2 id={id}>ERP 전송</h2>
        <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
      </header>
      <div className="evidence-body" tabIndex={0} role="group" aria-labelledby={id}>
        <TransferSection lineId={lineId} draftId={draftId} held={held} onSignedOut={onSignedOut} />
      </div>
    </dialog>
  )
}
