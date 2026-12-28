import { useId, useRef, useState } from 'react'
import { api, type ApiError } from './api'
import { editOf, editable, missingOf, resultOf, rowsOf, type Draft, type DraftLine, type Edit } from './draft'
import { caughtUp } from './submit'
import { useResult } from './useResult'

const WRONG: Record<keyof Edit, string> = { requestedQty: '수량은 0보다 큰 숫자로 적어 주세요. 소수는 3자리까지 쓸 수 있어요.', requestedUom: '단위를 적어 주세요.', requestedDeliveryDate: '희망 입고일을 골라 주세요.' }

type Props = {
  draft: Draft
  line: Draft['lines'][number]
  open: boolean // 등록하거나 취소하기 전이라 고칠 수 있음
  outdated: boolean // 최신 내용을 불러오지 못함
  locked: boolean // 답변을 받는 중이거나 저장하는 중
  editing?: string // 고치고 있는 품목행
  onEdit: (lineId?: string) => void
  onReload: (until?: (d: Draft) => boolean) => Promise<Draft | undefined>
  onSaved: (lineId: string, saved: { versionNo: number; line?: Partial<DraftLine> }) => void
  onRemoved: (name: string) => void
  onSaving: (saving: boolean) => void
  onSignedOut: () => void
}

// 초안의 품목 하나. 수량·단위·희망 입고일을 고치거나(U-011) 지움(U-012)
export function DraftItem({ draft, line, open, outdated, locked, editing, onEdit, onReload, onSaved, onRemoved, onSaving, onSignedOut }: Props) {
  const lineId = line.purchaseRequestLineId
  const name = line.itemName || line.rawText || '품목' // 요청 원문의 수량은 고친 수량과 다를 수 있어 품목명을 먼저 씀
  const [typed, setTyped] = useState<Partial<Edit>>({}) // 요청자가 손댄 칸만. 나머지는 최신 초안을 따라감
  const [status, setStatus] = useState<{ text: string; error?: boolean; busy?: boolean } | null>(null)
  const { box, live } = useResult(!status?.busy && status)
  const ask = useRef<HTMLDialogElement>(null) // 삭제할지 묻는 창
  const id = useId()
  const shown = { ...editable(line), ...typed }
  const only = draft.lines.length === 1

  const close = () => { setTyped({}); onEdit() }
  const done = (fields: string[] = []) => {
    close()
    setStatus({ text: `고친 내용을 저장했어요.${missingOf(fields) && ` 다시 확인해 주세요: ${missingOf(fields)}`}` })
  }

  // body가 없으면 삭제
  const put = async (body?: Partial<Edit>) => {
    onSaving(true)
    setStatus({ text: body ? '저장하고 있어요.' : '삭제하고 있어요.', busy: true })
    try {
      const path = `/purchase-requests/${encodeURIComponent(draft.purchaseRequestId)}/lines/${encodeURIComponent(lineId)}`
      if (body) {
        const saved = await api<{ versionNo: number; line: DraftLine; needsReconfirm?: string[] }>('PATCH', path, { body, ifMatch: draft.versionNo })
        onSaved(lineId, saved)
        done(saved.needsReconfirm)
      } else {
        const { versionNo } = await api<{ versionNo: number }>('DELETE', path, { ifMatch: draft.versionNo })
        onRemoved(name)
        onSaved(lineId, { versionNo })
      }
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      if (code !== 'VERSION_MISMATCH' && code !== 'NOT_FOUND') return setStatus({ text: message, error: true })
      // 앞선 요청이 됐는데 응답만 못 받았을 수도 있어 먼저 확인하고, 아니면 자동으로 다시 저장하지 않음
      const next = await onReload((d) => caughtUp(d, draft))
      if (!next) return setStatus({ text: body ? '저장하지 못했어요.' : '삭제하지 못했어요.', error: true })
      const now = next.lines.find((l) => l.purchaseRequestLineId === lineId)
      if (!now) return onRemoved(name)
      if (body && !Object.keys(editOf(now, typed).body ?? body).length) return done()
      setStatus({ text: `그사이 초안이 바뀌었어요. 내용을 확인하고 다시 ${body ? '저장' : '삭제'}해 주세요.`, error: true })
    } finally {
      onSaving(false)
    }
  }

  const save = () => {
    const { body, wrong } = editOf(line, typed)
    if (wrong) return setStatus({ text: WRONG[wrong], error: true })
    if (Object.keys(body!).length) return void put(body)
    setStatus(null)
    close()
    box.current!.focus()
  }

  const field = (name: keyof Edit, label: string, props: React.ComponentProps<'input'>) => (
    <div>
      <label htmlFor={`${id}${name}`}>{label}</label>
      <input id={`${id}${name}`} value={shown[name]} readOnly={locked} autoComplete="off" onChange={(e) => setTyped((all) => ({ ...all, [name]: e.target.value }))}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.nativeEvent.isComposing || e.keyCode === 229)) e.preventDefault() }} {...props} />
    </div>
  )

  return (
    <li>
      <div className="item" ref={box} tabIndex={-1} role="group" aria-label={name}>
        <b>{name}</b>
        <dl>
          {rowsOf(line).map(({ label, value, check }) => (
            <div key={label}><dt>{label}</dt><dd>{value}{check && <span className="check">{value && ' · '}확인 필요</span>}</dd></div>
          ))}
        </dl>
        {['QTY_HOLD', 'ITEM_UNREGISTERED'].includes(line.lineStatus) && <p className="note">{resultOf(line)}</p>}
        {open && !editing && <button type="button" className="btn btn-sec" aria-label={`${name} 고치기`} disabled={locked} onClick={() => { setStatus(null); onEdit(lineId) }}>고치기</button>}
        {editing === lineId && (
          <form onSubmit={(e) => { e.preventDefault(); if (!locked && !outdated) save() }}>
            {field('requestedQty', '수량', { inputMode: 'decimal', autoFocus: true })}
            {field('requestedUom', '단위', {})}
            {field('requestedDeliveryDate', '희망 입고일', { type: 'date', max: '9999-12-31' })}
            <p className="note">품목이나 규격은 채팅으로 말씀해 주세요.{only && ' 품목이 하나뿐이면 지우는 대신 초안을 취소해 주세요.'}</p>
            <button type="submit" className="btn btn-pri" disabled={locked || outdated}>저장</button>
            <button type="button" className="btn btn-sec" disabled={locked} onClick={() => { setStatus(null); close(); box.current!.focus() }}>돌아가기</button>
            {!only && <button type="button" className="btn btn-sec" disabled={locked || outdated} onClick={() => ask.current!.showModal()}>품목 삭제</button>}
          </form>
        )}
        <div ref={live} role="status">{status && (open || outdated) && <p className={status.error ? 'err' : 'note'}>{status.text}</p>}</div>
        <dialog ref={ask} aria-labelledby={id}>
          <h2 id={id}>이 품목을 삭제할까요?</h2>
          <p>{name}</p>
          <button type="button" className="btn btn-sec" onClick={() => ask.current!.close()}>돌아가기</button>
          <button type="button" className="btn btn-pri" disabled={locked} onClick={() => { ask.current!.close(); void put() }}>삭제하기</button>
        </dialog>
      </div>
    </li>
  )
}
