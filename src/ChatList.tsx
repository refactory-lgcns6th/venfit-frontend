import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { apiPage, ApiError } from './api'
import { linkOf, merge, titleOf, whenOf, type ConversationSummary } from './conversations'

// 품목명은 포함, 나머지는 정확히 일치. 서버가 조건을 모두 충족하는 것만 찾아 한 번에 하나만 씀
const FIELDS = { itemName: '품목명', itemCode: '품목코드', prNo: 'PR 번호' }
type Query = { field: keyof typeof FIELDS; text: string } | null

// 새 탭으로 열기는 브라우저에 맡김
export const follow = (go: () => void) => (e: MouseEvent) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey) return
  e.preventDefault()
  go()
}

type Props = {
  currentId?: string
  createdId?: string // 방금 만든 대화. 다시 조회하지 않고 목록에 바로 넣음
  turns: number // 답변이 끝나거나 초안을 등록·취소할 때마다 늘어남
  onInfo: (conversationId: string, info: ConversationSummary | null) => void // 보고 있는 대화의 정보. null이면 불러오지 못함
  onOpen: (conversationId: string) => void
  onSignedOut: () => void
}

export function ChatList({ currentId, createdId, turns, onInfo, onOpen, onSignedOut }: Props) {
  const [list, setList] = useState<ConversationSummary[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [partial, setPartial] = useState(false)
  const [phase, setPhase] = useState<'loading' | 'idle' | 'failed'>('loading')
  const [error, setError] = useState('')
  const [query, setQuery] = useState<Query>(null)
  const [field, setField] = useState<keyof typeof FIELDS>('itemName')
  const [text, setText] = useState('')
  const running = useRef<AbortController>(undefined)

  const loaded = useRef(false) // 지금 조건의 첫 쪽을 받았는지
  const created = useRef<ConversationSummary[]>([]) // 만들기 전에 떠난 조회 결과가 늦게 와도 지워지지 않게 함
  const told = useRef<string>(undefined) // 정보를 알렸거나 찾아본 대화
  const box = useRef<HTMLDivElement>(null)

  // 버튼이 사라져도 초점이 목록에 남음
  const keepFocus = () => { if (document.activeElement?.matches('.side-btn')) box.current!.focus() }
  // 서버가 돌려준 대화는 더 이상 임시 행이 필요 없음
  const seen = (items: ConversationSummary[]) => { created.current = created.current.filter((c) => !items.some((i) => i.conversationId === c.conversationId)) }

  const load = async (q: Query, more = false) => {
    running.current?.abort()
    const { signal } = (running.current = new AbortController())
    if (!more) { loaded.current = false; setList(q ? [] : created.current); setCursor(null); setPartial(false) }
    setQuery(q)
    setPhase('loading')
    const params = new URLSearchParams(q ? { [q.field]: q.text } : {})
    if (more && cursor) params.set('cursor', cursor)
    try {
      const page = await apiPage<ConversationSummary>(`/chat/sessions?${params}`, { signal })
      loaded.current = true
      seen(page.items)
      const kept = q ? [] : created.current
      setList((old) => merge(page.items, more ? old : kept))
      if (!page.nextCursor) keepFocus()
      setCursor(page.nextCursor)
      setPartial((p) => page.partial || (more && p))
      setPhase('idle')
    } catch (e) {
      if (signal.aborted) return
      if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
      keepFocus()
      setError((e as ApiError).message)
      setPhase('failed')
    }
  }

  // 답변이 끝나면 첫 쪽만 조용히 다시 받음. 실패해도 보던 목록은 그대로 둠. 찾는 중에는 보이는 행의 내용만 바꿈
  const refresh = async () => {
    if (!loaded.current && !query) return load(null)
    const { signal } = running.current!
    try {
      const page = await apiPage<ConversationSummary>('/chat/sessions?', { signal })
      seen(page.items)
      const now = page.items.find((c) => c.conversationId === currentId)
      if (now) onInfo(now.conversationId, now)
      setList((old) => query ? old.map((c) => page.items.find((i) => i.conversationId === c.conversationId) ?? c) : merge(page.items, old))
      if (!query) setPartial((p) => p || page.partial)
    } catch (e) {
      if (!signal.aborted && (e as ApiError).code === 'AUTH_REQUIRED') onSignedOut()
    }
  }

  useEffect(() => {
    void load(null)
    return () => running.current?.abort()
  }, [])
  useEffect(() => {
    if (turns) void refresh()
  }, [turns])
  useEffect(() => {
    if (!createdId) return
    const row: ConversationSummary = { conversationId: createdId, lastActiveAt: new Date().toISOString(), isReadOnly: false, linkStatus: 'BEFORE_REGISTRATION', prNos: [], items: [], hasActiveWork: false, temporary: true }
    created.current = merge([row], created.current)
    told.current = createdId
    onInfo(createdId, row) // 찾는 중에는 목록에 넣지 않아 따로 알림
    if (!query) setList((old) => merge([row], old))
  }, [createdId])
  // 찾는 중이거나 첫 쪽보다 오래된 대화는 목록에 없어 한 번 따로 찾음
  // shortcut: 최근 100개까지만 찾음. U-004가 품목과 PR 번호를 주면 그것으로 바꿈
  const current = list.find((c) => c.conversationId === currentId)
  useEffect(() => {
    if (current) { told.current = currentId; return onInfo(current.conversationId, current) }
    if (!currentId || phase === 'loading' || told.current === currentId) return
    const stop = new AbortController()
    apiPage<ConversationSummary>('/chat/sessions?limit=100', { signal: stop.signal }).then(
      ({ items }) => {
        told.current = currentId
        onInfo(currentId, items.find((c) => c.conversationId === currentId) ?? null)
      },
      (e: ApiError) => {
        if (stop.signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        onInfo(currentId, null)
      },
    )
    return () => stop.abort()
  }, [current, currentId, phase])

  const search = (e: FormEvent) => {
    e.preventDefault()
    void load(text.trim() ? { field, text: text.trim() } : null)
  }

  const unsure = partial && phase === 'idle'
  return (
    <>
      <form className="find" role="search" onSubmit={search}>
        <select aria-label="찾을 항목" value={field} onChange={(e) => setField(e.target.value as keyof typeof FIELDS)}>
          {Object.entries(FIELDS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <input
          type="search"
          aria-label={`대화 찾기: ${FIELDS[field]}`}
          placeholder="대화 찾기"
          value={text}
          onChange={(e) => { setText(e.target.value); if (!e.target.value && query) void load(null) }}
        />
      </form>
      <div className="side-scroll" ref={box} tabIndex={-1} aria-busy={phase === 'loading'}>
        <ul className="convs" aria-label={query ? '찾은 대화' : '지난 대화'}>
          {list.map((c) => (
            <li key={c.conversationId}>
              <a className="conv" href={`/chat/${encodeURIComponent(c.conversationId)}`} aria-current={c.conversationId === currentId ? 'page' : undefined} onClick={follow(() => onOpen(c.conversationId))}>
                <span className="conv-title">{titleOf(c)}</span>
                <span className="conv-sub">{c.hasActiveWork && '진행 중 · '}{linkOf(c)} · {whenOf(c.lastActiveAt)}</span>
              </a>
            </li>
          ))}
        </ul>
        <div role="status">
          {phase === 'loading' && !list.length && <p className="side-note">불러오는 중이에요.</p>}
          {phase === 'idle' && !list.length && !partial && <p className="side-note">{query ? '찾은 대화가 없어요.' : '아직 대화가 없어요.'}</p>}
          {unsure && <p className="side-note">일부 대화를 불러오지 못했어요.</p>}
          {phase === 'failed' && <p className="side-note">{error}</p>}
        </div>
        {(unsure || phase === 'failed') && <button type="button" className="side-btn" onClick={() => { box.current!.focus(); void load(query) }}>다시 불러오기</button>}
        {cursor && phase !== 'failed' && <button type="button" className="side-btn" aria-disabled={phase === 'loading'} onClick={() => { if (phase !== 'loading') void load(query, true) }}>더 보기</button>}
      </div>
    </>
  )
}
