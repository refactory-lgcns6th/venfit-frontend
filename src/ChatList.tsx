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
  turns: number // 답변이 끝날 때마다 늘어남
  onOpen: (conversationId: string) => void
  onSignedOut: () => void
}

export function ChatList({ currentId, createdId, turns, onOpen, onSignedOut }: Props) {
  const [list, setList] = useState<ConversationSummary[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [partial, setPartial] = useState(false)
  const [phase, setPhase] = useState<'loading' | 'idle' | 'failed'>('loading')
  const [error, setError] = useState('')
  const [query, setQuery] = useState<Query>(null)
  const [field, setField] = useState<keyof typeof FIELDS>('itemName')
  const [text, setText] = useState('')
  const running = useRef<AbortController>(undefined)

  // how: 처음부터 새로, 다음 쪽 붙이기, 첫 쪽만 조용히 새로 고침
  const load = async (q: Query, how: 'reset' | 'more' | 'refresh') => {
    running.current?.abort()
    const { signal } = (running.current = new AbortController())
    if (how === 'reset') { setList([]); setCursor(null); setPartial(false) }
    setQuery(q)
    setPhase('loading')
    const params = new URLSearchParams(q ? { [q.field]: q.text } : {})
    if (how === 'more' && cursor) params.set('cursor', cursor)
    try {
      const page = await apiPage<ConversationSummary>(`/chat/sessions?${params}`, { signal })
      setList((old) => how === 'more' ? [...old, ...page.items.filter((c) => !old.some((o) => o.conversationId === c.conversationId))] : how === 'refresh' ? merge(page.items, old) : page.items)
      if (how !== 'refresh' || !list.length) setCursor(page.nextCursor)
      setPartial((p) => page.partial || (how === 'more' && p))
      setPhase('idle')
    } catch (e) {
      if (signal.aborted) return
      if ((e as ApiError).code === 'AUTH_REQUIRED') return onSignedOut()
      setError((e as ApiError).message)
      setPhase('failed')
    }
  }

  useEffect(() => {
    void load(null, 'reset')
    return () => running.current?.abort()
  }, [])
  useEffect(() => {
    if (turns && !query) void load(null, 'refresh')
  }, [turns])
  useEffect(() => {
    if (createdId && !query) setList((old) => merge([{ conversationId: createdId, lastActiveAt: new Date().toISOString(), isReadOnly: false, linkStatus: 'BEFORE_REGISTRATION', prNos: [], items: [], hasActiveWork: false }], old))
  }, [createdId])

  const search = (e: FormEvent) => {
    e.preventDefault()
    void load(text.trim() ? { field, text: text.trim() } : null, 'reset')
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
          aria-label={`${FIELDS[field]}으로 대화 찾기`}
          placeholder="대화 찾기"
          value={text}
          onChange={(e) => { setText(e.target.value); if (!e.target.value && query) void load(null, 'reset') }}
        />
      </form>
      <div className="side-scroll" aria-busy={phase === 'loading'}>
        <ul className="convs" aria-label={query ? '찾은 대화' : '지난 대화'}>
          {list.map((c) => (
            <li key={c.conversationId}>
              <a className="conv" href={`/chat/${encodeURIComponent(c.conversationId)}`} aria-current={c.conversationId === currentId ? 'page' : undefined} onClick={follow(() => onOpen(c.conversationId))}>
                <span className="conv-title">{titleOf(c)}</span>
                <span className="conv-sub">{linkOf(c)} · {whenOf(c.lastActiveAt)}{c.hasActiveWork && ' · 진행 중'}</span>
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
        {(unsure || phase === 'failed') && <button type="button" className="side-btn" onClick={() => void load(query, 'reset')}>다시 불러오기</button>}
        {cursor && phase !== 'failed' && <button type="button" className="side-btn" aria-disabled={phase === 'loading'} onClick={() => { if (phase !== 'loading') void load(query, 'more') }}>더 보기</button>}
      </div>
    </>
  )
}
