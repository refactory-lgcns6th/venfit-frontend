import { useEffect, useRef, useState } from 'react'
import { api, apiPage, type ApiError } from './api'
import { whenOf, type ConversationSummary } from './conversations'
import { KINDS, merge, titleOf, type Notification } from './notifications'

const RETRY = 10_000
const TOAST = 7_000

// 구매 담당자 알림(U-031~U-033). 새 알림은 오른쪽 위에 잠깐 띄우고 목록에 남김
export function NotificationPanel({ onOpen, onSignedOut }: { onOpen: (conversationId: string) => void; onSignedOut: () => void }) {
  const [list, setList] = useState<Notification[]>([])
  const [toasts, setToasts] = useState<Notification[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [phase, setPhase] = useState<'loading' | 'idle' | 'failed'>('loading')
  const [partial, setPartial] = useState(false)
  const [note, setNote] = useState('')
  const [readError, setReadError] = useState('')
  const known = useRef<Set<string>>(undefined) // 처음 받은 알림은 띄우지 않음
  const panel = useRef<HTMLDivElement>(null)
  const mounted = useRef<AbortController>(undefined)

  const failed = (e: unknown) => {
    if (mounted.current!.signal.aborted) return ''
    if ((e as ApiError).code === 'AUTH_REQUIRED') onSignedOut()
    return (e as ApiError).message
  }

  const load = async (after?: string) => {
    const { signal } = mounted.current!
    setPhase('loading')
    try {
      const page = await apiPage<Notification>(`/notifications?${new URLSearchParams(after ? { cursor: after } : {})}`, { signal })
      const first = !known.current
      const fresh = page.items.filter((n) => !known.current?.has(n.notificationId))
      known.current = new Set([...(known.current ?? []), ...page.items.map((n) => n.notificationId)])
      setList((old) => merge(page.items, old))
      if (after || first) setCursor(page.nextCursor)
      setPartial(page.partial)
      setPhase('idle')
      if (!after && !first) for (const n of fresh.filter((n) => !n.readAt)) {
        setToasts((all) => [...all, n])
        setTimeout(() => setToasts((all) => all.filter((t) => t !== n)), TOAST)
      }
    } catch (e) {
      if (signal.aborted) return
      setPhase('failed')
      failed(e)
    }
  }

  useEffect(() => {
    mounted.current = new AbortController()
    let stream: EventSource
    let retry: ReturnType<typeof setTimeout>
    // 이벤트에 무엇이 담기는지 명세에 없어, 오면 목록을 다시 받음. 끊긴 동안 온 알림도 다시 이어질 때 받음
    const again = () => void load()
    const connect = () => {
      stream = new EventSource('/api/v1/notifications/stream')
      stream.onopen = again
      for (const kind of Object.keys(KINDS)) stream.addEventListener(kind, again)
      stream.onerror = () => {
        if (stream.readyState !== EventSource.CLOSED) return // 브라우저가 알아서 다시 이음
        again() // 로그인이 끝난 것인지는 여기서 알 수 있음
        retry = setTimeout(connect, RETRY)
      }
    }
    again()
    connect()
    return () => {
      mounted.current!.abort()
      stream.close()
      clearTimeout(retry)
    }
  }, [])

  // 누른 버튼이 사라져도 초점이 목록에 남음
  const reload = (after?: string) => { panel.current!.focus({ preventScroll: true }); void load(after) }

  const press = async (n: Notification) => {
    setNote('')
    setReadError('')
    setToasts((all) => all.filter((t) => t.notificationId !== n.notificationId))
    if (!n.readAt) {
      api<{ readAt: string }>('POST', `/notifications/${encodeURIComponent(n.notificationId)}/read`, { body: {} })
        .then(({ readAt }) => setList((all) => all.map((x) => x.notificationId === n.notificationId ? { ...x, readAt } : x)))
        .catch((e) => setReadError(failed(e)))
    }
    if (!n.purchaseRequestId) return
    // 알림에 대화 ID가 없어 PR 번호로 찾음
    try {
      const { erpPrNo } = await api<{ erpPrNo: string }>('GET', `/purchase-requests/${encodeURIComponent(n.purchaseRequestId)}`)
      const page = await apiPage<ConversationSummary>(`/chat/sessions?${new URLSearchParams({ prNo: erpPrNo })}`)
      if (mounted.current!.signal.aborted) return
      if (page.items.length === 1 && !page.partial) {
        panel.current!.hidePopover()
        return onOpen(page.items[0].conversationId)
      }
      setNote(page.items.length ? `${erpPrNo} 대화가 여러 개예요. 대화 찾기에서 PR 번호로 골라 주세요.` : `${erpPrNo} 대화를 찾지 못했어요.`)
    } catch (e) {
      setNote(failed(e))
    }
    panel.current!.showPopover()
  }

  const unread = list.filter((n) => !n.readAt).length
  return (
    <>
      <button type="button" className="new-btn alert-btn" popoverTarget="alerts">알림{unread > 0 && <span className="count">{unread}{cursor && '+'}<span className="sr">건 읽지 않음</span></span>}</button>
      <div id="alerts" className="alerts" popover="auto" ref={panel} tabIndex={-1} role="dialog" aria-label="알림">
        <h2>알림</h2>
        <ul>
          {list.map((n) => (
            <li key={n.notificationId}>
              <button type="button" className={n.readAt ? 'read' : undefined} onClick={() => void press(n)}>
                <b>{titleOf(n)}{!n.readAt && <span className="sr"> 읽지 않음</span>}</b>
                <span>{n.message}</span>
                <small>{whenOf(n.createdAt)}</small>
              </button>
            </li>
          ))}
        </ul>
        <div role="status">
          {phase === 'loading' && !list.length && <p>불러오는 중이에요.</p>}
          {phase === 'idle' && !list.length && !partial && <p>아직 알림이 없어요.</p>}
          {phase === 'idle' && partial && <p>일부 알림을 불러오지 못했어요.</p>}
          {phase === 'failed' && <p>알림을 불러오지 못했어요.</p>}
          {readError && <p>읽음으로 바꾸지 못했어요. {readError}</p>}
          {note && <p>{note}</p>}
        </div>
        {phase === 'failed' || partial
          ? <button type="button" className="btn btn-sec" onClick={() => reload()}>다시 불러오기</button>
          : cursor && <button type="button" className="btn btn-sec" onClick={() => reload(cursor)}>더 보기</button>}
      </div>
      <div className="toasts" role="status">
        {toasts.map((n) => <button key={n.notificationId} type="button" onClick={() => void press(n)}><b>{titleOf(n)}</b><span>{n.message}</span></button>)}
      </div>
    </>
  )
}
