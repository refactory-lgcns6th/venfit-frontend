import { useRef, useState } from 'react'
import { goneOf } from './api'
import { nameOf, type Draft, type DraftEdit, type DraftLine } from './draft'
import { DraftItem } from './DraftItem'
import { DraftSubmit } from './DraftSubmit'
import { standingOf, type Result } from './submit'

type Props = {
  draft?: Draft // 없으면 아직 불러오는 중
  failed?: string // 최신 내용을 불러오지 못한 오류 코드
  locked: boolean // 답변을 받는 중이거나 저장하는 중
  edit?: DraftEdit
  onEdit: (edit?: DraftEdit) => void
  onReload: (until?: (d: Draft) => boolean) => Promise<Draft | undefined>
  onSaved: (lineId: string, saved: { versionNo: number; line?: Partial<DraftLine> }) => void
  onSaving: (saving: boolean) => void
  onStatus: (seen?: { status: string; versionNo: number }) => void
  onSignedOut: () => void
}

// 대화로 정리한 구매요청 초안(U-010)
export function DraftCard({ draft, failed: code, locked, edit, onEdit, onReload, onSaved, onSaving, onStatus, onSignedOut }: Props) {
  const box = useRef<HTMLElement>(null)
  const failed = !!code
  const [result, setResult] = useState<Result>() // 등록하거나 취소한 결과
  const [removed, setRemoved] = useState('')
  const open = !!draft && standingOf(draft, failed, result).open
  const editing = (open || failed) && draft?.lines.some((l) => l.purchaseRequestLineId === edit?.lineId) ? edit : undefined
  return (
    <section className="draft" ref={box} tabIndex={-1} aria-label={`구매요청 초안${draft?.lines[0] ? `: ${nameOf(draft.lines[0])}` : ''}`}>
      <div role="status">{!draft && !failed && <p className="note">구매요청 초안을 불러오고 있어요.</p>}{!draft && failed && <p className="err">{(code && goneOf({ code }, '구매요청 초안을')?.text) ?? '구매요청 초안을 불러오지 못했어요.'}</p>}{draft && <span className="sr">구매요청 초안을 불러왔어요.</span>}</div>
      {/* 방금 만든 초안은 잠시 NOT_FOUND로 올 수 있어 다시 읽을 수 있게 함 */}
      {!draft && failed && code !== 'FORBIDDEN' && <button type="button" className="btn btn-sec" onClick={() => { box.current!.focus(); void onReload() }}>다시 불러오기</button>}
      {draft && <>
        <p><b>구매요청 초안</b> <span>품목 {draft.lines.length}개</span></p>
        <ul>
          {draft.lines.map((l) => <DraftItem key={l.purchaseRequestLineId} draft={draft} line={l} open={open} outdated={failed} locked={locked} editing={editing} onEdit={(e) => { setRemoved(''); onEdit(e) }} onReload={onReload} onSaved={onSaved} onRemoved={(text) => { setRemoved(text); box.current!.focus() }} onSaving={onSaving} onSignedOut={onSignedOut} />)}
        </ul>
        <div role="status">{removed && <p className="note">{removed}</p>}</div>
        <DraftSubmit draft={draft} outdated={failed} locked={locked} editing={!!editing} result={result} onResult={setResult} onReload={onReload} onSaving={onSaving} onStatus={onStatus} onSignedOut={onSignedOut} />
      </>}
    </section>
  )
}
