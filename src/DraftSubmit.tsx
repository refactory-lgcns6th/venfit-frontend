import { useRef, useState } from 'react'
import type { ApiError } from './api'
import { whenOf } from './conversations'
import { nameOf, type Draft } from './draft'
import { keyFor } from './hold'
import { caughtUp, submissionOf, submitDraft, type Submission } from './submit'
import { useResult } from './useResult'

type Props = {
  draft: Draft
  outdated: boolean // 최신 내용을 불러오지 못함
  locked: boolean // 답변을 받는 중이거나 저장하는 중
  onReload: (until?: (d: Draft) => boolean) => Promise<Draft | undefined>
  onSaving: (saving: boolean) => void
  onSignedOut: () => void
}

const ENDED: Record<string, string> = { CANCELLED: '취소한 구매요청이에요.', DELETED: 'ERP에서 삭제된 구매요청이에요.' }

// 백엔드가 같은 내용으로는 받지 않는 경우 할 일
const FIX: Record<string, string> = { VERSION_MISMATCH: '고칠 내용을 말씀해 주시면 초안을 다시 만들어 드릴게요.', ERP_FORBIDDEN: 'ERP 담당자에게 구매요청 등록 권한을 확인해 주세요. 권한을 받은 뒤 다시 말씀해 주세요.' }

// 요청자가 여기서 누를 때만 ERP에 등록됨
export function DraftSubmit({ draft, outdated, locked, onReload, onSaving, onSignedOut }: Props) {
  const { purchaseRequestId, versionNo } = draft
  const [result, setResult] = useState<Submission & { versionNo: number; failed?: ApiError }>()
  const [status, setStatus] = useState<{ text: string; error?: boolean } | null>(null)
  const keys = useRef(new Map<string, string>())
  // 초안을 고치면 앞 버전의 결과는 버림. 등록이나 취소는 어느 버전이든 끝난 것이라 남김
  const known = result && (result.versionNo === versionNo || result.status === 'REGISTERED' || ENDED[result.status]) ? result : undefined
  const { box, live } = useResult((status?.error && status) || known)
  const state = known?.status ?? draft.status
  const refused = state === 'CORRECTION_WAIT'
  const waiting = state === 'SUBMITTING' || state === 'RESULT_WAIT'
  const unknown = !refused && !waiting && !ENDED[state] && !['DRAFTING', 'ANSWER_WAIT', 'CONFIRM_WAIT', 'REGISTERED'].includes(state)
  const fix = known?.failed && FIX[known.failed.code]

  const run = async (submit: boolean) => {
    onSaving(true)
    setStatus({ text: submit ? 'ERP에 등록하고 있어요.' : '등록 결과를 확인하고 있어요.' })
    try {
      const { failed, now } = submit ? await submitDraft(purchaseRequestId, versionNo, keyFor(keys.current, String(versionNo))) : { failed: undefined, now: await submissionOf(purchaseRequestId) }
      if (failed) setStatus({ text: '최신 내용을 확인하고 있어요.' })
      // 이번 요청으로 등록된 것이 확실하지 않으면 다른 창에서 바꿨을 수 있어, 초안도 다시 읽고 그 버전에 결과를 묶음
      const moved = failed?.code === 'VERSION_MISMATCH' || failed?.code === 'ALREADY_REGISTERED'
      const pending = now?.status === 'SUBMITTING' || now?.status === 'RESULT_WAIT'
      const next = moved || ((failed || !submit) && !pending) ? await onReload(moved || now?.status === 'REGISTERED' ? (d) => caughtUp(d, draft, now) : undefined) : undefined
      const seen = next?.versionNo ?? versionNo
      // 다시 등록하다 실패하면 조회된 거절이 앞선 요청의 것일 수 있음. 같은 요청 키를 그대로 둠
      const earlier = refused && now?.status === 'CORRECTION_WAIT' && failed && !FIX[failed.code] && failed.code !== 'IDEMPOTENCY_CONFLICT'
      if (now && !earlier) {
        setResult({ ...now, versionNo: seen, failed: seen === versionNo ? failed : undefined })
        setStatus(null)
        if (now.status === 'CORRECTION_WAIT') keys.current.clear() // 등록되지 않은 것이 확인돼 새 요청으로 보냄
      } else {
        if (!now) setResult(undefined)
        setStatus({ text: failed?.message ?? '아직 등록되지 않았어요. 내용을 확인해 주세요.', error: true })
      }
    } catch {
      onSignedOut() // 로그인이 끝난 오류만 여기로 옴
    } finally {
      onSaving(false)
    }
  }

  return (
    <div className="submit" ref={box} tabIndex={-1} role="group" aria-label="ERP 등록">
      <div ref={live} role="status">
        {state === 'REGISTERED' && <p><b>ERP에 등록함{known?.erpPrNo && ` · ${known.erpPrNo}`}</b></p>}
        {ENDED[state] && <p><b>{ENDED[state]}</b></p>}
        {!status && refused && <>
          <p><b>ERP에 등록되지 않았어요.</b></p>
          {known?.rejectReason && <p className="note">사유: {known.rejectReason}</p>}
          {known?.rejectedLines?.map((l) => <p key={l.purchaseRequestLineId} className="note">{nameOf(draft.lines.find((d) => d.purchaseRequestLineId === l.purchaseRequestLineId)) ?? '품목'}: {l.reason}</p>)}
          <p className="note">{fix || '고칠 내용이 있으면 말씀해 주시고, 없으면 다시 등록해 주세요.'}</p>
        </>}
        {!status && waiting && <>
          <p><b>ERP의 등록 결과를 아직 확인하지 못했어요.</b></p>
          <p className="note">이미 등록됐을 수 있어 다시 보내지 않아요.{known?.lastCheckedAt && ` 마지막 확인: ${whenOf(known.lastCheckedAt)}`}</p>
        </>}
        {!status && unknown && <p><b>등록 상태를 확인하지 못했어요.</b></p>}
        {status && <p className={status.error ? 'err' : 'note'}>{status.text}</p>}
        {outdated && <p className="err">최신 내용을 불러오지 못했어요. 위 내용은 예전 것일 수 있어요.</p>}
      </div>
      {outdated && <button type="button" className="btn btn-sec" disabled={locked} onClick={() => { box.current!.focus(); void onReload() }}>다시 불러오기</button>}
      {!outdated && (state === 'CONFIRM_WAIT' || (refused && !fix)) && <button type="button" className="btn btn-pri" disabled={locked} onClick={(e) => { if (e.detail < 2) void run(true) }}>{refused ? 'ERP에 다시 등록' : 'ERP에 등록'}</button>}
      {(waiting || unknown) && <button type="button" className="btn btn-sec" disabled={locked} onClick={() => void run(false)}>등록 결과 확인</button>}
    </div>
  )
}
