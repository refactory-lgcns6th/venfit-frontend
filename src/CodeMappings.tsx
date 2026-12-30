import { useEffect, useId, useRef, useState } from 'react'
import { api, apiPage, goneOf, type ApiError, type Gone } from './api'
import { mappingOf, mappingRefusedOf, type Mapping } from './codemap'
import { VendorDetail } from './VendorDetail'

type Props = { onSignedOut: () => void }

// ERP 거래처와 품목코드 가운데 자동으로 정해지지 않은 대응(U-132, U-133). 있을 때만 첫 화면에 보임
export function CodeMappings({ onSignedOut }: Props) {
  const [page, setPage] = useState<{ items: Mapping[]; nextCursor: string | null }>()
  const [busy, setBusy] = useState(true)
  const [failed, setFailed] = useState<Gone>()
  const [said, setSaid] = useState<{ text: string; error?: true }>()
  const running = useRef<AbortController>(undefined)
  const section = useRef<HTMLElement>(null)
  const box = useRef<HTMLDialogElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const id = useId()

  const load = async (cursor?: string) => {
    running.current?.abort()
    const { signal } = (running.current = new AbortController())
    setBusy(true)
    try {
      const next = await apiPage<Mapping>(`/erp-code-mappings${cursor ? `?${new URLSearchParams({ cursor })}` : ''}`, { signal })
      setPage((old) => cursor && old ? { ...next, items: [...old.items, ...next.items] } : next)
      setFailed(undefined)
    } catch (e) {
      if (signal.aborted) return
      if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
      const gone = goneOf(e as ApiError, 'ERP 대응 목록을')
      if (gone) setPage(undefined)
      setFailed(gone ?? { text: 'ERP 대응 목록을 불러오지 못했어요.', again: true })
    }
    setBusy(false)
  }
  useEffect(() => {
    void load()
    return () => running.current?.abort()
  }, [])

  // 누른 버튼이 사라져도 초점이 남음
  const press = (at: HTMLElement | null, cursor?: string) => {
    if (busy) return
    at?.focus({ preventScroll: true })
    setSaid(undefined)
    void load(cursor)
  }
  const confirm = async ({ tenantCodeMapId }: Mapping, name: string, to: object) => {
    body.current!.focus({ preventScroll: true })
    body.current!.scrollTop = 0
    setSaid(undefined)
    setBusy(true)
    try {
      await api('POST', `/erp-code-mappings/${encodeURIComponent(tenantCodeMapId)}/confirm`, { body: to })
      setSaid({ text: `${name}: 확정했어요.` })
    } catch (e) {
      if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
      setSaid({ text: mappingRefusedOf(e as ApiError), error: true })
    }
    void load()
  }

  const items = page?.items ?? []
  const again = (at: HTMLElement | null) => <button type="button" className="btn btn-sec" aria-disabled={busy} onClick={() => press(at)}>다시 불러오기</button>
  return (
    <>
      <section className="todo" ref={section} tabIndex={-1} aria-label="ERP 대응 확인">
        {!!items.length && (
          <>
            <h3>ERP 대응 확인</h3>
            <ul>
              <li><button type="button" aria-haspopup="dialog" onClick={() => { setSaid(undefined); box.current!.showModal() }}>
                <span><b>ERP 거래처와 품목코드가 어느 것인지 확인해 주세요</b><span>{items.length}건{page!.nextCursor && ' 넘게'}</span></span><em>보기</em>
              </button></li>
            </ul>
          </>
        )}
        <div role="status">{failed && !items.length && <p className={busy ? 'note' : 'err'}>{busy ? 'ERP 대응 목록을 불러오고 있어요.' : failed.text}</p>}</div>
        {failed?.again && !items.length && again(section.current)}
      </section>
      <dialog className="evidence" ref={box} aria-labelledby={id} onClose={() => { if (!document.activeElement?.matches('.todo button')) section.current!.focus({ preventScroll: true }) }}>
        <header>
          <h2 id={id}>ERP 대응 확인</h2>
          <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
        </header>
        <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
          <div role="status">{said && <p className={said.error && 'err'}>{said.text}</p>}</div>
          {items.map((m) => <MappingForm key={m.tenantCodeMapId} mapping={m} busy={busy} onConfirm={(name, to) => void confirm(m, name, to)} onSignedOut={onSignedOut} />)}
          <div role="status">
            {busy ? <p className="note">처리하고 있어요.</p> : failed && <p className="err">{failed.text}</p>}
            {!busy && !failed && page && !items.length && <p className="note">확인할 대응이 없어요.</p>}
          </div>
          {failed?.again ? again(body.current) : page?.nextCursor && <button type="button" className="btn btn-sec" aria-disabled={busy} onClick={() => press(body.current, page.nextCursor!)}>더 보기</button>}
        </div>
      </dialog>
    </>
  )
}

type FormProps = { mapping: Mapping; busy: boolean; onConfirm: (name: string, to: object) => void; onSignedOut: () => void }

// 후보가 하나여도 담당자가 골라야 함
function MappingForm({ mapping, busy, onConfirm, onSignedOut }: FormProps) {
  const [picked, setPicked] = useState<string>()
  const [seen, setSeen] = useState<string>() // 정보를 불러온 업체
  const { vendor, title, options } = mappingOf(mapping)
  const id = useId()
  const chosen = options.find((o) => o.key === picked)
  const unseen = vendor && seen !== picked
  return (
    <section aria-labelledby={id}>
      <h3 id={id}>{vendor ? 'ERP 거래처' : 'ERP 품목코드'} · {title}</h3>
      {!options.length && <p className="note">이름이 같은 {vendor ? '업체를' : '품목을'} 벤핏에서 찾지 못했어요.</p>}
      {options.length > 0 && (
        <form className="resolve" aria-labelledby={id} onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault() }} onSubmit={(e) => { e.preventDefault(); if (!busy && chosen && !unseen) onConfirm(title, chosen.body) }}>
          <fieldset disabled={busy}>
            <legend>벤핏의 어느 {vendor ? '업체' : '품목'}인가요?</legend>
            {options.map((o) => (
              <label key={o.key}>
                <input type="radio" name={id} checked={picked === o.key} onChange={() => { setPicked(o.key); setSeen(undefined) }} />
                <span>{o.name}{o.note && <span className="note">{o.note}</span>}</span>
              </label>
            ))}
          </fieldset>
          {vendor && chosen && <div><VendorDetail key={chosen.key} vendorId={Number(chosen.key)} onFound={() => setSeen(chosen.key)} onSignedOut={onSignedOut} /></div>}
          <p className="note">{vendor && '이름만 같은 다른 업체일 수 있어요. 사업자번호를 확인해 주세요. '}확정하면 다른 {vendor ? '업체로' : '품목으로'} 바꿀 수 없어요.</p>
          {chosen && unseen && <p className="note">업체 정보를 불러온 뒤에 확정할 수 있어요.</p>}
          <button type="submit" className="btn btn-pri" disabled={!chosen || unseen} aria-disabled={busy}>확정</button>
        </form>
      )}
    </section>
  )
}
