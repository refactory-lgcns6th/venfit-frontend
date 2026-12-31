import { useId, useRef, useState } from 'react'
import { api, type ApiError } from './api'
import { amount, editOf, editable, missingOf, nameOf, resultOf, rowsOf, specsOf, unsureOf, type Draft, type DraftEdit, type DraftLine, type Edit } from './draft'
import { caughtUp, closedFrom, missingFrom, standingOf } from './submit'
import { useResult } from './useResult'

const WRONG: Record<keyof Edit, string> = { requestedQty: '수량은 0보다 큰 숫자로 적어 주세요. 소수는 3자리까지 쓸 수 있어요.', requestedUom: '단위를 적어 주세요.', requestedDeliveryDate: '희망 입고일을 골라 주세요.' }

type Props = {
  draft: Draft
  line: Draft['lines'][number]
  open: boolean // 등록하거나 취소하기 전이라 고칠 수 있음
  outdated: boolean // 최신 내용을 불러오지 못함
  locked: boolean // 답변을 받는 중이거나 저장하는 중
  editing?: DraftEdit
  onEdit: (edit?: DraftEdit) => void
  onReload: (until?: (d: Draft) => boolean) => Promise<Draft | undefined>
  onSaved: (lineId: string, saved: { versionNo: number; line?: Partial<DraftLine> }) => void
  onRemoved: (text: string) => void
  onSaving: (saving: boolean) => void
  onSignedOut: () => void
}

