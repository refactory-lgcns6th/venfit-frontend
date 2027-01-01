import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { api, ApiError, goneOf, sendMessage, type Channel, type Conversation, type Me } from './api'
import { AuditPanel } from './AuditPanel'
import { BriefingList } from './BriefingList'
import { Composer } from './Composer'
import type { ScopeConsent } from './consent'
import { ConsentCard } from './ConsentCard'
import { DraftCard } from './DraftCard'
import { missingOf, nameOf, packKey, packShown, saveLine, stillMissing, upToDate, type Draft, type DraftEdit, type DraftLine, type ItemChoice, type Pack } from './draft'
import { isHold, onHold, pressable, tellHold, type HoldAction } from './hold'
import { HoldCard } from './HoldCard'
import { HoldPanel } from './HoldPanel'
import { ItemChoiceCard } from './ItemChoiceCard'
import { linkOf, titleOf, type ConversationSummary } from './conversations'
import type { Aim, AlertDetail } from './notifications'
import { RecommendCard } from './RecommendCard'
import { StageBar } from './StageBar'
import { EDITABLE, FINAL, statusNow } from './stages'
import { piecesOf, type Asked, type Target } from './target'
import { CodeMappings } from './CodeMappings'
import { UnlinkedReplies } from './UnlinkedReplies'
import { dropSending, dropSendingSoon, holdSending, keepUnsent, unsentOf } from './unsent'
import { UsagePanel } from './UsagePanel'

const SUGGESTIONS: Record<Channel, string[]> = {
  REQUESTER: ['구매요청을 새로 등록하고 싶어요', '내 구매요청 진행 상황을 알려 주세요'],
  BUYER: ['오늘 처리할 구매요청을 알려 주세요', '견적 회신 현황을 알려 주세요'],
}

type Line = { id: string; from: 'user' | 'venfit'; text: string; note?: string; choices?: Choice[]; holds?: HoldAction[]; missing?: { purchaseRequestId?: string; purchaseRequestLineId: string; fields: string[] }[]; drafts?: string[]; asked?: Asked[]; consent?: ScopeConsent }
type Choice = ItemChoice & { purchaseRequestId?: string }
type Failure = { text: string; calm?: boolean; info?: boolean; actions?: { label: string; run: () => void }[] }

type Props = {
  me: Me
  channel: Channel
  conversationId?: string // 없으면 새 대화
  aim?: Aim // 누른 알림이 가리키는 것
  alertDetail?: AlertDetail
  onCloseAlertDetail: () => void
  summary?: ConversationSummary | null // 없으면 찾는 중, null이면 불러오지 못함
  turns: number
  onCreated: (conversationId: string) => void
  onTurnEnd: () => void
  onDraftEnd: () => void
  onSignedOut: () => void
}

