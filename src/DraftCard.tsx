import { useRef } from 'react'
import { nameOf, resultOf, rowsOf, type Draft } from './draft'
import { DraftSubmit } from './DraftSubmit'

type Props = {
  draft?: Draft // 없으면 아직 불러오는 중
  failed: boolean
  locked: boolean // 답변을 받는 중이거나 저장하는 중
  onReload: (until?: (d: Draft) => boolean) => Promise<Draft | undefined>
  onSaving: (saving: boolean) => void
  onEnded: () => void
  onSignedOut: () => void
}

// 대화로 정리한 구매요청 초안(U-010)
export function DraftCard({ draft, failed, locked, onReload, onSaving, onEnded, onSignedOut }: Props) {
  const box = useRef<HTMLElement>(null)
  return (
    <section className="draft" ref={box} tabIndex={-1} aria-label={`구매요청 초안${draft?.lines[0] ? `: ${nameOf(draft.lines[0])}` : ''}`}>
      <div role="status">{!draft && !failed && <p className="note">구매요청 초안을 불러오고 있어요.</p>}{!draft && failed && <p className="err">구매요청 초안을 불러오지 못했어요.</p>}{draft && <span className="sr">구매요청 초안을 불러왔어요.</span>}</div>
      {!draft && failed && <button type="button" className="btn btn-sec" onClick={() => { box.current!.focus(); void onReload() }}>다시 불러오기</button>}
      {draft && <>
        <p><b>구매요청 초안</b> <span>품목 {draft.lines.length}개</span></p>
        <ul>
          {draft.lines.map((l) => (
            <li key={l.purchaseRequestLineId}>
              <b>{nameOf(l)}</b>
              <dl>
                {rowsOf(l).map(({ label, value, check }) => (
                  <div key={label}><dt>{label}</dt><dd>{value}{check && <span className="check">{value && ' · '}확인 필요</span>}</dd></div>
                ))}
              </dl>
              {['QTY_HOLD', 'ITEM_UNREGISTERED'].includes(l.lineStatus) && <p className="note">{resultOf(l)}</p>}
            </li>
          ))}
        </ul>
        <DraftSubmit draft={draft} outdated={failed} locked={locked} onReload={onReload} onSaving={onSaving} onEnded={onEnded} onSignedOut={onSignedOut} />
      </>}
    </section>
  )
}
