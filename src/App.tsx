import { useCallback, useEffect, useRef, useState } from 'react'
import { api, ApiError, type Channel, type Me } from './api'
import { Chat } from './Chat'
import { ChatList } from './ChatList'
import type { ConversationSummary } from './conversations'
import { Login, Notice } from './Login'
import { MirrorStatus } from './MirrorStatus'
import { NotificationPanel } from './NotificationPanel'
import type { Aim, AlertDetail } from './notifications'
import { Shell } from './Shell'
import { clearUnsent, moveUnsent, restoreSending } from './unsent'

type State = { at: 'loading' } | { at: 'login'; error?: string; ended?: boolean } | { at: 'failed'; error: ApiError } | { at: 'in'; me: Me }

// 주소: / 새 대화 · /chat/{conversationId} 지난 대화
const openChat = () => {
  const id = location.pathname.match(/^\/chat\/([^/]+)$/)?.[1]
  try { return id && decodeURIComponent(id) } catch { return id }
}

export function App() {
  const [state, setState] = useState<State>({ at: 'loading' })
  const [chat, setChat] = useState<{ id?: string; opened: number; aim?: Aim; detail?: AlertDetail }>({ id: openChat(), opened: 0 }) // opened가 바뀌면 화면을 새로 그림
  const [createdId, setCreatedId] = useState<string>()
  const [ends, setEnds] = useState(0) // 초안을 등록하거나 취소한 횟수
  const [turns, setTurns] = useState(0)
  const [infos, setInfos] = useState<Record<string, ConversationSummary | null>>({}) // 대화마다 둬서 늦게 온 앞 대화의 정보가 지금 것을 덮지 않게 함. null이면 불러오지 못함
  const [logoutError, setLogoutError] = useState('')
  const leaving = useRef(false) // 로그아웃을 눌러 응답을 기다리거나 끝냄

  const load = useCallback(() => {
    setState({ at: 'loading' })
    api<Me>('GET', '/me').then(
      (me) => setState({ at: 'in', me }),
      (error: ApiError) => setState(error.code === 'AUTH_REQUIRED' ? { at: 'login' } : { at: 'failed', error }),
    )
  }, [])
  useEffect(load, [load])
  useEffect(() => {
    const onMove = () => setChat((c) => ({ id: openChat(), opened: c.opened + 1 }))
    addEventListener('popstate', onMove)
    return () => removeEventListener('popstate', onMove)
  }, [])
  const open = (id?: string, aim?: Aim) => {
    const path = id ? `/chat/${encodeURIComponent(id)}` : '/'
    if (id && path === location.pathname) { // 보던 대화를 다시 누르면 쓰던 글과 받던 답변을 그대로 둠
      if (!aim) return
      setTurns((n) => n + 1) // 알림이 온 사이 바뀐 표와 진행 단계를 다시 읽음
      return setChat((c) => ({ ...c, aim }))
    }
    if (path !== location.pathname) history.pushState(null, '', path)
    setChat((c) => ({ id, opened: c.opened + 1, aim }))
  }
  const onCreated = (empNo: string, id: string) => {
    moveUnsent(empNo, id)
    history.pushState(null, '', `/chat/${encodeURIComponent(id)}`)
    setChat((c) => ({ ...c, id }))
    setCreatedId(id)
  }

  const logout = () => {
    setLogoutError('')
    leaving.current = true
    const done = (error?: string) => {
      clearUnsent() // 쓰던 글을 다음 사람이 볼 수 없게 함
      setState({ at: 'login', error })
    }
    api('POST', '/auth/logout').then(
      () => done(),
      (error: ApiError) => {
        // 503은 벤핏 로그아웃은 끝났고 회사 로그인만 남은 상태
        if (error.code === 'ERP_UNAVAILABLE') done('벤핏에서는 로그아웃했지만 회사 로그인은 끝내지 못했어요.')
        else if (error.code === 'AUTH_REQUIRED') done()
        else {
          leaving.current = false
          setLogoutError(error.message)
        }
      },
    )
  }

  if (state.at === 'loading') return <main className="login" aria-busy="true" />
  if (state.at === 'login') return <Login error={state.error} ended={state.ended} />
  if (state.at === 'failed') {
    return state.error.code === 'NETWORK_NOT_ALLOWED'
      ? <Notice title="사내망에서만 쓸 수 있어요" body="사내망이나 VPN에 연결한 뒤 다시 시도해 주세요." action="다시 시도" onAction={load} />
      : <Notice title="벤핏을 열지 못했어요" body={state.error.message} action="다시 시도" onAction={load} />
  }
  if (!state.me.roles.length) {
    return <Notice title="아직 쓸 수 있는 역할이 없어요" body="벤핏 관리자에게 역할을 요청해 주세요." action="로그아웃" onAction={logout} error={logoutError} />
  }
  const { me } = state
  const signedOut = () => {
    restoreSending()
    setState((s) => s.at === 'in' ? { at: 'login', ended: !leaving.current } : s) // 로그아웃한 뒤 늦게 온 응답은 무시함
  }
  // shortcut: 두 역할을 다 가진 사람은 구매 담당으로 시작함. 역할을 고르는 화면이 정해지면 바꿈
  const channel: Channel | undefined = me.roles.includes('BUYER') ? 'BUYER' : me.roles.includes('REQUESTER') ? 'REQUESTER' : undefined
  return (
    <Shell
      me={me}
      onNewChat={channel && (() => open())}
      alerts={channel === 'BUYER' && <NotificationPanel onOpen={open} onDetail={(detail) => setChat((c) => ({ ...c, detail }))} onSignedOut={signedOut} />}
      list={channel && <ChatList currentId={chat.id} createdId={createdId} turns={turns + ends} onInfo={(id, info) => setInfos((all) => info ? { ...all, [id]: info } : { [id]: null, ...all })} onOpen={open} onSignedOut={signedOut} />}
      foot={<MirrorStatus changes={`${chat.opened} ${turns}`} onSignedOut={signedOut} />}
      onLogout={logout}
      error={logoutError}
    >
      {channel
        ? <Chat key={chat.opened} me={me} channel={channel} conversationId={chat.id} aim={chat.aim}
          alertDetail={chat.detail} onCloseAlertDetail={() => setChat((c) => ({ ...c, detail: undefined }))}
          summary={chat.id ? infos[chat.id] : undefined} turns={turns} onCreated={(id) => onCreated(me.empNo, id)} onTurnEnd={() => setTurns((n) => n + 1)} onDraftEnd={() => setEnds((n) => n + 1)} onSignedOut={signedOut} />
        : <main className="main"><div className="col home"><div className="hello"><h2>{me.displayName}님, 안녕하세요</h2><p>채팅은 요청자와 구매 담당만 쓸 수 있어요.</p></div></div></main>}
    </Shell>
  )
}