export function Chat({ me, channel, conversationId, aim, alertDetail, onCloseAlertDetail, summary, turns, onCreated, onTurnEnd, onDraftEnd, onSignedOut }: Props) {
  const [lines, setLines] = useState<Line[]>([])
  const [phase, setPhase] = useState<'loading' | 'idle' | 'working' | 'failed' | 'closed'>(conversationId ? 'loading' : 'idle')
  const [failure, setFailure] = useState<Failure | null>(null)
  const id = useRef(conversationId) // 새 대화는 첫 문장을 보낼 때 생김
  const running = useRef<AbortController>(undefined)
  const versions = useRef(new Map<string, number>()) // 구매요청 초안마다 마지막으로 본 버전
  const awaited = useRef(new Map<string, (d: Draft) => boolean>()) // 버전만으로는 최신인지 모를 때 초안이 갖춰야 할 것
  const lastDraft = useRef<string>(undefined)
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [unread, setUnread] = useState<Record<string, string | undefined>>({}) // 최신 내용을 불러오지 못한 초안의 오류 코드
  const [veiled, setVeiled] = useState<Record<string, boolean>>({}) // 볼 수 없어 가린 초안. 읽힐 때까지 드러내지 않음
  const [packs, setPacks] = useState<Record<string, Partial<Pack> | undefined>>({}) // 적던 포장당 수량. 손댄 칸만 담음
  const [edits, setEdits] = useState<Record<string, DraftEdit | undefined>>({}) // 초안이 갱신돼 카드가 새 답변으로 옮겨 가도 적던 값이 남게 여기 둠
  const [saving, setSaving] = useState(false)
  const left = useRef(false) // 다른 대화로 옮기거나 로그아웃함
  const [seen, setSeen] = useState<Record<string, { status: string; versionNo: number } | undefined>>({}) // 등록하거나 취소하면서 확인한 구매요청 상태와 그때의 초안 버전
  const [auditing, setAuditing] = useState(false)
  const [detail, setDetail] = useState<{ requestId: string } | { prNo: string; lineId: string }>()
  const [metering, setMetering] = useState(false)
  const [lineId, setLineId] = useState<string>() // 이 대화의 품목. 여러 개면 어느 것인지 알 수 없어 비워 둠
  const [reads, setReads] = useState(0) // 대화를 불러온 횟수
  const [reopened] = useState(!!conversationId) // 있던 대화를 엶. 불러와야 품목을 앎
  const [holds, setHolds] = useState(0) // 이 탭이나 다른 탭에서 보류나 재개를 누른 횟수
  const [moves, setMoves] = useState(0) // 표를 다시 읽은 횟수
  const [settling, setSettling] = useState(0) // 불러오는 중인 초안 수
  useEffect(() => onHold(() => setHolds((n) => n + 1)), [])

  // U-010. 이벤트에는 품목행 ID만 있어 품목명은 초안에서 가져옴
  const readDraft = async (purchaseRequestId: string) => {
    const d = await api<Draft>('GET', `/purchase-requests/${encodeURIComponent(purchaseRequestId)}/draft`, { signal: AbortSignal.timeout(10_000) }) // 카드의 버튼을 계속 잠가 두지 않게 함
    versions.current.set(purchaseRequestId, Math.max(d.versionNo, versions.current.get(purchaseRequestId) ?? 0))
    setDrafts((all) => all[purchaseRequestId]?.versionNo > d.versionNo ? all : { ...all, [purchaseRequestId]: d })
    setUnread((all) => goneOf({ code: all[purchaseRequestId] ?? '' }, '') ? { ...all, [purchaseRequestId]: undefined } : all)
    setVeiled((all) => ({ ...all, [purchaseRequestId]: false }))
    return d
  }

  // 조회는 읽기 전용 DB에서 와서 방금 바뀐 내용보다 늦을 수 있음. 끝내 못 읽으면 오류 코드를 돌려줌
  const latest = async (purchaseRequestId: string): Promise<Draft | string | undefined> => {
    let last = 'OUTDATED'
    for (let tries = 0; tries < 3; tries++) {
      if (tries) await new Promise((r) => setTimeout(r, 1000))
      if (left.current) return
      try {
        const d = await readDraft(purchaseRequestId)
        if (d.versionNo >= versions.current.get(purchaseRequestId)! && awaited.current.get(purchaseRequestId)?.(d) !== false) {
          awaited.current.delete(purchaseRequestId)
          return d
        }
        last = 'OUTDATED'
      } catch (e) {
        const { code } = e as ApiError
        if (code !== 'NOT_FOUND') return typeof code === 'string' ? code : 'UNKNOWN' // 시간 초과의 code는 숫자임
        last = code // 방금 만든 초안은 아직 없다고 올 수 있어 몇 번 더 읽음
      }
    }
    return last
  }

  const showDraft = async (purchaseRequestId: string, until?: (d: Draft) => boolean) => {
    if (until) awaited.current.set(purchaseRequestId, until)
    setUnread((all) => ({ ...all, [purchaseRequestId]: undefined }))
    setSettling((n) => n + 1)
    const got = await latest(purchaseRequestId)
    if (left.current) return
    if (got === 'AUTH_REQUIRED') { onSignedOut(); return }
    if (typeof got === 'string') setUnread((all) => ({ ...all, [purchaseRequestId]: got }))
    if (typeof got === 'string' && goneOf({ code: got }, '')) setVeiled((all) => ({ ...all, [purchaseRequestId]: true }))
    // 카드가 뜨면서 자리가 밀린 버튼을 잘못 누르지 않게, 눈에 들어올 때까지 잠가 둠
    setTimeout(() => setSettling((n) => n - 1), 500)
    return typeof got === 'string' ? undefined : got
  }

  const saved = (purchaseRequestId: string, lineId: string, saved: { versionNo: number; line?: Partial<DraftLine> }) => {
    const before = versions.current.get(purchaseRequestId)!
    versions.current.set(purchaseRequestId, saved.versionNo)
    setDrafts((all) => all[purchaseRequestId] ? { ...all, [purchaseRequestId]: saveLine(all[purchaseRequestId], before, lineId, saved) } : all)
    void showDraft(purchaseRequestId) // 응답에 없는 초안 상태(등록할 수 있는지)를 가져옴
  }

  // U-015. 동의해서 만든 초안을 물은 답변 아래에 이음
  const agreed = (messageId: string, purchaseRequestId: string, versionNo: number) => {
    versions.current.set(purchaseRequestId, Math.max(versionNo, versions.current.get(purchaseRequestId) ?? 0))
    setLines((all) => all.map((l) => l.id === messageId ? { ...l, drafts: [...(l.drafts ?? []).filter((d) => d !== purchaseRequestId), purchaseRequestId] } : l))
    void showDraft(purchaseRequestId)
  }

  const start = () => {
    running.current?.abort()
    running.current = new AbortController()
    setFailure(null)
    return running.current.signal
  }

  const load = async () => {
    const signal = start()
    setPhase('loading')
    try {
      const c = await api<Conversation>('GET', `/chat/sessions/${encodeURIComponent(id.current!)}`, { signal })
      dropSending() // 로그인이 살아 있어 앞서 보낸 글은 되돌릴 일이 없음
      setLines(c.messages.map((m) => ({ id: m.chatMessageId, from: m.role === 'USER' ? 'user' : 'venfit', text: m.content })))
      setLineId(channel === 'BUYER' && c.currentStatus.length === 1 ? c.currentStatus[0].purchaseRequestLineId : undefined)
      setReads((n) => n + 1)
      setPhase(c.isReadOnly ? 'closed' : 'idle')
      const again = c.resumable ? [{ label: '이어쓰기', run: () => void resume(c.isReadOnly ? 'closed' : 'idle') }] : []
      if (c.isReadOnly) setFailure({ text: c.readOnlyReason ?? (again.length ? '지난 대화예요. 이어쓰기를 누르면 하던 업무를 이어 갈 수 있어요.' : '읽기만 할 수 있는 대화예요. 새 대화에서 이어 주세요.'), calm: true, info: true, actions: again })
      else if (c.messages.at(-1)?.role === 'USER') setFailure({ text: '아직 답변이 없어요. 만드는 중일 수 있으니 잠시 뒤 다시 불러와 주세요.', calm: true, actions: [{ label: '다시 불러오기', run: load }, ...again] })
      else if (again.length) setFailure({ text: '하던 업무가 남아 있어요.', calm: true, info: true, actions: again })
    } catch (e) {
      if (signal.aborted) return
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      setPhase('closed')
      if (code === 'NOT_FOUND') setFailure({ text: '대화를 찾을 수 없어요. 새 대화를 시작해 주세요.' })
      else if (code === 'RETENTION_EXPIRED') setFailure({ text: '보존 기간이 지나 대화 내용을 볼 수 없어요. 새 대화를 시작해 주세요.' })
      else {
        setPhase('failed')
        setFailure({ text: message, actions: [{ label: '다시 불러오기', run: load }] })
      }
    }
  }

  // U-005. 버튼을 눌렀을 때만 부름
  const resume = async (before: 'closed' | 'idle') => {
    const signal = start()
    if (before === 'idle') setPhase('loading') // 읽기 전용이면 성공했을 때만 입력창을 엶
    setFailure({ text: '하던 업무를 확인하고 있어요.', calm: true, info: true })
    try {
      await api('POST', `/chat/sessions/${encodeURIComponent(id.current!)}/resume`, { body: {}, signal })
      setPhase('idle')
      setFailure({ text: '하던 업무를 이어 갈 수 있어요. 필요한 내용을 말씀해 주세요.', calm: true, info: true })
    } catch (e) {
      if (signal.aborted) return
      const { code, message } = e as ApiError
      if (code === 'AUTH_REQUIRED') return onSignedOut()
      setPhase(code === 'NOT_RESUMABLE' ? 'closed' : before)
      if (code === 'NOT_RESUMABLE') setFailure({ text: '끝났거나 삭제된 업무라 이어 쓸 수 없어요. 새 대화를 시작해 주세요.', calm: true, info: true })
      else setFailure({ text: message, info: true, actions: code === 'FORBIDDEN' ? [] : [{ label: '다시 시도', run: () => void resume(before) }] })
    }
  }

  const send = async (text: string, clientMessageId: string) => {
    const signal = start()
    setPhase('working')
    holdSending(me.empNo, id.current, text)
    const answerId = `${clientMessageId}-answer`
    let sent = false
    let turnId = ''
    let completed = false
    const changed = new Set<string>()
    const answer = (change: (line: Line) => Line) => setLines((all) => {
      const last = all.at(-1)!
      return last.id === answerId ? [...all.slice(0, -1), change(last)] : [...all, change({ id: answerId, from: 'venfit', text: '' })]
    })
    try {
      if (!id.current) {
        const created = await api<{ conversationId: string }>('POST', '/chat/sessions', { body: { channel }, signal })
        id.current = created.conversationId
        onCreated(created.conversationId)
        holdSending(me.empNo, id.current, text)
      }
      for await (const { type, data } of sendMessage(id.current, clientMessageId, text, signal, dropSending)) {
        sent = true
        if (type === 'turn.started') {
          turnId = data.turnId as string
        } else if (type === 'message.delta') {
          answer((l) => ({ ...l, text: l.text + data.text }))
        } else if (type === 'draft.updated') {
          const { purchaseRequestId, versionNo } = data as Draft
          versions.current.set(purchaseRequestId, versionNo)
          lastDraft.current = purchaseRequestId
          changed.add(purchaseRequestId)
          setUnread((all) => ({ ...all, [purchaseRequestId]: undefined }))
          answer((l) => ({ ...l, drafts: [...(l.drafts ?? []).filter((d) => d !== purchaseRequestId), purchaseRequestId] }))
        } else if (type === 'item.choice') {
          // 이벤트에 구매요청 ID가 없음. 초안을 읽기 전까지만 바로 앞의 draft.updated와 이음
          const choice = { ...data as ItemChoice, purchaseRequestId: lastDraft.current }
          answer((l) => ({ ...l, choices: [...l.choices ?? [], choice] }))
        } else if (type === 'target.choice') {
          answer((l) => ({ ...l, asked: [...l.asked ?? [], { at: l.text.length, targets: (data as { candidates: Target[] }).candidates }] }))
        } else if (type === 'scope.consent.required' && channel === 'REQUESTER') {
          answer((l) => ({ ...l, consent: { ...data as Omit<ScopeConsent, 'turnId'>, turnId } }))
        } else if (type === 'action.suggested' && channel === 'BUYER' && isHold(data)) {
          answer((l) => ({ ...l, holds: [...l.holds ?? [], data] }))
        } else if (type === 'clarification') {
          answer((l) => ({ ...l, missing: [...l.missing ?? [], { ...data as { purchaseRequestLineId: string; fields: string[] }, purchaseRequestId: lastDraft.current }] }))
        } else if (type === 'turn.completed') {
          completed = true
          break // 서버가 연결을 늦게 닫아도 기다리지 않음
        }
      }
      if (!completed) throw new ApiError('CUT', '')
      setPhase('idle')
    } catch (e) {
      if (signal.aborted && signal.reason !== 'stop') return
      const reload = { label: '다시 불러오기', run: load }
      setPhase('idle')
      if (signal.aborted) {
        dropSending()
        return setFailure({ text: '기다리기를 멈췄어요. 벤핏이 이미 시작한 답변은 계속 만들어질 수 있어요.', calm: true, actions: id.current ? [reload] : [] })
      }
      if (sent || !(e instanceof ApiError)) return setFailure({ text: '답변이 끝나기 전에 연결이 끊겼어요.', actions: [reload] })
      if (e.code === 'AUTH_REQUIRED') return onSignedOut()
      if (['SESSION_READ_ONLY', 'RETENTION_EXPIRED'].includes(e.code)) setPhase('closed')
      const retry = ['NETWORK', 'UNKNOWN', 'CUT'].includes(e.code) || e.code.endsWith('_UNAVAILABLE')
      setFailure({
        text: e.code === 'CUT' ? '답변을 받지 못했어요.' : e.code === 'RETENTION_EXPIRED' ? '보존 기간이 지난 대화예요. 새 대화를 시작해 주세요.' : e.message,
        actions: retry ? [{ label: '다시 보내기', run: () => void send(text, clientMessageId) }] : [],
      })
    } finally {
      if (!signal.aborted || signal.reason === 'stop') onTurnEnd()
      for (const d of changed) void showDraft(d)
    }
  }

  const ask = (text: string) => {
    const clientMessageId = crypto.randomUUID()
    stick.current = true
    lastTop.current = 0 // 보내면 위를 보고 있었어도 맨 아래로 감
    setLines((all) => {
      const last = all.at(-1)
      const kept = failure && !failure.info && last ? [...all.slice(0, -1), { ...last, note: last.from === 'user' ? '답변을 받지 못했어요' : '답변이 중간에 멈췄어요' }] : all
      return [...kept, { id: clientMessageId, from: 'user', text }]
    })
    void send(text, clientMessageId)
  }

  useEffect(() => {
    left.current = false
    if (id.current) void load()
    return () => {
      left.current = true
      running.current?.abort()
      dropSendingSoon()
    }
    // 다른 대화로 옮기면 App이 key를 바꿔 새로 그림
  }, [])

  // 맨 아래를 보고 있을 때만 새 글을 따라 내려감. 조금이라도 위로 올리면 멈춤
  const thread = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const lastTop = useRef(0)
  // 브라우저의 위치 보정은 위를 읽을 때만 씀. 따라 내려가는 중에 켜 두면 위로 올린 것으로 잘못 봄
  const anchor = () => { thread.current!.style.overflowAnchor = stick.current ? 'none' : 'auto' }
  const watch = () => {
    const t = thread.current!
    if (t.scrollHeight - t.scrollTop - t.clientHeight < 4) stick.current = true
    else if (t.scrollTop < lastTop.current) stick.current = false
    anchor()
    lastTop.current = t.scrollTop
  }
  useLayoutEffect(() => {
    const t = thread.current!
    if (t.scrollTop < lastTop.current) watch() // 스크롤 이벤트보다 새 글이 먼저 온 경우
    anchor()
    if (stick.current && !t.querySelector('.home')) t.scrollTop = t.scrollHeight
    lastTop.current = t.scrollTop
  }, [lines, phase, failure])
  // 입력창이 커지거나 카드 높이가 바뀌어도 마지막 줄이 가려지지 않게 함. 첫 화면은 위부터 읽음
  useEffect(() => {
    const t = thread.current!
    const resized = new ResizeObserver(() => { if (stick.current && !t.querySelector('.home')) t.scrollTop = t.scrollHeight })
    resized.observe(t)
    resized.observe(t.firstElementChild!)
    return () => resized.disconnect()
  }, [])

  const draftLines: Record<string, DraftLine> = Object.fromEntries(Object.values(drafts).flatMap((d) => d.lines.map((l) => [l.purchaseRequestLineId, { ...l, purchaseRequestId: d.purchaseRequestId }])))
  const lastDraftOf = new Map(lines.flatMap((l) => l.drafts?.map((d) => [d, l] as const) ?? []))
  const lastChoice = new Map(lines.flatMap((l) => l.choices ?? []).map((c) => [c.purchaseRequestLineId, c]))
  const lastHold = new Map(lines.flatMap((l) => pressable(l.holds ?? [])).map((h) => [`${h.scope} ${h.target}`, h]))
  const lastConsent = lines.findLast((l) => l.consent)
  const statusOf = (purchaseRequestId = '') => statusNow(drafts[purchaseRequestId], seen[purchaseRequestId])
  const isEnded = (purchaseRequestId = '') => FINAL.includes(statusOf(purchaseRequestId)!)
  const isWaiting = (purchaseRequestId = '') => ![undefined, ...EDITABLE, ...FINAL].includes(statusOf(purchaseRequestId))
  // 연결된 구매요청이 있으면 그 단계를 보여 줌. 여러 건이거나 연결을 확인하지 못했으면 어느 것의 단계인지 알 수 없음
  const linked = summary?.linkStatus === 'LINKED' && summary.prNos.length === 1 ? summary.prNos[0] : undefined
  const staged = channel === 'BUYER' && reopened && !reads ? undefined : linked // 품목을 알기 전에 다른 품목의 단계를 보이지 않음
  const asking = summary?.prNos.length ? undefined : statusOf(lines.flatMap((l) => l.drafts ?? []).at(-1))
  const freshOf = ({ purchaseRequestId, purchaseRequestLineId }: { purchaseRequestId?: string; purchaseRequestLineId: string }) => {
    const d = draftLines[purchaseRequestLineId]?.purchaseRequestId ?? purchaseRequestId ?? ''
    return upToDate(drafts[d], versions.current.get(d)!)
  }
  const locked = phase !== 'idle' || saving || settling > 0
  const shownDetail = alertDetail ?? detail
  const holdSaving = (on: boolean, refresh = true) => {
    setSaving(on)
    if (!on && refresh) tellHold()
  }
  const waiting = phase === 'working' && lines.at(-1)?.from === 'user'
  const fresh = !lines.length && !lineId && phase === 'idle' && !failure
  return (
    <main className="main">
      {/* 대화 정보가 늦게 와도 읽던 글이 밀리지 않게 자리를 먼저 잡음 */}
      {conversationId && (
        <header className="top" tabIndex={-1}>
          {summary && <h1>{titleOf(summary)}</h1>}
          {summary === null && <p className="top-note" role="status">대화 정보를 불러오지 못했어요.</p>}
          {!!summary?.prNos.length && <span>{linkOf(summary)}</span>}
          <StageBar key={lineId} channel={channel} status={asking} prNo={staged} lineId={lineId} changes={turns + reads + holds + moves} onSignedOut={onSignedOut} />
          {channel === 'BUYER' && linked && lineId && <button type="button" className="btn btn-sec" onClick={() => setAuditing(true)}>업무 기록</button>}
          {channel === 'BUYER' && linked && lineId && <button type="button" className="btn btn-sec" onClick={() => setMetering(true)}>AI 사용량</button>}
        </header>
      )}
      {auditing && linked && lineId && <AuditPanel me={me} prNo={linked} lineId={lineId} onClose={() => setAuditing(false)} onSignedOut={onSignedOut} />}
      {shownDetail && <HoldPanel me={me} source={shownDetail} changes={holds} locked={locked} saving={saving}
        onSaving={holdSaving} onClose={alertDetail ? onCloseAlertDetail : () => setDetail(undefined)} onSignedOut={onSignedOut} />}
      {metering && linked && lineId && <UsagePanel prNo={linked} lineId={lineId} onClose={() => setMetering(false)} onSignedOut={onSignedOut} />}
      <div className="thread" ref={thread} tabIndex={-1} onScroll={watch}>
        <div className={`col${fresh ? ' home' : ''}`} aria-busy={phase === 'loading' || phase === 'working'}>
          {fresh && <div className="hello"><span className="ai-mark" aria-hidden="true" /><h2>{me.displayName}님, 안녕하세요</h2></div>}
          {fresh && channel === 'BUYER' && <BriefingList changes={holds} onDetail={(requestId) => setDetail({ requestId })} onAsk={(text) => { ask(text); thread.current!.parentElement!.querySelector('textarea')!.focus() }} onSignedOut={onSignedOut} />}
          {fresh && channel === 'BUYER' && <UnlinkedReplies empNo={me.empNo} onSignedOut={onSignedOut} />}
          {fresh && channel === 'BUYER' && <CodeMappings onSignedOut={onSignedOut} />}
          {lineId && <div className="msg-ai"><span className="ai-mark" aria-hidden="true" /><RecommendCard key={lineId} empNo={me.empNo} lineId={lineId} aim={aim} changes={turns + reads + holds} readOnly={phase === 'closed'} onDetail={linked && !locked ? () => setDetail({ prNo: linked, lineId }) : undefined} onStay={() => { stick.current = false }} onReread={() => setMoves((n) => n + 1)} onSignedOut={onSignedOut} /></div>}
          {lines.map((l) => l.from === 'user'
            ? <Fragment key={l.id}><div className="msg-user"><span className="sr">나: </span>{l.text}</div>{l.note && <p className="note">{l.note}</p>}</Fragment>
            : <div key={l.id} className={`msg-ai${phase === 'working' && l === lines.at(-1) ? ' working' : ''}`}><span className="ai-mark" aria-hidden="true" /><div>
                {piecesOf(l.text, l.asked).map(({ text, targets }, i) => (
                  <Fragment key={i}>
                    {text && <p>{i === 0 && <span className="sr">벤핏: </span>}{text}</p>}
                    {targets && (
                      <div className="choice" role="group" aria-label="구매요청 고르기">
                        <ul>
                          {targets.map((t) => (
                            <li key={t.purchaseRequestId}><button type="button" disabled={locked || l !== lines.at(-1)} onClick={() => { ask(`구매요청 ${t.erpPrNo}`); thread.current!.parentElement!.querySelector('textarea')!.focus() }}><b>{t.erpPrNo}</b><span>{t.itemNames.join(', ')}</span></button></li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </Fragment>
                ))}
                {l.missing?.map((m, i) => {
                  const fields = missingOf(stillMissing(freshOf(m), m.purchaseRequestLineId, m.fields))
                  return fields && <p key={i} className="note">{nameOf(draftLines[m.purchaseRequestLineId]) ?? '품목'} · 더 필요한 것: {fields}</p>
                })}
                {l.consent && <ConsentCard conversationId={id.current!} asked={l.consent} stale={l !== lastConsent} locked={locked} onDraft={(d, versionNo) => agreed(l.id, d, versionNo)} onRefused={() => { for (const d of lastDraftOf.keys()) void showDraft(d) }} onSaving={setSaving} onSignedOut={onSignedOut} />}
                {/* 지금 할 일인 품목 고르기가 맨 아래에 보이게 초안을 위에 둠 */}
                {l.drafts?.map((d) => lastDraftOf.get(d) === l && <DraftCard key={d} draft={upToDate(drafts[d], versions.current.get(d)!)} failed={unread[d]} hidden={!!veiled[d]} locked={locked} edit={edits[d]} onEdit={(e) => setEdits((all) => ({ ...all, [d]: e }))} packOf={(line) => packShown(line, packs[packKey(line)], lastChoice.get(line.purchaseRequestLineId)?.items)} onPack={(line, p) => setPacks((all) => ({ ...all, [packKey(line)]: p && { ...all[packKey(line)], ...p } }))} onReload={(until) => showDraft(d, until)} onSaved={(lineId, s) => saved(d, lineId, s)} onSaving={setSaving} onStatus={(now) => { setSeen((all) => ({ ...all, [d]: now })); onDraftEnd() }} onSignedOut={onSignedOut} />)}
                {l.choices?.map((c, i) => <ItemChoiceCard key={i} choice={c} purchaseRequestId={draftLines[c.purchaseRequestLineId]?.purchaseRequestId ?? c.purchaseRequestId} line={draftLines[c.purchaseRequestLineId]} stale={lastChoice.get(c.purchaseRequestLineId) !== c} ended={isEnded(draftLines[c.purchaseRequestLineId]?.purchaseRequestId ?? c.purchaseRequestId)} waiting={isWaiting(draftLines[c.purchaseRequestLineId]?.purchaseRequestId ?? c.purchaseRequestId)} draft={freshOf(c)} locked={locked} versions={versions.current} readDraft={readDraft} onSaved={saved} onSaving={setSaving} onSignedOut={onSignedOut} />)}
                {/* 걸러 낸 뒤의 순번을 key로 쓰면 앞 카드의 상태를 물려받음 */}
                {l.holds?.map((h, i) => pressable(l.holds!).includes(h) && <HoldCard key={i} empNo={me.empNo} action={h} stale={lastHold.get(`${h.scope} ${h.target}`) !== h} locked={locked} onSaving={(on) => holdSaving(on)} onSignedOut={onSignedOut} />)}
                {l.holds && pressable(l.holds) !== l.holds && <p className="note">품목이 여러 개예요. 어느 품목인지 하나씩 말씀해 주시면 버튼을 보여 드릴게요.</p>}
                {l.note && <p className="note">{l.note}</p>}
              </div></div>)}
          {waiting && <div className="msg-ai working"><span className="ai-mark" aria-hidden="true" /><p className="muted">요청을 읽고 있어요</p></div>}
          {failure && (
            <div className={`msg-ai${failure.calm ? '' : ' error'}`} role={failure.calm ? 'status' : 'alert'}>
              <span className="ai-mark" aria-hidden="true" />
              <div><p>{failure.text}</p>{failure.actions?.map((a) => (
                <button key={a.label} type="button" className="btn btn-sec" disabled={saving} onClick={(e) => { a.run(); (e.currentTarget.closest('main')!.querySelector('textarea') ?? thread.current!).focus() }}>{a.label}</button>
              ))}</div>
            </div>
          )}
        </div>
      </div>
      <p className="sr" role="status">{phase === 'working' ? '벤핏이 답하는 중' : phase === 'idle' && lines.at(-1)?.from === 'venfit' && !failure ? '답변 끝' : ''}</p>
      {(phase === 'idle' || phase === 'working' || (phase !== 'closed' && lines.length > 0)) && (
        <div className="dock"><Composer initial={unsentOf(me.empNo, conversationId)} onType={(text) => keepUnsent(me.empNo, id.current, text)} suggestions={fresh ? SUGGESTIONS[channel] : []} working={phase === 'working'} blocked={phase === 'loading' || phase === 'failed' || saving} onSend={ask} onStop={() => running.current?.abort('stop')} /></div>
      )}
    </main>
  )
}
