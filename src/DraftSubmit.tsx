import { useRef, useState } from 'react'
import type { ApiError } from './api'
import { whenOf } from './conversations'
import { nameOf, type Draft } from './draft'
import { keyFor } from './hold'
import { submissionOf, submitDraft, type Submission } from './submit'
import { useResult } from './useResult'

type Props = {
  draft: Draft
  locked: boolean // 답변을 받는 중이거나 저장하는 중
  onReload: () => void
  onSaving: (saving: boolean) => void
  onSignedOut: () => void
}

// 요청자가 여기서 누를 때만 ERP에 등록됨
export function DraftSubmit({ draft, locked, onReload, onSaving, onSignedOut }: Props) {
  const { purchaseRequestId, versionNo } = draft
  const [result, setResult] = useState<Submission & { versionNo: number; failed?: ApiError }>()
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null)
  const keys = useRef(new Map<string, string>())
  const known = result?.versionNo === versionNo ? result : undefined // 초안을 고치면 앞 버전의 결과는 버림
  const { box, live } = useResult((status?.error && status) || known)
  const state = known?.status ?? draft.status

  const run = async (submit: boolean) => {
    onSaving(true)
    setStatus({ text: submit ? 'ERP에 등록하고 있어요.' : '등록 결과를 확인하고 있어요.' })
    try {
      const { failed, now } = submit ? await submitDraft(purchaseRequestId, versionNo, keyFor(keys.current, String(versionNo))) : { now: await submissionOf(purchaseRequestId) }
      setResult(now && { ...now, versionNo, failed })
      if (now) {
        setStatus(null)
        if (now.status === 'CORRECTION_WAIT') keys.current.clear() // 등록되지 않은 것이 확인돼 새 요청으로 보냄
        return
      }
      setStatus({ text: failed?.message ?? '아직 등록되지 않았어요. 내용을 확인하고 다시 등록해 주세요.', error: true })
      if (failed?.code === 'VERSION_MISMATCH' || failed?.code === 'MISSING_REQUIRED') onReload()
    } catch {
      onSignedOut() // 로그인이 끝난 오류만 여기로 옴
    } finally {
      onSaving(false)
    }
  }

  const waiting = state === 'SUBMITTING' || state === 'RESULT_WAIT'
  const refused = state === 'CORRECTION_WAIT'
  // 백엔드가 같은 내용으로는 받지 않은 경우
  const fixFirst = known?.failed?.code === 'VERSION_MISMATCH' ? '고칠 내용을 말씀해 주시면 초안을 다시 만들어 드릴게요.' : known?.failed?.code === 'ERP_FORBIDDEN' ? 'ERP 담당자에게 구매요청 등록 권한을 확인해 주세요.' : ''
  return (
    <div className="submit" ref={box} tabIndex={-1} role="group" aria-label="ERP 등록">
      <div ref={live} role="status">
        {state === 'REGISTERED' && <p><b>ERP에 등록함{known?.erpPrNo && ` · ${known.erpPrNo}`}</b></p>}
        {!status && refused && <>
          <p><b>ERP에 등록되지 않았어요.</b></p>
          {known?.rejectReason && <p className="note">사유: {known.rejectReason}</p>}
          {known?.rejectedLines?.map((l) => <p key={l.purchaseRequestLineId} className="note">{nameOf(draft.lines.find((d) => d.purchaseRequestLineId === l.purchaseRequestLineId)) ?? '품목'}: {l.reason}</p>)}
          <p className="note">{fixFirst || '고칠 내용이 있으면 말씀해 주시고, 없으면 다시 등록해 주세요.'}</p>
        </>}
        {!status && waiting && <>
          <p><b>ERP의 등록 결과를 아직 확인하지 못했어요.</b></p>
          <p className="note">이미 등록됐을 수 있어 다시 보내지 않아요.{known?.lastCheckedAt && ` 마지막 확인: ${whenOf(known.lastCheckedAt)}`}</p>
        </>}
        {status && <p className={status.error ? 'err' : 'note'}>{status.text}</p>}
      </div>
      {(state === 'CONFIRM_WAIT' || (refused && !fixFirst)) && <button type="button" className="btn btn-pri" disabled={locked} onClick={(e) => { if (e.detail < 2) void run(true) }}>{refused ? 'ERP에 다시 등록' : 'ERP에 등록'}</button>}
      {waiting && <button type="button" className="btn btn-sec" disabled={locked} onClick={() => void run(false)}>등록 결과 확인</button>}
    </div>
  )
}