// 초안의 품목 하나. 수량·단위·희망 입고일을 고치거나(U-011) 지움(U-012)
export function DraftItem({ draft, line, open, outdated, locked, editing, onEdit, onReload, onSaved, onRemoved, onSaving, onSignedOut }: Props) {
  const lineId = line.purchaseRequestLineId
  const name = nameOf(line)!
  const mine = editing?.lineId === lineId
  const typed = mine ? editing.typed : {}
  const [status, setStatus] = useState<{ text: string; error?: boolean; busy?: boolean; wrong?: keyof Edit; again?: string[] } | null>(null)
  const { box, live } = useResult(!status?.busy && !status?.wrong && status)
  const pressed = useRef(false) // 초안이 갱신돼 카드가 새로 그려질 때는 채팅 입력창의 초점을 빼앗지 않음
  const ask = useRef<HTMLDialogElement>(null) // 삭제할지 묻는 창
  const id = useId()
  const shown = { ...editable(line), ...typed }
  const only = draft.lines.length === 1
  const again = missingOf(status?.again?.filter((f) => line.needsReconfirm?.includes(f)) ?? []) // 품목을 다시 고르면 빠짐

  const done = (fields: string[] = []) => {
    onEdit()
    setStatus({ text: '고친 내용을 저장했어요.', again: fields })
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
        onRemoved(`${name}: 초안에서 삭제했어요.`)
        onSaved(lineId, { versionNo })
      }
    } catch (e) {
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      if (!['VERSION_MISMATCH', 'NOT_FOUND', 'DRAFT_NOT_EDITABLE', 'LAST_LINE'].includes(code)) return setStatus({ text: message, error: true })
      // 앞선 요청이 됐는데 응답만 못 받았을 수도 있어 먼저 확인하고, 아니면 자동으로 다시 저장하지 않음
      const next = await onReload(code === 'DRAFT_NOT_EDITABLE' ? closedFrom(draft) : code === 'LAST_LINE' ? undefined : code === 'NOT_FOUND' ? missingFrom(draft) : (d) => caughtUp(d, draft))
      if (!next) return setStatus({ text: body ? '저장하지 못했어요.' : '삭제하지 못했어요.', error: true })
      const now = next.lines.find((l) => l.purchaseRequestLineId === lineId)
      // 등록됐거나 ERP에서 삭제된 건은 여기서 지운 것이 아니라 그쪽에서 빠진 것임
      if (!now && !['REGISTERED', 'DELETED'].includes(next.status)) return onRemoved(body ? `${name}: 그사이 초안에서 삭제돼 저장하지 못했어요.` : `${name}: 초안에서 삭제했어요.`)
      if (now && body && !Object.keys(editOf(now, body).body ?? body).length) return done() // 바꾸지 않고 확인만 한 값도 있어 손댄 칸이 아니라 보낸 값과 비교함
      if (!standingOf(next, false).open) {
        onEdit()
        setStatus(null)
        return onRemoved(`${name}: 그사이 고칠 수 없게 돼 ${body ? '저장' : '삭제'}하지 못했어요.`)
      }
      if (code === 'DRAFT_NOT_EDITABLE') return setStatus({ text: 'ERP의 등록 결과가 확인되지 않아 지금은 고칠 수 없어요. 잠시 뒤 다시 해 주세요.', error: true })
      if (code === 'NOT_FOUND' && !caughtUp(next, draft)) return setStatus({ text: `품목을 찾을 수 없어 ${body ? '저장' : '삭제'}하지 못했어요. 잠시 뒤 다시 해 주세요.`, error: true })
      if (!body && next.lines.length === 1) return setStatus({ text: '하나 남은 품목이라 삭제하지 않았어요. 필요 없으면 돌아가서 초안을 취소해 주세요.', error: true })
      setStatus({ text: `그사이 초안이 바뀌었어요. 내용을 확인하고 다시 ${body ? '저장' : '삭제'}해 주세요.`, error: true })
    } finally {
      onSaving(false)
    }
  }

  const save = () => {
    const { body, wrong } = editOf(line, typed)
    if (wrong) {
      setStatus({ text: WRONG[wrong], error: true, wrong })
      return document.getElementById(id + wrong)!.focus()
    }
    if (Object.keys(body!).length) return void put(body)
    back()
  }

  const back = () => {
    setStatus(null)
    onEdit()
    box.current!.focus()
  }

  const field = (name: keyof Edit, label: string, props: React.ComponentProps<'input'>) => (
    <div>
      <label htmlFor={`${id}${name}`}>{label}</label>
      <input id={`${id}${name}`} value={shown[name]} readOnly={locked} aria-invalid={status?.wrong === name} autoComplete="off" onChange={(e) => onEdit({ lineId, typed: { ...typed, [name]: e.target.value } })}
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
        {open && !editing && <button type="button" className="btn btn-sec" aria-label={`${name} 고치기`} disabled={locked} onClick={() => { pressed.current = true; setStatus(null); onEdit({ lineId, typed: {} }) }}>고치기</button>}
        {mine && (
          <form onSubmit={(e) => { e.preventDefault(); if (!locked && !outdated) save() }}>
            {field('requestedQty', '수량', { inputMode: 'decimal', autoFocus: pressed.current })}
            {field('requestedUom', '단위', {})}
            {field('requestedDeliveryDate', '희망 입고일', { type: 'date', min: '2000-01-01', max: '9999-12-31' })}
            {!!unsureOf(line).length && <p className="note">확인이 필요한 항목({missingOf(unsureOf(line))})은 바꾸지 않고 저장해도 확인한 것으로 처리해요.</p>}
            <p className="note">품목이나 규격은 채팅으로 말씀해 주세요.{only && ' 품목이 하나뿐이면 지우는 대신 돌아가서 초안을 취소해 주세요.'}</p>
            <button type="submit" className="btn btn-pri" disabled={locked || outdated}>저장</button>
            <button type="button" className="btn btn-sec" disabled={locked} onClick={back}>돌아가기</button>
            {!only && <button type="button" className="btn btn-sec" disabled={locked || outdated} onClick={() => ask.current!.showModal()}>품목 삭제</button>}
          </form>
        )}
        <div ref={live} role="status">{status && (open || outdated) && <p className={status.error ? 'err' : 'note'}>{status.text}{again && ` 다시 확인해 주세요: ${again}`}</p>}</div>
        <dialog ref={ask} aria-labelledby={id}>
          <h2 id={id}>이 품목을 삭제할까요?</h2>
          <p>{[name, specsOf(line.specs), amount(line.requestedQty, line.requestedUom)].filter(Boolean).join(' · ')}</p>
          <button type="button" className="btn btn-sec" onClick={() => ask.current!.close()}>돌아가기</button>
          <button type="button" className="btn btn-pri" disabled={locked} onClick={() => { ask.current!.close(); void put() }}>삭제하기</button>
        </dialog>
      </div>
    </li>
  )
}
