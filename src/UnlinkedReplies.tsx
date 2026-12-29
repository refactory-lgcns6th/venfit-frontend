import { useEffect, useId, useRef, useState } from 'react'
import { apiPage, goneOf, type ApiError, type Gone } from './api'
import { whenOf } from './conversations'
import type { Unlinked } from './reply'
import { ReplyItem } from './ReplyPanel'

type Props = { empNo: string; onSignedOut: () => void }
type Page = { items: Unlinked[]; nextCursor: string | null; partial: boolean }

// 어느 견적요청의 회신인지 확인되지 않은 회신(U-135). 있을 때만 첫 화면에 보임
export function UnlinkedReplies({ empNo, onSignedOut }: Props) {
  const [page, setPage] = useState<Page>()
  const [busy, setBusy] = useState(true)
  const [failed, setFailed] = useState<Gone>() // 다시 읽는 동안에도 남겨 진행 중임을 보임
  const [said, setSaid] = useState<string>() // 방금 연결했거나 뺀 회신의 안내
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
      const next = await apiPage<Unlinked>(`/received-messages?${new URLSearchParams({ processStatus: 'LINK_WAIT', ...(cursor && { cursor }) })}`, { signal })
      setPage((old) => cursor && old ? { ...next, items: [...old.items, ...next.items], partial: old.partial || next.partial } : next)
      setFailed(undefined)
    } catch (e) {
      if (signal.aborted) return
      if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
      const gone = goneOf(e as ApiError, '연결할 회신을')
      if (gone) setPage(undefined)
      setFailed(gone ?? { text: `연결할 회신을 불러오지 못했어요. ${(e as ApiError).message}`, again: true })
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
  const changed = (to?: string[] | string) => {
    body.current?.focus({ preventScroll: true })
    setSaid(typeof to === 'string' ? to : to ? '회신을 연결했어요. 고른 견적요청에서 볼 수 있어요.' : '이미 연결됐거나 볼 수 없게 된 회신이에요.')
    setPage(undefined)
    void load()
  }

  const items = page?.items ?? []
  const again = (at: HTMLElement | null) => <button type="button" className="btn btn-sec" aria-disabled={busy} onClick={() => press(at)}>다시 불러오기</button>
  return (
    <>
      <section className="todo" ref={section} tabIndex={-1} aria-label="연결할 회신">
        {!!items.length && (
          <>
            <h3>연결할 회신</h3>
            <ul>
              <li><button type="button" aria-haspopup="dialog" onClick={() => { setSaid(undefined); box.current!.showModal() }}>
                <span><b>어느 견적요청의 회신인지 확인해 주세요</b><span>회신 {items.length}통{page!.nextCursor && ' 넘게'} · 최근 {whenOf(items[0]!.receivedAt)}</span></span><em>보기</em>
              </button></li>
            </ul>
          </>
        )}
        <div role="status">{(failed || page?.partial) && !items.length && (busy ? <p className="note">연결할 회신을 불러오고 있어요.</p> : <p className="err">{failed?.text ?? '연결할 회신을 모두 불러오지 못했어요.'}</p>)}</div>
        {(failed ? failed.again : page?.partial) && !items.length && again(section.current)}
      </section>
      <dialog className="evidence" ref={box} aria-labelledby={id} onClose={() => { if (!document.activeElement?.matches('.todo button')) section.current!.focus({ preventScroll: true }) }}>
        <header>
          <h2 id={id}>연결할 회신</h2>
          <button type="button" className="btn btn-sec" onClick={() => box.current!.close()}>닫기</button>
        </header>
        <div className="evidence-body" ref={body} tabIndex={0} role="group" aria-labelledby={id}>
          <div role="status">{said && <p>{said}</p>}</div>
          {!!items.length && <ul>{items.map((r) => <ReplyItem key={r.mailMessageId} empNo={empNo} reply={r} here="" readOnly={false} onLinked={changed} onSignedOut={onSignedOut} />)}</ul>}
          {/* 목록이 길어도 누른 버튼 옆에서 보이게 아래에 둠 */}
          <div role="status">
            {busy ? <p className="note">회신을 불러오고 있어요.</p> : failed && <p className="err">{failed.text}</p>}
            {!busy && page?.partial && <p className="note">일부를 불러오지 못했어요. 빠진 회신이 있을 수 있어요.</p>}
            {!busy && !failed && page && !items.length && !page.partial && <p className="note">연결할 회신이 없어요.</p>}
          </div>
          {failed?.again && !items.length || page?.partial ? again(body.current) : page?.nextCursor && <button type="button" className="btn btn-sec" aria-disabled={busy} onClick={() => press(body.current, page.nextCursor!)}>더 보기</button>}
        </div>
      </dialog>
    </>
  )
}
