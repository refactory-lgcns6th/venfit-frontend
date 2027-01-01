// 백엔드가 준비되기 전에 화면을 확인하는 가짜 응답. 모양은 API 명세 v0.6을 따름. 이미지에는 들어가지 않음
// 실행: npm run mock. 로그인할 사람은 MOCK_USER로 고름(requester, buyer, norole). 오류는 MOCK_ME_ERROR=NETWORK_NOT_ALLOWED처럼 고름
// 대화에서 '끊김', '한도', '만료', '장애', '긴 답'이 든 문장을 보내면 그 상황을 흉내 냄. /chat/readonly와 /chat/expired도 있음
// '후보', '미등록', '조회 실패', '권한'이 든 문장은 ERP 품목 고르기. '후보 하나'는 후보가 1건이고, '미등록 비슷한'은 이름이 비슷한 품목이 있어 미등록을 거절함. '환산'을 같이 쓰면 수량 보류, '충돌'을 같이 쓰면 저장할 때 초안이 바뀌어 있음. '빠진'은 더 필요한 항목
// '초안'은 구매요청 초안 카드. '완성'을 같이 쓰면 빠진 것이 없고, '늦은'은 옛 버전이 먼저 조회되고, '초안 실패'는 조회 실패
// '완성 초안'에 '등록 지연', '등록 거절', '등록 금지', '등록 차단', '등록 누락', '응답 유실', '충돌'을 같이 쓰면 ERP 등록 결과가 그렇게 됨. '등록 금지'는 ERP가, '등록 차단'은 ERP에 보내기 전에 권한이 없다고 거절함. '등록 누락'은 규격이 빠졌다고 거절함
// '초안'에 '취소 오류', '이미 등록', '취소 지연', '취소 유실'을 같이 쓰면 초안을 취소할 때 그렇게 됨
// '되묻기'가 든 문장은 어느 구매요청인지 고르기
// '용역'이 든 문장은 용역을 빼고 접수할지 묻기. '모름'을 같이 쓰면 수량과 단위가 비고, '규격'을 같이 쓰면 규격과 빠진 항목이 붙고, '동의 유실'은 저장했지만 첫 응답이 없고, '동의 없음'은 질문을 찾지 못하고, '동의 잠김'은 이어진 초안을 고칠 수 없고, '동의 보존'은 보존 기간이 지남
// '보류', '전체 보류', '두 품목 보류', '재개'가 든 문장은 보류·재개 버튼. 사유에 '삭제'를 쓰면 보류·재개 거절, '이미'를 쓰면 보류 중이 아니라서 재개 거절
// PR 번호가 있는 지난 대화는 번호마다 진행 단계가 다름. PR-2026-1001은 삭제됨, PR-2026-1004는 조회 실패, PR-2026-1007과 1019는 보류 중
// '알림'이 든 문장은 새 알림을 하나 보냄. 처음 알림은 MOCK_ALERTS=empty, partial, error로 고름
// 업체 데이터 적용 상태는 MOCK_MIRROR=none, failed로 고름
// 첫 화면의 할 일은 MOCK_BRIEFING=empty, partial, error로 고름
// 견적요청의 납품 장소에 '유실'을 쓰면 접수했지만 응답이 없고, '중단'은 초안 작성이 멈춤, '거절'은 업체가 바뀜. PR-2026-1022는 견적요청 상태의 첫 조회가 실패, PR-2026-1023은 만든 초안이 늦게 조회됨
// 목록에서 품목명으로 '일부', '장애'를 찾으면 일부 조회와 조회 실패, '멈춘 업무' 대화는 이어쓰기, '삭제된 업무' 대화는 이어쓰기 거절
import { randomUUID } from 'node:crypto'
import { createServer, type ServerResponse } from 'node:http'
import { json as readJson } from 'node:stream/consumers'
import { setTimeout as wait } from 'node:timers/promises'

const users = {
  requester: { empNo: 'E1001', displayName: '신상혁', roles: ['REQUESTER'], erpScopes: ['erp.write'] },
  buyer: { empNo: 'E2001', displayName: '한지산', roles: ['BUYER'], erpScopes: ['erp.write'] },
  norole: { empNo: 'E9001', displayName: '김새봄', roles: [], erpScopes: [] },
}
const me = users[(process.env.MOCK_USER ?? 'buyer') as keyof typeof users]
const status: Record<string, number> = { VENDOR_NOT_REGISTERED: 409, NOT_POST_HANDOFF: 409, TARGET_NOT_APPROVED: 409, NO_PRICE_CUT_REQUEST: 422, LEGAL_REVIEW_REQUIRED: 409, LEGAL_ACK_REQUIRED: 409, SEND_LIMIT_REACHED: 429, METADATA_LIMIT_REACHED: 429, SUPERSEDED: 409, LINE_CLOSED: 409, INVALID_DUE_DATE: 422, NOT_LATE: 409, NO_VALID_QUOTE: 409, REVIEW_VERSION_STALE: 409, ALREADY_SELECTED: 409, BUYER_HOLD: 409, NEGOTIATION_NOT_CLOSED: 409, DRAFT_NOT_EDITABLE: 409, LAST_LINE: 409, ALREADY_ATTRIBUTED: 409, RECOMMENDATION_IN_PROGRESS: 409, RFQ_ALREADY_SENT: 409, ALREADY_SENT: 409, ERP_NOT_READY: 409, RECIPIENT_NOT_ALLOWED: 422, FALLBACK_ACK_REQUIRED: 409, VENDOR_NOT_ELIGIBLE: 422, NO_TARGET_SELECTED: 422, AUTH_REQUIRED: 401, FORBIDDEN: 403, NETWORK_NOT_ALLOWED: 403, NOT_FOUND: 404, VALIDATION_FAILED: 422, VERSION_MISMATCH: 409, ALREADY_REGISTERED: 409, ITEM_AMBIGUOUS: 422, ERP_FORBIDDEN: 403, IDEMPOTENCY_CONFLICT: 409, REASON_REQUIRED: 422, EVIDENCE_REQUIRED: 422, ALREADY_COMPLETED: 409, MAIL_UNAVAILABLE: 503, ERP_UNAVAILABLE: 503, SESSION_READ_ONLY: 409, NOT_RESUMABLE: 409, RETENTION_EXPIRED: 410, USAGE_LIMIT_REACHED: 429 }

type Message = { chatMessageId: string; turnId: string; role: 'USER' | 'ASSISTANT'; content: string; refs: null; createdAt: string }
const chats = new Map<string, Message[]>()
const answered = new Map<string, string>() // clientMessageId → turnId
let failedOnce = false
let questionDone: string | undefined // 업체 질문에 답변했다고 표시한 때

type Summary = { conversationId: string; lastActiveAt: string; isReadOnly: boolean; linkStatus: string; prNos: string[]; items: { itemCode: string; itemName: string }[]; hasActiveWork: boolean }
const summaries = new Map<string, Summary>()
const paused = new Set<string>()
type Line = { purchaseRequestLineId: string; lineNo: number; rawText: string; itemName: string; erpItemCode: string | null; lineStatus: string; requestedQty: string; requestedUom: string; erpQty?: string; erpUom?: string; missingFields: string[]; needsReconfirm: string[]; holdReason?: string; conversionEvidence?: unknown; specs?: unknown; requestedDeliveryDate?: string | null }
type Draft = { purchaseRequestId: string; versionNo: number; status: string; lines: Line[]; conflict?: boolean; similar?: boolean; stale?: number; broken?: boolean; submit?: string; cancel?: string; edit?: string; key?: string; erpPrNo?: string; rejectReason?: string; rejectedLines?: unknown[] }
const holds = new Map<string, { body: string; data: unknown }>() // Idempotency-Key → 처음 결과
const deletedTargets = new Set<string>()
const vendors = ['한빛정밀', '대성기공']
// 품목마다 견적요청을 만든 업체. PR-2026-2001은 품목이 둘이고, PR-2026-2005는 아직 없음. 셋째 업체는 보내기 전임
const sentVendors = (i: number, n: number) => i === 4 ? [] : [['한빛정밀', 'REPLY_WAIT'], ['대성기공', 'NO_REPLY'], ['새론테크', 'DRAFT_APPROVAL_WAIT']].map(([vendorName, status], v) => ({ rfqVendorId: `rv-${2001 + i}-${n}-${v}`, vendorId: v + 1, vendorName, status }))
const registered = ['글라스 리프트 핀', '볼베어링 6204', '육각볼트 M8', '오링 P22', '타이밍 벨트', '리니어 가이드'].map((itemName, i) => ({ purchaseRequestId: randomUUID(), erpPrNo: `PR-2026-${2001 + i}`, status: 'REGISTERED', lines: [itemName, ...(i ? [] : ['진공 패드'])].map((name, n) => ({ purchaseRequestLineId: randomUUID(), lineNo: n + 1, itemName: name, requestedQty: `${100 * (n + 1)}.000`, requestedUom: 'EA', rfqVendorStatuses: sentVendors(i, n) })) }))
// [묶음, 종류, 구매요청 순번, 기한까지 남은 시간, 업체]. 마지막 줄은 상세를 불러오지 못하는 구매요청
const tasks: [string, string, number, number?, string?][] = [
  ['OVERDUE', 'DEADLINE', 1, -30, vendors[0]], ['DUE_TODAY', 'APPROVAL_PENDING', 2, 0, vendors[1]], ['DUE_TODAY', 'VENDOR_QUESTION', 1, 0, vendors[1]],
  ['UPCOMING', 'REPLY_ARRIVED', 3, 50, vendors[0]], ['UPCOMING', 'RECOMMENDATION_DONE', 4, 80], ['NO_DUE', 'NEW_PR', 0], ['NO_DUE', 'RECOMMENDATION_IN_PROGRESS', 5], ['NO_DUE', 'HANDOFF_RESULT', 6],
  ['NO_DUE', 'RECOMMENDATION_FAILED', 4], ['NO_DUE', 'RECOMMENDATION_STOPPED', 5], ['NO_DUE', 'VENDOR_SELECTION_PENDING', 3],
]
const drafts = new Map<string, Draft>() // 대화마다 초안 하나
const consents = new Map<string, { includedLines: { rawText: string; itemName: string; requestedQty: string | null; requestedUom: string | null; specs?: unknown; missingFields?: string[] }[]; text: string; consent?: string }>() // 대화와 턴마다 용역 제외 동의
for (const [i, itemName] of ['멈춘 업무 베어링', '삭제된 업무 벨트', ...Array.from({ length: 24 }, (_, n) => `육각볼트 M${n + 4}`)].entries()) {
  const conversationId = randomUUID()
  const lastActiveAt = new Date(Date.now() - (i + 1) * 7 * 3600_000).toISOString()
  const registered = i % 3 !== 0
  summaries.set(conversationId, { conversationId, lastActiveAt, isReadOnly: i < 2, linkStatus: registered ? 'LINKED' : 'BEFORE_REGISTRATION', prNos: registered ? [`PR-2026-${1000 + i}`] : [], items: [{ itemCode: `VDF-${100 + i}`, itemName }], hasActiveWork: i % 4 === 0 })
  if (i < 2) paused.add(conversationId)
  chats.set(conversationId, [{ chatMessageId: randomUUID(), turnId: conversationId, role: 'USER', content: `${itemName} 견적을 알려 주세요`, refs: null, createdAt: lastActiveAt }, { chatMessageId: randomUUID(), turnId: conversationId, role: 'ASSISTANT', content: '가짜 응답이에요.', refs: null, createdAt: lastActiveAt }])
}

// 첫 구매요청은 품목마다 대화가 하나, 둘째는 한 품목에 대화가 둘, 셋째부터는 없음
const conversationLines = new Map<string, string>()
for (const [i, l] of [[0, 0], [0, 1], [1, 0], [1, 0]]) {
  const conversationId = randomUUID()
  conversationLines.set(conversationId, registered[i].lines[l].purchaseRequestLineId)
  summaries.set(conversationId, { conversationId, lastActiveAt: new Date(Date.now() - 9 * 86400_000).toISOString(), isReadOnly: false, linkStatus: 'LINKED', prNos: [registered[i].erpPrNo], items: [{ itemCode: `VDF-${200 + i}`, itemName: registered[i].lines[l].itemName }], hasActiveWork: false })
  chats.set(conversationId, [{ chatMessageId: randomUUID(), turnId: conversationId, role: 'ASSISTANT', content: `${registered[i].erpPrNo} ${registered[i].lines[l].itemName} 대화예요.`, refs: null, createdAt: new Date().toISOString() }])
}
// PR 하나에 연결된 대화는 품목 하나의 대화로 봄. PR-2026-1016만 품목이 둘임
const lineIdsOf = (conversationId: string) => {
  const line = conversationLines.get(conversationId)
  if (line) return [line]
  const prNos = summaries.get(conversationId)?.prNos ?? []
  return prNos.length !== 1 ? [] : prNos[0].endsWith('1016') ? ['line-1016', 'line-1016-2'] : [`line-${prNos[0].slice(-4)}`]
}
// PR 번호 끝자리마다 추천 결과가 다름. 나머지는 3곳을 추천함
const judge = (met: number, unmet: number, unknown: number) => [...Array(met).fill('MET'), ...Array(unmet).fill('UNMET'), ...Array(unknown).fill('UNKNOWN')].map((verdict, i) => ({ criterionKey: `C${i}`, criterionSource: ['BASE', 'BASE', 'CUSTOMER_ITEM', 'PR_EXTRA', 'BUYER_ADDED'][i], isRequired: i === 0, verdict, reason: '가짜 판정' }))
type Criterion = { criterionKey: string; criterionSource: string; isRequired: boolean; text: string; value: null; isAmbiguous: boolean; metaCode?: string }
const runOf = (n: number) => {
  const all = [
    ['한빛정밀', true, 'TRADABLE', 'VERIFIED', 4, judge(5, 0, 0), '요청 규격이 모두 일치하고 같은 품목을 납품한 실적이 있음'],
    ['대성기공', true, 'TRADABLE', 'PARTIAL', 3, judge(4, 0, 1), '규격 4개 중 3개가 일치함. 표면 처리 방식은 견적요청에서 확인이 필요함'],
    ['새론테크', false, 'UNREGISTERED', 'VERIFIED', 4, judge(3, 1, 1), '규격은 모두 일치하지만 거래 실적이 없음'],
    ['미래하이텍', false, 'UNREGISTERED', 'PENDING', null, judge(3, 0, 2), '규격 대조를 마치지 못해 나머지 조건으로 평가함'],
    ['동서볼트', true, 'TRADABLE', 'NOT_MATCHED', 0, judge(2, 2, 1), '대체 규격만 취급해 확인이 필요함'],
  ].map(([vendorName, isExistingSupplier, erpTradingStatus, specMatch, matchedSpecCount, judgments, reason], i) => ({ evalCandidateId: `c${i}`, vendorId: i + 1, vendorName, isExistingSupplier, erpTradingStatus, status: 'RECOMMENDABLE', rank: i + 1, shownRound: 1, reason, specMatch, matchedSpecCount, totalSpecCount: 4, judgments }))
  const run = { evalRunId: `run-${n}`, trigger: 'PR_REGISTERED', status: 'DONE', result: 'RECOMMENDED' as string | null, noneReason: null as string | null, criteria: judge(5, 0, 0).map((j, i): Criterion => ({ criterionKey: j.criterionKey, criterionSource: j.criterionSource, isRequired: j.isRequired, text: ['기술·공급 역량', '기업 안정성', '회사 품질 기준', '표면 처리: 무전해 니켈', '유효한 품질 인증서'][i], value: null, isAmbiguous: false, ...(i !== 3 && { metaCode: `M${i}` }) })), exclusions: [{ reason: 'CLOSED', count: 2 }, { reason: 'REQUIRED_UNKNOWN', count: 1 }], shownRounds: 1, hasMore: false, isFallbackModel: n === 1008, fallbackAckAt: acked.get(n) ?? null, vendors: all.slice(0, 3) }
  const none = { result: 'NONE', vendors: [] }
  const criteria = run.criteria.filter((c) => c.criterionSource !== 'BUYER_ADDED') // 등록할 때는 담당자가 추가한 조건이 없음
  if (n === 1002) return { ...run, shownRounds: moreShown() ? 2 : 1, hasMore: !moreShown(), vendors: moreShown() ? [...all, ...['가온정공', '다온테크'].map((vendorName, i) => ({ ...all[2], evalCandidateId: `m${i}`, vendorId: 11 + i, vendorName, rank: 6 + i, shownRound: 2, reason: '같은 조건에서 다음 순위로 평가됨' }))] : all }
  if (n === 1005) return { ...run, ...none, noneReason: 'NO_CANDIDATE', exclusions: [] }
  if (n === 1007 && (heldAt.has(n) || !searched.has(n))) { searched.add(n); return { ...run, status: 'EVALUATING', result: null, exclusions: [], vendors: [] } } // 다음 조회부터 끝나 있음
  if (n === 1010) return { ...run, ...none }
  if (n === 1011) return { ...run, ...none, criteria, result: 'LOOKUP_FAILED', exclusions: [] }
  if (n === 1014) return { ...run, ...none, criteria, status: 'STOPPED', result: null, exclusions: [] }
  return n === 1013 ? undefined : run
}
// U-045. 품목마다 세 번 중 한 번은 이미 스스로 조사한 것으로 봄. 셋째 업체만 고르면 끝까지 조사하지 못하고, PR-2026-1010은 조사한 뒤 추천이 나옴
// U-044도 새 실행이라 같은 목록에 둠. 문구에 '실패'가 있으면 끝까지 하지 못하고, '모호'가 있으면 모든 업체에서 판단하지 못함. 나머지 조건은 첫째 업체만 맞지 않음
const heldAt = new Map<number, number>([[1007, Date.now()], [1019, Date.now()]]) // 보류한 품목과 시각. 재개할 때까지 작업의 시계가 멈춤
const lineOf = (n: number) => n % 1000 + 1000 // 협상, 재문의 같은 메일은 품목 번호에 천 단위를 더해 둠
const clock = (n: number) => heldAt.get(lineOf(n)) ?? Date.now()
const resumeWork = (n: number) => {
  const pausedFor = Date.now() - clock(n)
  heldAt.delete(n)
  for (const job of [...digs.get(n) ?? [], ...[n, n + 5000].flatMap((k) => rfqs.get(k) ?? []), ...n === 1002 ? [more] : [], ...[...legals].filter(([version]) => lineOf(mailNo(version)) === n).map(([, r]) => r)]) if (job.readyAt > Date.now() - pausedFor) job.readyAt += pausedFor
}
// 하던 일은 멈추고, 보류한 뒤 받은 일은 시작하지 않음
const taskOf = (n: number, operationId: string, { readyAt, stopped }: { readyAt: number; stopped?: boolean }, takes: number) => {
  const held = heldAt.has(lineOf(n)) && readyAt > clock(n)
  const status = held ? readyAt - takes < clock(n) ? 'STOPPED' : 'PENDING' : clock(n) < readyAt ? 'RUNNING' : stopped ? 'FAILED' : 'DONE'
  return { data: { operationId, kind: 'TASK_RUN', status, ...(status === 'STOPPED' && { error: 'BUYER_HOLD' }), updatedAt: new Date().toISOString() } }
}
type Dig = { key: string; taskRunId: string; readyAt: number; stopped: boolean; targets: { vendorId: number; metaCodes: string[] }[]; conditions?: { text: string; isRequired: boolean }[]; removes?: string[] }
const digs = new Map<number, Dig[]>()
const dugOf = (n: number, before = false) => {
  const first = runOf(n)
  const done = (digs.get(n) ?? []).filter((d) => !d.stopped && clock(n) >= d.readyAt).slice(0, before ? -1 : undefined)
  if (!first || !done.length) return first
  const run = first.status === 'DONE' && first.result !== 'LOOKUP_FAILED' ? first : runOf(1000)! // 첫 추천을 마치지 못했어도 다시 추천하면 결과가 나옴
  const found = (vendorId: number, i: number) => done.some((d) => !d.conditions && (!d.targets.length || d.targets.some((t) => t.vendorId === vendorId && t.metaCodes.includes(`M${i}`))))
  const vendors = (run.vendors.length ? run : runOf(1000)!).vendors.map((v) => ({ ...v, judgments: (v.judgments as ReturnType<typeof judge>).map((j, i) => j.verdict === 'UNKNOWN' && i !== 3 && found(v.vendorId as number, i) ? { ...j, verdict: 'MET' } : j) }))
  const next = { ...run, evalRunId: `run-${n}-${done.length}`, trigger: done.at(-1)!.conditions ? 'ADDED_CONDITION' : 'EVIDENCE_REQUEST' }
  if (!run.vendors.length && done.every((d) => d.conditions)) return next
  const removed = [...done.flatMap((d) => d.removes ?? []), ...run.criteria.map((c) => c.criterionKey).filter((key) => !first.criteria.some((c) => c.criterionKey === key))]
  const added = done.flatMap((d, k) => (d.conditions ?? []).map((c, i): Criterion => ({ criterionKey: `B${k}-${i}`, criterionSource: 'BUYER_ADDED', ...c, value: null, isAmbiguous: c.text.includes('모호') }))).filter((c) => !removed.includes(c.criterionKey))
  const judged = vendors.map((v, i) => ({ ...v, judgments: [...v.judgments.filter((j) => !removed.includes(j.criterionKey)), ...added.map((c) => ({ criterionKey: c.criterionKey, criterionSource: c.criterionSource, isRequired: c.isRequired, verdict: c.isAmbiguous ? 'UNKNOWN' : i ? 'MET' : 'UNMET', reason: '가짜 판정', ...(c.isAmbiguous && { unknownReason: 'AMBIGUOUS' }) }))] }))
  const out = judged.filter((v) => v.judgments.some((j) => j.isRequired && j.verdict !== 'MET'))
  const kept = [...judged.slice(added.length ? 1 : 0), ...judged.slice(0, added.length ? 1 : 0)].filter((v) => !out.includes(v)).map((v, i) => ({ ...v, rank: i + 1, ...(added.length && { reason: `추가한 조건까지 보고 다시 평가함. ${v.reason}` }) }))
  const exclusions = [...run.exclusions, ...(out.length ? [{ reason: added.some((c) => c.isRequired && c.isAmbiguous) ? 'REQUIRED_UNKNOWN' : 'REQUIRED_UNMET', count: out.length }] : [])]
  return { ...next, result: kept.length ? 'RECOMMENDED' : 'NONE', criteria: [...run.criteria.filter((c) => !removed.includes(c.criterionKey)), ...added], exclusions, vendors: kept }
}
const more = { key: '', taskRunId: '', readyAt: Infinity } // PR-2026-1002에서 추가 후보를 찾는 작업. 업체는 접수할 때 나오고 작업은 5초 걸림
const moreShown = () => !!more.key
const searched = new Set<number>()
const mailStatus: Record<string, string> = { REPLY_WAIT: 'DONE', REPLY_CHECK_WAIT: 'DONE', SEND_RESULT_WAIT: 'EXECUTING', QUOTED: 'DONE', QUOTE_REVIEW: 'DONE', NO_REPLY: 'DONE', REPLIED_NO_QUOTE: 'DONE', ENDED: 'CLOSED' }
const sentState: Record<string, string> = { SUCCEEDED: 'REPLY_WAIT', FAILED: 'DRAFT_APPROVAL_WAIT', REJECTED: 'DRAFT_APPROVAL_WAIT', UNKNOWN: 'SEND_RESULT_WAIT', NOT_PROCESSED: 'DRAFT_APPROVAL_WAIT' }
const mapped = new Set<string>() // 확정한 ERP 대응
const mailAcks = new Map<string, string>() // 대체 모델이 쓴 초안을 확인한 시각
type Send = { executionId: string; approvalId: string; status: string; targetId: string; draft: string; action: 'MAIL_SEND'; checks: number; externalRef: string | null; startedAt: string }
const sends = new Map<string, Send>() // 승인의 요청 키마다 하나
const rejects = new Map<string, number>() // 거절한 초안과 그 판
const mails = new Map<string, { versionNo: number; to: string[]; subject: string; body: string }>() // 고친 메일 초안
const viewed = new Set<string>() // 근거나 거래 실적을 한 번이라도 조회한 업체
const closed = new Map([[1001, { closedReason: 'PR_DELETED', closedAt: '2026-12-26T05:30:00Z' }], [1013, { closedReason: 'LINE_DELETED', closedAt: '2026-12-27T00:10:00Z' }]]) // ERP에서 삭제돼 끝난 품목
const listed = new Map<string, number>() // 목록에서 준 구매요청 ID와 ERP 번호의 끝자리
const holdRecords = new Map<string, { purchaseRequestLineId?: string; kind: string; createdAt: string; detail: { reason: string } }[]>()
const held = (requestId: string, lineId?: string) =>
  holdRecords.get(requestId)?.find((r) => r.purchaseRequestLineId === lineId)?.kind === 'HOLD'
const heldLine = (requestId: string, lineId: string) => held(requestId) || held(requestId, lineId)
const linesOf = (requestId: string) => {
  const pr = registered.find((r) => r.purchaseRequestId === requestId)
  if (pr) return pr.lines
  const n = listed.get(requestId)
  if (n === undefined) return []
  const number = n + 1000
  return [{ purchaseRequestLineId: `line-${number}`, lineNo: 1, erpItemCode: null, itemName: '육각볼트', ...closed.get(number) }]
}
const requestOf = (lineId: string) => registered.find((r) => r.lines.some((l) => l.purchaseRequestLineId === lineId))?.purchaseRequestId ??
  [...listed.keys()].find((id) => linesOf(id).some((l) => l.purchaseRequestLineId === lineId))
const recordHold = (requestId: string, purchaseRequestLineId: string | undefined, kind: string, reason: string, createdAt: string) => {
  holdRecords.set(requestId, [{ purchaseRequestLineId, kind, detail: { reason }, createdAt }, ...holdRecords.get(requestId) ?? []])
}
recordHold(registered[3].purchaseRequestId, registered[3].lines[0].purchaseRequestLineId, 'HOLD', '예산 확인', new Date().toISOString())
let stageRead: number | undefined // PR-2026-1022의 진행 단계를 마지막으로 준 때
const handedOver = new Set<string>() // 담당자가 바뀐 품목. 납품 장소에 '담당'을 쓰면 그때 바뀜
const targets = new Map<number, Set<number>>([[1017, new Set([1, 9])]]) // 품목마다 고른 업체. 9는 표에 없는 업체
// 품목마다 하나인 견적요청. 업체를 처음 고를 때 생기고 회신 기한은 7일 뒤임. PR-2026-1002의 셋째는 초안이 있고 다섯째는 이미 보냄
type Rfq = { rfqId: string; conditions: { deliveryPlace?: string; paymentTerms?: string }; replyDeadline: string; made: Map<number, string>; deadlines: Map<number, string>; key?: string; taskRunId?: string; readyAt: number; ids: number[]; stopped?: boolean; reads: number; late?: boolean }
const rfqs = new Map<number, Rfq>()
const rfqOf = (n: number) => {
  const yesterday = new Date(Date.now() - 86400_000).toISOString()
  const rfq = rfqs.get(n) ?? { rfqId: randomUUID(), conditions: n === 1002 ? { deliveryPlace: '아산 1공장' } : {}, replyDeadline: new Date(Date.now() + 7 * 86400_000).toISOString(), made: new Map(n === 1002 ? [[2, 'NO_REPLY'], [3, 'DRAFT_APPROVAL_WAIT'], [5, 'REPLY_CHECK_WAIT']] : n === 1025 ? [[1, 'QUOTED'], [2, 'QUOTED'], [3, 'QUOTE_REVIEW'], [4, 'NO_REPLY'], [5, 'REPLIED_NO_QUOTE']] : n === 1013 ? [[1, 'ENDED'], [2, 'ENDED'], [4, 'ENDED']] : []), deadlines: new Map(n === 1002 ? [[2, yesterday], [5, yesterday]] : n === 1025 ? [[4, yesterday]] : []), readyAt: 0, ids: [], reads: 0 }
  rfqs.set(n, rfq)
  if (rfq.ids.length && clock(n) >= rfq.readyAt) {
    for (const id of rfq.stopped ? [] : rfq.ids) {
      rfq.made.set(id, 'DRAFT_APPROVAL_WAIT')
      targets.get(n)?.delete(id)
    }
    rfq.ids = []
  }
  return rfq
}
let askedFor: string[] = [] // 마지막으로 다시 묻기로 한 항목
// 협상 메일은 번호에 3000, 재문의 메일은 5000, 통지 메일은 9000을 더한 견적요청의 메일로 둠
for (const id of [1, 2]) rfqOf(4025).made.set(id, 'DRAFT_APPROVAL_WAIT')
type LegalReview = { key: string; taskRunId: string; readyAt: number; rating?: string; acked?: boolean } // 등급이 없으면 끝까지 검토하지 못함
const legals = new Map<string, LegalReview>() // 메일 초안의 판마다 하나
const mailNo = (version: string) => Number(version.split('-')[1])
const legalStatus = (version: string) => { const r = legals.get(version); return !r ? undefined : !r.rating || clock(mailNo(version)) < r.readyAt ? 'LEGAL_REVIEW' : ['RISK', 'UNDETERMINED'].includes(r.rating) && !r.acked ? 'ACK_WAIT' : undefined }
const extraOf = (n: number, vendorId: number, plus: number) => {
  const state = n < 5000 && rfqs.has(n + plus) ? rfqOf(n + plus).made.get(vendorId) : undefined
  const id = `d-${n + plus}-${vendorId}`
  return state ? [{ draftId: id, kind: plus === 3000 ? 'NEGOTIATION_MAIL' : plus === 5000 ? 'REINQUIRY_MAIL' : 'NOTICE_MAIL', status: mailStatus[state] ?? (rejects.get(id) === (mails.get(id)?.versionNo ?? 1) ? 'WRITING' : 'APPROVAL_WAIT'), sentAt: mailStatus[state] === 'DONE' ? '2026-12-28T02:00:00Z' : null }] : []
}
const receive = (mailMessageId: string, replyType: string | null, receivedAt: string, subject: string, bodyText: string, more = {}) =>
  ({ mailMessageId, rfqVendorId: 'rv-5' as string | null, vendorName: '동서볼트' as string | null, replyType, processStatus: 'LINKED', receivedAt, isLate: false, afterHandoff: false, quoteIds: [] as string[], attachments: [] as object[], sender: 'sales@dongseo.example', subject, bodyText, ...more })
const received = [
  receive('m-1', 'ACK', '2026-12-27T03:10:00Z', 'RE: 견적요청', '견적요청 잘 받았습니다.\n내일까지 회신드리겠습니다.'),
  receive('m-2', 'QUESTION', '2026-12-28T00:20:00Z', 'RE: 견적요청 문의', '도금 두께가 <b>8㎛</b> 이상이면 될까요?\n규격서: https://dongseo.example/spec', { attachments: [{ name: '도금 규격.pdf', scanStatus: 'ALLOWED', allowed: true, blockedReason: null }] }),
  receive('m-3', 'QUOTE', '2026-12-28T06:40:00Z', '견적서 송부', '견적서를 첨부합니다.', { isLate: true, quoteIds: ['q-1'], attachments: [{ name: '견적서_육각볼트.pdf', scanStatus: 'ALLOWED', allowed: true, blockedReason: null }, { name: '단가표.xlsx', scanStatus: 'BLOCKED', allowed: false, blockedReason: 'PDF 파일만 사용할 수 있습니다.' }] }),
  receive('m-6', 'REVISED_QUOTE', '2026-12-28T08:20:00Z', '수정 견적 송부', '수정한 견적서를 첨부합니다.', { quoteIds: ['q-2', 'q-3'], attachments: [{ name: '수정 견적서.pdf', scanStatus: 'ALLOWED', allowed: true, blockedReason: null }, { name: '재질 성적서.pdf', scanStatus: 'ALLOWED', allowed: true, blockedReason: null }] }),
  receive('m-8', 'REVISED_QUOTE', '2026-12-28T08:20:00Z', '수정 견적 재송부', '금액을 조정한 견적서를 다시 첨부합니다.', { quoteIds: ['q-5'], attachments: [{ name: '재수정 견적서.pdf', scanStatus: 'ALLOWED', allowed: true, blockedReason: null }] }), // 받은 시각이 같아 순서를 모름
  receive('m-7', 'SUPPLEMENT', '2026-12-28T07:40:00Z', '보완 견적', '보완한 견적서와 카탈로그를 첨부합니다.', { quoteIds: ['q-4'], attachments: [{ name: '보완 견적서.pdf', scanStatus: 'ALLOWED', allowed: true, blockedReason: null }, { name: '카탈로그.pdf', scanStatus: 'ALLOWED', allowed: true, blockedReason: null }] }),
  receive('m-9', 'QUOTE', '2026-12-28T05:10:00Z', '견적 드립니다', '납기는 1월 8일입니다.', { rfqVendorId: 'rv-3', vendorName: '새론테크', quoteIds: ['q-6'] }), // PR-2026-1025. 금액이 빠져 다시 물을 수 있음
  receive('m-4', null, '2026-12-28T07:05:00Z', '', '', { rfqVendorId: null, vendorName: null, processStatus: 'LINK_WAIT', sender: 'kim@mail.example' }),
  receive('m-5', null, '2026-12-28T02:30:00Z', '견적 드립니다', '요청하신 품목 견적을 보내드립니다.\n확인 부탁드립니다.', { rfqVendorId: null, vendorName: null, processStatus: 'LINK_WAIT', sender: 'sales@vendor.example', attachments: [{ name: '견적서.pdf', scanStatus: 'ALLOWED', allowed: true, blockedReason: null }] }), // 후보를 찾지 못한 회신
]
const quote = (quoteId: string, versionNo: number, more: object): [string, Record<string, unknown>] => [quoteId, { quoteId, mailMessageId: 'm-6', sourceDocId: 'doc-1', sourceSelectionRequired: false, sourceCandidates: [{ rawDocId: 'doc-1', name: '수정 견적서.pdf', attachmentIndex: 0 }, { rawDocId: 'doc-2', name: '재질 성적서.pdf', attachmentIndex: 1 }], blockedAttachments: [], rfqVendorId: 'rv-5', versionNo, prevQuoteId: null, relation: 'REVISED', convertStatus: 'CONVERTED', status: 'VALID', isLatest: false, isFirstValid: false, vendorQuoteNo: 'DS-2612-07', rawItemText: '육각볼트 M8 × 30 SUS304', itemMatch: { matched: true, status: 'MATCHED', requestedItem: '육각볼트 M8', rawItemText: '육각볼트 M8 × 30 SUS304', reason: '품목명과 규격이 요청과 같음' }, quotedQty: '100.000', uom: 'EA', finalAmount: '182000.00', unitPrice: '1820.00', deliveryDate: null, leadTimeDays: 10, leadTimeBasis: 'BUSINESS_DAYS', deliveryRaw: '발주 후 영업일 10일', moq: '100.000', priceTerms: '부가세 별도', paymentTerms: '월말 마감 익월 말 현금', validUntil: '2027-01-31', fieldStatus: { finalAmount: { status: 'VERIFIED' }, leadTimeDays: { status: 'VERIFIED' } }, sourceLocations: { finalAmount: { mail: '3번째 줄', pdf: '1쪽 합계' }, leadTimeDays: '1쪽 납기', deliveryRaw: '1쪽 납기' }, missingFields: [], mismatches: [], ...more }]
const amounts = { name: 'finalAmount', mailValue: '205000.00', mailLocation: '4번째 줄', pdfValue: '208000.00', pdfLocation: '1쪽 합계' }
const unread = { status: 'REVIEWING', convertStatus: 'PENDING', conversionFailure: undefined, isLatest: false, isFirstValid: false, vendorQuoteNo: null, rawItemText: null, quotedQty: null, uom: null, finalAmount: null, unitPrice: null, leadTimeDays: null, leadTimeBasis: null, deliveryRaw: null, moq: null, priceTerms: null, paymentTerms: null, validUntil: null, fieldStatus: {}, sourceLocations: {}, missingFields: [], mismatches: [] }
const quotes = new Map([
  quote('q-4', 4, { ...unread, mailMessageId: 'm-7', relation: 'SUPPLEMENT', sourceDocId: null, sourceSelectionRequired: true, sourceCandidates: [{ rawDocId: 'doc-3', name: '보완 견적서.pdf', attachmentIndex: 0 }, { rawDocId: 'doc-4', name: '카탈로그.pdf', attachmentIndex: 1 }] }),
  quote('q-1', 1, { mailMessageId: 'm-3', sourceCandidates: [{ rawDocId: 'doc-1', name: '견적서_육각볼트.pdf', attachmentIndex: 0 }], blockedAttachments: [{ name: '단가표.xlsx', reason: 'PDF 파일만 사용할 수 있습니다.' }], relation: 'ORIGINAL', status: 'INCOMPLETE', finalAmount: null, unitPrice: null, leadTimeDays: null, leadTimeBasis: null, deliveryRaw: null, moq: null, paymentTerms: null, validUntil: '2026-12-20', fieldStatus: { finalAmount: { status: 'MISMATCH' }, deliveryRaw: { status: 'MISMATCH' }, unitPrice: { status: 'UNVERIFIED' } }, missingFields: ['finalAmount', 'delivery'], mismatches: [amounts, { name: 'deliveryRaw', mailValue: '협의', mailLocation: '5번째 줄', pdfValue: '추후 안내', pdfLocation: '1쪽 납기' }] }),
  quote('q-2', 2, { status: 'SUPERSEDED', sourceDocId: 'doc-2', finalAmount: null, fieldStatus: {}, sourceLocations: {}, missingFields: ['finalAmount'] }),
  quote('q-3', 3, { isLatest: true, isFirstValid: true }),
  quote('q-5', 5, { mailMessageId: 'm-8', status: 'VERSION_CONFIRM_WAIT', sourceDocId: 'doc-5', sourceCandidates: [{ rawDocId: 'doc-5', name: '재수정 견적서.pdf', attachmentIndex: 0 }], finalAmount: '176000.00', unitPrice: '1760.00' }),
  quote('q-6', 1, { mailMessageId: 'm-9', rfqVendorId: 'rv-3', relation: 'ORIGINAL', status: 'INCOMPLETE', sourceDocId: null, sourceCandidates: [], finalAmount: null, unitPrice: '1500.00', leadTimeDays: null, leadTimeBasis: null, deliveryDate: '2027-01-08', moq: null, paymentTerms: null, missingFields: ['finalAmount'] }),
])
// U-072. 입고일은 주말만 빼고 셈. 비교표는 품목마다 만든 순서대로 쌓임
const comparisons = new Map<number, Record<string, any>[]>([[1013, []]])
const compare = (n: number, assumedOrderDate: string) => {
  const latest = [...quotes.values()].filter((q) => q.status !== 'SUPERSEDED' && q.status !== 'REVIEWING').sort((a, b) => Number(b.versionNo) - Number(a.versionNo))[0] as Record<string, any>
  const base = quotes.get('q-3') as Record<string, any>
  const given: Record<number, Record<string, any> | null> = n === 1002 ? { 5: latest } : {
    1: { ...base, finalAmount: '182000.00' }, 2: { ...base, quoteId: 'q-5', rawItemText: 'HEX BOLT M8X30 STS304', itemMatch: { matched: true, status: 'BUYER_CONFIRMED', requestedItem: '육각볼트 M8', rawItemText: 'HEX BOLT M8X30 STS304', extractorMatched: false }, finalAmount: '176000.00', unitPrice: '1760.00', leadTimeDays: 20, leadTimeBasis: 'CALENDAR_DAYS', validUntil: '2026-12-20' },
    3: { ...base, quoteId: 'q-6', status: 'INCOMPLETE', finalAmount: null, unitPrice: '1500.00', leadTimeDays: null, deliveryDate: '2027-01-08', moq: '1000.000' },
  }
  const requestedDeliveryDate = '2027-01-15'
  const rows = [...rfqOf(n).made].map(([vendorId, state]) => {
    const q = given[vendorId]
    const row = { quoteComparisonRowId: randomUUID(), rfqVendorId: `rv-${vendorId}`, vendorName: vendorNames[vendorId] }
    if (!q) return { ...row, inclusion: state === 'REPLIED_NO_QUOTE' ? 'HOLD' : 'NO_REPLY', inclusionReason: state === 'REPLIED_NO_QUOTE' ? '견적 없는 회신' : null, leadTimeKind: 'UNKNOWN' }
    const kind = q.deliveryDate ? 'FIXED_DATE' : q.leadTimeDays != null ? q.leadTimeBasis : 'UNKNOWN'
    const at = new Date(`${assumedOrderDate}T00:00:00Z`)
    for (let left = q.leadTimeDays ?? 0; left > 0;) {
      at.setUTCDate(at.getUTCDate() + 1)
      if (kind !== 'BUSINESS_DAYS' || at.getUTCDay() % 6) left--
    }
    const expectedArrivalDate: string | null = q.deliveryDate ?? (kind === 'UNKNOWN' ? null : at.toISOString().slice(0, 10))
    const [inclusion, inclusionReason] = q.status === 'VERSION_CONFIRM_WAIT' ? ['HOLD', '최신 견적판 확인 대기'] : kind === 'UNKNOWN' && q.deliveryRaw ? ['HOLD', '납기 기준(달력일·영업일) 불명'] : q.status === 'VALID' ? ['INCLUDED', null] : ['REFERENCE_ONLY', q.finalAmount ? '납기 미확인' : '최종 금액 미확인']
    const { quoteId, rawItemText, itemMatch, finalAmount, unitPrice, moq, priceTerms, paymentTerms, validUntil } = q
    return { ...row, quoteId, rawItemText, itemMatch, finalAmount, unitPrice, moq, priceTerms, paymentTerms, validUntil, inclusion, inclusionReason, leadTimeKind: q.deliveryDate ? 'FIXED_DATE' : q.leadTimeDays != null ? 'LEAD_DAYS' : 'UNKNOWN', expectedArrivalDate, arrivalBasis: { kind, assumedOrderDate, leadTimeDays: q.leadTimeDays ?? undefined, deliveryRaw: kind === 'UNKNOWN' ? q.deliveryRaw : undefined }, meetsRequestedDate: expectedArrivalDate && expectedArrivalDate <= requestedDeliveryDate }
  })
  const made = comparisons.get(n) ?? []
  comparisons.set(n, made)
  const same = made.at(-1)
  const plain = (r: object[]) => JSON.stringify(r.map((x) => ({ ...x, quoteComparisonRowId: '' })))
  if (same?.assumedOrderDate === assumedOrderDate && plain(same.rows) === plain(rows)) return same
  made.push({ quoteComparisonId: `cmp-${n}-${made.length + 1}`, versionNo: made.length + 1, item: { erpItemCode: 'VDF-801', itemName: '육각볼트 M8', specs: { category: ['체결 부품'], specList: [{ specName: '길이', unit: 'mm', value: 30 }] } }, basisQty: '100.000', basisUom: 'EA', requestedDeliveryDate, assumedOrderDate, calendarKey: 'KR_DEFAULT:v1', status: 'READY', rows, createdAt: new Date().toISOString() })
  return made.at(-1)!
}
const reviews = new Map<number, Record<string, any>[]>()
const rankOf = (n: number, basis: Record<string, any>, why: string) => {
  const able = basis.rows.filter((r: any) => r.inclusion === 'INCLUDED').sort((a: any, b: any) => Number(b.meetsRequestedDate) - Number(a.meetsRequestedDate) || a.finalAmount - b.finalAmount || a.expectedArrivalDate.localeCompare(b.expectedArrivalDate))
  const rows = [...able, ...basis.rows.filter((r: any) => r.inclusion !== 'INCLUDED')].map((r: any, i) => ({ ...r, quoteComparisonRowId: randomUUID(), meetsRequired: i < able.length, rank: i < able.length ? i + 1 : null, reason: i ? null : '희망 입고일 안에 받을 수 있고 요청한 규격과 수량이 모두 맞음', reasonEvidenceIds: [] }))
  const made = reviews.get(n) ?? []
  reviews.set(n, made)
  made.push({ basis: basis.quoteComparisonId, quoteComparisonId: `rev-${n}-${made.length + 1}`, versionNo: made.length + 1, status: 'READY', rankingBasis: 'BASE', rankingBasisReason: '최근 유효 선정 이력이 3건(10건 미만)으로 기본 순위를 적용했습니다.', isFallbackModel: false, fallbackAckAt: null, earlyDecision: why ? { reason: why } : null, basisQty: basis.basisQty, basisUom: basis.basisUom, selection: null, rows, createdAt: new Date().toISOString() })
  return made.at(-1)!
}
const sentToErp = new Map<string, any>() // ERP 전송 결과
// 품목의 끝난 단계. 그 품목에서 한 일로 정함
const lineStage = (n: number) => {
  const states = [...rfqOf(n).made.values()].filter((s) => s !== 'DRAFT_APPROVAL_WAIT' && s !== 'ENDED')
  return [...sentToErp.values()].some((t) => t.draftId === `erp-${n}` && t.status === 'DONE') ? 'ERP_TRANSFER' : comparisons.get(n)?.length ? 'COMPARE' : states.some((s) => s !== 'REPLY_WAIT' && s !== 'SEND_RESULT_WAIT' && s !== 'NO_REPLY') ? 'REPLY' : states.length ? 'RFQ' : 'RECOMMEND'
}
const afterQuotes = new Map<number, any>() // ERP 전송이 끝난 뒤에 온 견적
const transfers = new Map<string, any>() // 요청 키별로 받은 선정
// 협상 목표(U-136). PR-2026-1025의 업체만 씀. 제안은 4초 뒤에 나오고, 1번 업체는 납기를 제안하지 못하며 2번 업체는 대체 모델이 제안함
type Goal = Record<string, any>
const goals = new Map<string, Goal[]>()
const proposing = { taskRunId: '', readyAt: 0, ids: [] as string[], key: '' }
const addGoal = (rv: string, more: Goal) => {
  const made = goals.get(rv) ?? []
  for (const g of made) g.status = 'SUPERSEDED'
  if (negoMails.get(rv)?.status !== 'DONE') negoMails.delete(rv)
  const last = { proposed: {}, edited: null, basis: [], isFallbackModel: false, ...made[0], fallbackAckAt: null, approvedBy: null, approvedAt: null, ...more } as Goal
  const missingInputs = [!last.targetAmount && 'targetAmount', ...(!last.targetDeliveryDate && !last.targetLeadDays ? ['targetDeliveryDate', 'targetLeadDays'] : [])].filter(Boolean)
  const versionNo = made.length + 1
  goals.set(rv, [{ ...last, draftId: `nd-${rv}`, draftVersionId: `nt-${rv}-${versionNo}`, versionNo, payloadHash: `hash-${rv}-${versionNo}`, missingInputs, status: missingInputs.length ? 'CONDITION_WAIT' : 'APPROVAL_WAIT' }, ...made])
  return { draftVersionId: `nt-${rv}-${versionNo}`, versionNo }
}
const propose = () => {
  if (!proposing.ids.length || Date.now() < proposing.readyAt) return
  for (const rv of proposing.ids) {
    const proposed = { targetAmount: '171000.00', targetDeliveryDate: rv === 'rv-2' ? '2027-01-08' : null, targetLeadDays: null }
    if (!goals.get(rv)?.[0]?.edited) addGoal(rv, { ...proposed, proposed, isFallbackModel: rv === 'rv-2', basis: [{ type: 'MIN_QUOTE', value: '176000.00', source: 'QUOTE_COMPARISON/cmp' }, { type: 'AVG_QUOTE', value: '179000.00', source: 'QUOTE_COMPARISON/cmp' }, { type: 'PAST_PRICE', value: '1750.00', source: 'ERP_TRANSACTION' }, { type: 'LEAD_TIME', value: '2027-01-12', source: 'QUOTE_COMPARISON/cmp' }] })
  }
  proposing.ids = []
}
// 협상 메일 초안(U-078). 3초 뒤에 써짐. 1번 업체의 첫 초안은 끝까지 쓰지 못함
type NegoMail = { draftId: string; taskRunId: string; key: string; readyAt: number; versionNo: number; status: string; tried: number; rejected?: string; text?: { to?: string[]; subject?: string; body?: string } }
const negoMails = new Map<string, NegoMail>()
const negoWritten = (rv: string) => {
  const m = negoMails.get(rv)
  if (m?.status === 'WRITING' && !m.versionNo && Date.now() >= m.readyAt && !(rv === 'rv-1' && m.tried === 1)) Object.assign(m, { status: 'APPROVAL_WAIT', versionNo: 1 })
  return m
}
const negoDrafts = (rv: string) => {
  const m = negoWritten(rv)
  return m ? [{ draftId: m.draftId, kind: 'NEGOTIATION_MAIL', status: m.status, sentAt: null }] : []
}
const excluded = new Set<string>() // 회신 후보에서 뺀 업체
const candidatesOf = (mail: { mailMessageId: string; processStatus: string }) => mail.mailMessageId !== 'm-4' || mail.processStatus !== 'LINK_WAIT' ? [] : [{ rfqId: rfqOf(1002).rfqId, rfqVendorId: 'rv-5', vendorName: '동서볼트', purchaseRequestLineId: 'line-1002', clue: '보낸 메일의 회신', conflict: '발신자가 다른 업체' }, { rfqId: 'rfq-other', rfqVendorId: 'rv-other', vendorName: '동서볼트', purchaseRequestLineId: 'line-991', clue: '보낸 사람 주소가 같음' }].filter((c) => !excluded.has(c.rfqVendorId))
const vendorNames = ['', '한빛정밀', '대성기공', '새론테크', '미래하이텍', '동서볼트', '', '', '', '누리볼트', '', '가온정공', '다온테크']
const acked = new Map<number, string>() // 대체 모델 결과를 재확인한 시각
type Alert = { notificationId: string; kind: string; message: string; targetRef: { purchaseRequestLineIds: string[]; quoteId?: string; draftId?: string } | null; purchaseRequestId?: string; createdAt: string; readAt: string | null }
const kinds: [string, string, number?][] = [['REPLY_STATUS', '글라스 리프트 핀 견적이 2곳 중 1곳에서 왔습니다.', 0], ['BUYER_REPLY_NEEDED', '대성기공이 납품 장소를 물었습니다.', 1], ['RECOMMEND_DONE', '육각볼트 M8 추천이 끝났습니다. 3곳을 찾았습니다.', 2], ['UNROUTED_EVENT', '어느 견적요청의 회신인지 알 수 없는 메일이 왔습니다.']]
const alerts: Alert[] = []
const streams = new Set<ServerResponse>()
const alertMode = process.env.MOCK_ALERTS
const push = (alert: Omit<Alert, 'notificationId' | 'readAt'>) => {
  alerts.unshift({ notificationId: randomUUID(), readAt: null, ...alert })
  for (const s of streams) s.write(`event: ${alert.kind}\ndata: {}\n\n`)
}
// E-07, E-10. n은 PR 번호 끝자리
const notifyResult = (n: number, kind: string, message: string, target: { quoteId: string } | { draftId: string }) =>
  push({ kind, message, targetRef: { purchaseRequestLineIds: [`line-${n}`], ...target }, purchaseRequestId: `pr-${n}`, createdAt: new Date().toISOString() })
const notify = (at: number) => {
  const [kind, message, i] = kinds[alerts.length % kinds.length]
  push({ kind, message, targetRef: i === undefined ? null : { purchaseRequestLineIds: [registered[i].lines[0].purchaseRequestLineId] }, ...(i !== undefined && { purchaseRequestId: registered[i].purchaseRequestId }), createdAt: new Date(at).toISOString() })
}
if (!alertMode) for (let i = 24; i > 0; i--) { notify(Date.now() - i * 5 * 3600_000); if (i > 3) alerts[0].readAt = alerts[0].createdAt }

// 화면을 새로 고치거나 닫아 끊긴 요청만 넘김. 다른 오류는 그대로 서버를 멈춤
process.on('unhandledRejection', (e) => { if ((e as { code?: string }).code !== 'ECONNRESET') throw e })

createServer(async (req, res) => {
  const url = new URL(req.url!, 'http://localhost')
  const cookies = req.headers.cookie ?? ''
  const loggedIn = cookies.includes('VENFIT_SESSION=mock')
  const json = (code: number, body: unknown) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }
  const fail = (code: string, message: string, details: unknown[] = []) => json(status[code], { error: { code, message, details, traceId: 'mock' } })

  if (handedOver.has(url.pathname.match(/\/(?:line|d)-(\d+)/)?.[1] ?? '')) return fail('NOT_FOUND', '대상을 찾을 수 없습니다.')

  const chat = url.pathname.match(/^\/api\/v1\/chat\/sessions(?:\/([^/]+)(\/messages|\/resume)?)?$/)
  if (chat) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    const [, id, sub] = chat
    const messages = sub === '/messages'
    if (req.method === 'POST' && req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    if (req.method === 'POST' && !id) {
      const conversationId = randomUUID()
      chats.set(conversationId, [])
      summaries.set(conversationId, { conversationId, lastActiveAt: new Date().toISOString(), isReadOnly: false, linkStatus: 'BEFORE_REGISTRATION', prNos: [], items: [], hasActiveWork: false })
      const { channel } = await readJson(req) as { channel: string }
      return json(200, { data: { conversationId, channel, expiresAt: new Date(Date.now() + 90 * 86400_000).toISOString() } })
    }
    if (!id) {
      const q = url.searchParams
      const [name, code, pr] = [q.get('itemName'), q.get('itemCode'), q.get('prNo')]
      await wait(200)
      if (name === '장애') return fail('ERP_UNAVAILABLE', '대화 목록을 불러오지 못했습니다.')
      if (name === '일부') return json(200, { data: [], meta: { partial: true, failedSources: ['purchase_request'] } })
      const found = [...summaries.values()].filter((s) => (!name || s.items.some((i) => i.itemName.includes(name))) && (!code || s.items.some((i) => i.itemCode === code)) && (!pr || s.prNos.includes(pr))).sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt))
      const from = Number(q.get('cursor') ?? 0), limit = Number(q.get('limit') ?? 20)
      return json(200, { data: found.slice(from, from + limit), meta: { nextCursor: from + limit < found.length ? String(from + limit) : null, partial: false } })
    }
    if (id === 'expired') return fail('RETENTION_EXPIRED', '보존 기간이 끝난 대화입니다.')
    const log = id === 'readonly' ? [{ chatMessageId: 'm1', turnId: 't1', role: 'USER' as const, content: '육각볼트 M8 200개가 필요해요', refs: null, createdAt: '2026-12-01T01:00:00Z' }] : chats.get(id)
    if (!log) return fail('NOT_FOUND', '대화를 찾을 수 없습니다.')
    if (req.method === 'POST' && sub === '/resume') {
      const s = summaries.get(id)
      if (!s || !paused.delete(id) || s.items[0].itemName.startsWith('삭제')) return fail('NOT_RESUMABLE', '이어 쓸 수 없는 업무입니다.')
      s.isReadOnly = false
      return json(200, { data: { conversationId: id, taskRunId: randomUUID(), stage: 'RECOMMEND' } })
    }
    if (req.method === 'GET' && !sub) {
      const isReadOnly = id === 'readonly' || !!summaries.get(id)?.isReadOnly
      return json(200, { data: { conversationId: id, isReadOnly, readOnlyReason: id === 'readonly' ? '끝난 업무의 대화라 읽기만 할 수 있습니다.' : null, linkStatus: 'BEFORE_REGISTRATION', messages: log, currentStatus: lineIdsOf(id).map((purchaseRequestLineId) => ({ purchaseRequestLineId, status: 'RECOMMEND', asOf: new Date().toISOString() })), resumable: paused.has(id) } })
    }
    if (req.method === 'POST' && messages) {
      const { clientMessageId, text } = await readJson(req) as { clientMessageId: string; text: string }
      if (!clientMessageId || req.headers['idempotency-key'] !== clientMessageId) return fail('VALIDATION_FAILED', 'Idempotency-Key가 clientMessageId와 다릅니다.')
      if (text.includes('만료')) return fail('RETENTION_EXPIRED', '보존 기간이 지난 대화입니다.')
      if (text.includes('한도')) return fail('USAGE_LIMIT_REACHED', '이 구매요청에서 쓸 수 있는 사용량을 모두 썼습니다.')
      if (text.includes('장애') && (failedOnce = !failedOnce)) { res.writeHead(502); return res.end('<html>') }
      const turnId = answered.get(clientMessageId) ?? randomUUID()
      const say = (role: Message['role'], content: string) => log.push({ chatMessageId: randomUUID(), turnId, role, content, refs: null, createdAt: new Date().toISOString() })
      if (!answered.has(clientMessageId)) say('USER', text)
      answered.set(clientMessageId, turnId)
      if (summaries.has(id)) summaries.get(id)!.lastActiveAt = new Date().toISOString()
      const answer = `"${text}"라고 하셨네요. 지금은 가짜 응답이라 실제로 조회하거나 등록하지 않아요.` + (text.includes('긴 답') ? '\n\n화면이 따라 내려가는지 보는 줄이에요.'.repeat(30) : '')
      const event = (type: string, data: unknown) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`)
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
      event('turn.started', { turnId })
      event('intent', { intentKind: 'GENERAL_QUESTION', toolInvocationAllowed: false })
      await wait(700)
      const result = text.includes('후보 하나') ? 'SINGLE' : text.includes('후보') ? 'MULTIPLE' : text.includes('미등록') ? 'NONE' : text.includes('조회 실패') ? 'LOOKUP_FAILED' : text.includes('권한') ? 'FORBIDDEN' : null
      if (result || /빠진|초안/.test(text)) {
        if (drafts.get(id)?.status === 'CANCELLED') drafts.delete(id)
        const draft: Draft = drafts.get(id) ?? { purchaseRequestId: randomUUID(), versionNo: 0, status: 'ANSWER_WAIT', lines: ['육각볼트 M8', '볼베어링 6204'].map((itemName, i) => ({ purchaseRequestLineId: randomUUID(), lineNo: i + 1, rawText: `${itemName} 200개`, itemName, erpItemCode: null, lineStatus: 'NEEDS_ANSWER', requestedQty: '200.000', requestedUom: 'EA', missingFields: ['requestedDeliveryDate'], needsReconfirm: [], specs: { category: ['볼트'], specList: i ? [{ specName: '내경', unit: 'mm', value: 20 }, { specName: '온도', unit: '℃', minValue: -20, maxValue: 120 }] : [{ specName: '호칭', unit: null, categorical: 'M8' }, { specName: '길이', unit: 'mm', value: 30 }] }, requestedDeliveryDate: null })) }
        drafts.set(id, draft)
        draft.versionNo += 1
        if (text.includes('빠진')) for (const l of draft.lines) l.missingFields = ['requestedQty', 'requestedDeliveryDate']
        if (text.includes('재확인')) { draft.status = 'ANSWER_WAIT'; for (const l of draft.lines) l.needsReconfirm = ['requestedQty', 'requestedUom'].filter((f) => !l.missingFields.includes(f)) }
        if (text.includes('완성')) { draft.status = 'CONFIRM_WAIT'; for (const [i, l] of draft.lines.entries()) Object.assign(l, { erpItemCode: `VDF-80${i + 1}`, lineStatus: 'READY', holdReason: undefined, missingFields: [], needsReconfirm: [], requestedDeliveryDate: '2027-01-15', requestedQty: i ? '10.000' : '200.000', requestedUom: i ? 'BOX' : 'EA', erpQty: '200.000', erpUom: 'EA' }) }
        if (text.includes('환산')) for (const l of draft.lines) Object.assign(l, { requestedQty: '3.000', requestedUom: 'BOX', erpQty: undefined, erpUom: undefined })
        draft.stale = text.includes('늦은') ? 1 : 0
        draft.broken = text.includes('초안 실패')
        draft.submit = ['등록 지연', '등록 거절', '등록 금지', '등록 차단', '등록 누락', '응답 유실'].find((w) => text.includes(w))
        draft.edit = ['저장 오류', '저장 유실', '저장 없음'].find((w) => text.includes(w))
        draft.cancel = ['취소 오류', '이미 등록', '취소 지연', '취소 유실'].find((w) => text.includes(w))
        event('draft.updated', { purchaseRequestId: draft.purchaseRequestId, versionNo: draft.versionNo })
        draft.conflict = text.includes('충돌')
        draft.similar = /후보|비슷한/.test(text)
        for (const { purchaseRequestLineId, itemName } of draft.lines) {
          if (/빠진|재확인/.test(text)) event('clarification', { purchaseRequestLineId, fields: ['requestedQty', 'requestedDeliveryDate'] })
          if (result) event('item.choice', { purchaseRequestLineId, result, items: result === 'SINGLE' || result === 'MULTIPLE' ? ['SUS304', 'SS400', 'SCM435'].slice(0, result === 'SINGLE' ? 1 : 3).map((spec, i) => ({ itemCode: `VDF-${itemName.slice(-1)}0${i + 1}`, standardName: itemName, spec, orderUnit: 'EA' })) : [] })
        }
      }
      if (text.includes('알림')) notify(Date.now())
      if (/보류|재개/.test(text)) for (const target of text.includes('두 품목') ? [id, randomUUID()] : [lineIdsOf(id)[0] ?? id]) event('action.suggested', { type: text.includes('재개') ? 'RESUME' : 'HOLD', target, scope: text.includes('전체') ? 'PR' : 'LINE' })
      const parts = answer.match(/[\s\S]{1,6}/g)!
      for (const [i, part] of parts.entries()) {
        if (text.includes('끊김') && i === 4) { say('ASSISTANT', answer); return res.end() }
        event('message.delta', { text: part })
        await wait(40)
      }
      if (text.includes('되묻기')) event('target.choice', { candidates: registered.slice(0, 3).map((r) => ({ purchaseRequestId: r.purchaseRequestId, erpPrNo: r.erpPrNo, itemNames: r.lines.map((l) => l.itemName) })) })
      if (text.includes('용역')) {
        const unknown = text.includes('모름')
        const includedLines = [{ rawText: 'M8 볼트 100개', itemName: '육각볼트 M8', requestedQty: '100.000', requestedUom: 'EA', ...(text.includes('규격') && { specs: { category: ['볼트'], specList: [{ specName: '호칭', unit: null, categorical: 'M8' }] }, missingFields: ['specs', 'requestedDeliveryDate'] }) }, { rawText: '모터 한 대', itemName: '모터', requestedQty: unknown ? null : '1.000', requestedUom: unknown ? null : 'EA' }]
        consents.set(`${id} ${turnId}`, { includedLines, text })
        event('scope.consent.required', { includedLines, excludedServices: ['모터 설치', '설비 점검'] })
      }
      say('ASSISTANT', answer)
      event('turn.completed', {})
      return res.end()
    }
  }

  // U-015. 같은 답을 다시 받으면 앞서 만든 초안을 돌려줌
  const scope = url.pathname.match(/^\/api\/v1\/chat\/sessions\/([^/]+)\/scope-consent$/)
  if (scope && req.method === 'POST') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const { turnId, consent } = await readJson(req) as { turnId: string; consent: string }
    const asked = consents.get(`${scope[1]} ${turnId}`)
    if (!asked || asked.text.includes('동의 없음')) return fail('NOT_FOUND', '대상을 찾을 수 없습니다.')
    if (asked.text.includes('동의 보존')) return fail('RETENTION_EXPIRED', '보존 기간이 지난 대화입니다.')
    if (consent === 'AGREED' && asked.text.includes('동의 잠김')) return fail('DRAFT_NOT_EDITABLE', '지금은 고칠 수 없는 구매요청입니다.')
    await wait(300)
    const first = !asked.consent
    asked.consent ??= consent
    if (first && consent === 'AGREED') drafts.set(scope[1]!, { purchaseRequestId: randomUUID(), versionNo: 1, status: 'ANSWER_WAIT', lines: asked.includedLines.map((l, i) => ({ ...l, purchaseRequestLineId: randomUUID(), lineNo: i + 1, erpItemCode: null, lineStatus: 'NEEDS_ANSWER', missingFields: ['requestedDeliveryDate', ...(l.requestedQty ? [] : ['requestedQty', 'requestedUom']), ...(l.missingFields?.includes('specs') ? ['specs'] : [])], needsReconfirm: [], specs: l.specs ?? null, requestedDeliveryDate: null })) as Draft['lines'] })
    if (first && asked.text.includes('동의 유실')) return res.destroy()
    const { purchaseRequestId, versionNo, lines, status: now } = asked.consent === 'AGREED' ? drafts.get(scope[1]!)! : { lines: [] } as Partial<Draft>
    return json(200, { data: { consent: asked.consent, purchaseRequestId, versionNo, lines, status: now } })
  }

  // U-021, U-022. 보류하다 삭제된 것으로 나온 대상의 이유만 돌려줌
  const deleted = url.pathname.match(/^\/api\/v1\/(purchase-requests|purchase-request-lines)\/([^/]+)$/)
  if (deleted && req.method === 'GET' && deletedTargets.has(deleted[2]!)) {
    const line = deleted[1] === 'purchase-request-lines'
    const closed = { closedReason: line ? 'LINE_DELETED' : 'PR_DELETED', closedAt: new Date().toISOString() }
    return json(200, { data: line ? closed : { lines: [closed] } })
  }

  const hold = url.pathname.match(/^\/api\/v1\/(purchase-requests|purchase-request-lines)\/([^/]+)\/(hold|resume)$/)
  if (hold && req.method === 'POST') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 할 수 있습니다.')
    const { reason } = await readJson(req) as { reason?: string }
    const key = req.headers['idempotency-key'] as string | undefined
    if (!key) return fail('VALIDATION_FAILED', 'Idempotency-Key가 없습니다.')
    if (!reason?.trim()) return fail('REASON_REQUIRED', '사유가 필요합니다.')
    await wait(300)
    const body = url.pathname + reason
    const before = holds.get(key)
    if (before) return before.body === body ? json(200, { data: before.data }) : fail('IDEMPOTENCY_CONFLICT', '같은 키로 다른 요청을 보냈습니다.')
    if (hold[3] === 'resume' && reason.includes('삭제')) return fail('NOT_RESUMABLE', '끝났거나 삭제된 업무라 재개할 수 없습니다.')
    if (hold[3] === 'resume' && reason.includes('이미')) return fail('NOT_RESUMABLE', '보류 중인 업무가 아닙니다.')
    if (hold[3] === 'hold' && reason.includes('삭제')) {
      deletedTargets.add(hold[2]!)
      return fail('LINE_CLOSED', '끝났거나 삭제된 업무라 보류할 수 없습니다.')
    }
    const line = hold[1] === 'purchase-request-lines'
    const lineId = line ? hold[2] : undefined
    const requestId = line ? requestOf(hold[2]) : hold[2]
    const targets = requestId ? linesOf(requestId).filter((l) => !line || l.purchaseRequestLineId === lineId) : []
    if (requestId && targets.length) {
      if (targets.every((l) => closed.has(Number(l.purchaseRequestLineId.slice(5))) || deletedTargets.has(l.purchaseRequestLineId))) {
        return hold[3] === 'resume' ? fail('NOT_RESUMABLE', '끝났거나 삭제된 업무라 재개할 수 없습니다.') : fail('LINE_CLOSED', '끝났거나 삭제된 업무라 보류할 수 없습니다.')
      }
      if (hold[3] === 'resume' && !held(requestId, lineId)) return fail('NOT_RESUMABLE', '보류 중인 업무가 아닙니다.')
    }
    const data = { purchaseRequestId: requestId ?? randomUUID(), ...(line && { purchaseRequestLineId: hold[2] }), kind: hold[3].toUpperCase(), scope: line ? 'LINE' : 'PR', createdAt: new Date().toISOString(), ...(hold[3] === 'resume' && { reapprovalDraftIds: [randomUUID()] }) }
    holds.set(key, { body, data })
    if (requestId) recordHold(requestId, lineId, data.kind, reason, data.createdAt)
    for (const target of targets.length ? targets.map((l) => l.purchaseRequestLineId) : [hold[2]]) {
      const n = Number(target.match(/^line-(\d+)$/)?.[1])
      if (n && hold[3] === 'resume' && !(requestId && heldLine(requestId, target))) resumeWork(n)
      else if (n && !heldAt.has(n)) heldAt.set(n, Date.now())
    }
    return json(200, { data })
  }

  // 등록된 품목은 UUID를 그대로 돌려주고 모의 추천·견적 처리에서만 품목별 순번을 사용함.
  const registeredLineId = url.pathname.match(/^\/api\/v1\/purchase-request-lines\/([^/]+)/)?.[1]
  if (registeredLineId) {
    const index = registered.flatMap((r) => r.lines).findIndex((l) => l.purchaseRequestLineId === registeredLineId)
    if (index >= 0) url.pathname = url.pathname.replace(registeredLineId, `line-${2001 + index}`)
  }
  const recommendation = url.pathname.match(/^\/api\/v1\/purchase-request-lines\/line-(\d+)\/recommendation$/)
  if (recommendation && req.method === 'GET') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    await wait(300)
    const n = Number(recommendation[1])
    if (n === 1004) return fail('ERP_UNAVAILABLE', '추천 결과를 불러오지 못했습니다.')
    const last = digs.get(n)?.at(-1)
    const digging = last && (last.stopped || clock(n) < last.readyAt)
    const run = digging ? { ...runOf(n), evalRunId: last.taskRunId, trigger: last.conditions ? 'ADDED_CONDITION' : 'EVIDENCE_REQUEST', status: clock(n) < last.readyAt ? 'COLLECTING' : 'FAILED', criteria: [...runOf(n)!.criteria, ...(last.conditions ?? []).map((c, i) => ({ criterionKey: `B-${i}`, criterionSource: 'BUYER_ADDED', ...c, value: null, isAmbiguous: false }))], result: null, noneReason: null, exclusions: [], hasMore: false, vendors: [] } : dugOf(n)
    const past = last && dugOf(n, !digging) // 앞선 실행 가운데 끝난 것 하나
    rfqOf(n)
    return json(200, { data: { runs: [run, past?.status === 'DONE' && past.result !== 'LOOKUP_FAILED' && past].filter(Boolean), selectedVendorIds: [...targets.get(n) ?? []], mirrorVersion: 1 } })
  }

  // 셋째는 근거를 모으는 중(두 번째 조회부터 끝남), 넷째는 첫 조회가 실패, 스펙 대조도 마치지 못함. 다섯째는 표와 달리 근거가 비어 있음. 둘째는 평가한 뒤 업체명이 바뀌었고, 업체 표기와 호칭의 업체 값이 남아 있지 않음
  const evidence = url.pathname.match(/^\/api\/v1\/purchase-request-lines\/line-(\d+)\/recommendation\/vendors\/(\d+)$/)
  if (evidence && req.method === 'GET') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    await wait(300)
    const v = dugOf(Number(evidence[1]))?.vendors.find((x) => x.vendorId === Number(evidence[2]))
    if (!v || !url.searchParams.get('evalRunId')?.startsWith(`run-${evidence[1]}`)) return fail('NOT_FOUND', '추천 업체를 찾을 수 없습니다.')
    const first = !viewed.has(evidence[0])
    viewed.add(evidence[0])
    if (v.vendorId === 4 && first) return fail('ERP_UNAVAILABLE', '근거를 불러오지 못했습니다.')
    const judged = v.judgments as ReturnType<typeof judge>
    const base = { evalCandidateId: v.evalCandidateId, vendorNameAtEvaluation: v.vendorId === 2 ? '한빛볼트' : v.vendorName, bizStatus: '계속사업자', bizStatusAsOf: '2026-12-27T18:00:00Z', erpTradingStatus: v.erpTradingStatus, isRefreshing: v.vendorId === 3 && first, itemMatch: { internalName: '육각볼트 M8', ...(v.vendorId !== 2 && { vendorRaw: 'HEX BOLT M8X30 STS304' }) }, pastVsRfq: { past: [], toConfirmByRfq: ['UNIT_PRICE', 'DELIVERY_DATE', 'AVAILABLE_QTY'] } }
    if (v.vendorId === 5) return json(200, { data: { ...base, vendorNameAtEvaluation: undefined, bizStatus: null, bizStatusAsOf: null, itemMatch: null, specMatches: [], judgments: [], unknownItems: [] } })
    const specs = [[{ specName: '호칭', categorical: 'M8' }, 'M8'], [{ specName: '길이', value: 30, unit: 'mm' }, '30mm'], [{ specName: '소재', categorical: 'STS304' }, 'SUS304'], [{ specName: '표면 처리', categorical: '무전해 니켈' }, null]] as const
    return json(200, { data: {
      ...base,
      specMatches: specs.map(([requested, value], i) => {
        const rawValue = v.specMatch === 'PENDING' ? null : value
        return { specName: requested.specName, requested, vendorValue: rawValue && (v.vendorId !== 2 || i) ? { rawValue } : null, result: rawValue ? 'MATCH' : 'UNKNOWN', reviewRequired: !rawValue }
      }),
      judgments: judged.map(({ isRequired: _, ...j }, i) => ({ ...j, reason: j.verdict === 'UNKNOWN' ? '인증서를 찾지 못해 판단하지 않음' : j.verdict === 'UNMET' ? '같은 품목을 납품한 실적이 없음' : '카탈로그의 규격이 요청과 같음', ...(i === 1 && { validUntil: '2027-06-30', appliesTo: { siteRef: '1' } }), evidences: j.verdict === 'UNKNOWN' ? [] : [
        { evidenceId: `e${i}`, sourceUrl: 'https://catalog.example.com/hex-bolt?id=8', locator: '카탈로그 3쪽', capturedAt: '2026-12-20T02:00:00Z' },
        ...(i === 0 ? [{ evidenceId: 'own', locator: '입고 검사 기록', snippet: '육각볼트 M8 200개 합격', referenceDate: '2026-11-03', checkedAt: '2026-12-21T02:00:00Z' }] : []),
      ] })),
      unknownItems: judged.filter((j) => j.verdict === 'UNKNOWN').map((j) => ({ criterionKey: j.criterionKey, reason: 'unknownReason' in j ? j.unknownReason : 'NO_RESULT', needed: 'product_certification' })),
    } })
  }

  // 첫째는 등록번호가 둘이라 하나로 정한 값이 없음. 넷째부터는 확인된 것이 없음
  const vendorId = Number(url.pathname.match(/^\/api\/v1\/vendors\/(\d+)$/)?.[1])
  if (vendorId && req.method === 'GET') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    const vendorName = vendorNames[vendorId]
    if (!vendorName) return fail('NOT_FOUND', '대상을 찾을 수 없습니다.')
    const checkedAt = '2026-12-01T00:00:00.000000Z'
    const item = (n: number, supplyKind: string) => ({ listingItemId: n, rawName: `HEX BOLT M8X${n * 10}`, supplyKind, collectionOrigin: 'BASE', checkedAt, specs: [{ name: '재질', value: 'SUS304' }, { name: '길이', value: `${n * 10}mm` }] })
    const received = { rawName: '육각볼트 M8X30', collectionOrigin: 'TRANSACTION', referenceDate: '2026-11-12', checkedAt, specs: [{ name: '길이', value: 30, unit: 'mm' }] }
    const one = { businessRegNo: `00000010${String(vendorId).padStart(2, '0')}`, bizStatus: vendorId < 4 ? '계속사업자' : null, bizStatusAsOf: vendorId < 4 ? checkedAt : null }
    return json(200, { data: {
      vendorId, vendorName, ...(vendorId !== 1 && { businessRegNo: one.businessRegNo, ...(one.bizStatus && { bizStatus: one.bizStatus, bizStatusAsOf: checkedAt }) }), ...(vendorId < 3 && { erpVendorCode: `V0${vendorId}` }),
      registrations: vendorId === 1 ? [one, { businessRegNo: '0000009001', bizStatus: null, bizStatusAsOf: null }] : [one],
      items: vendorId === 1 ? [...Array.from({ length: 6 }, (_, i) => item(i + 1, 'manufacturer')), received] : vendorId < 4 ? [item(3, 'seller')] : [],
      supplySummaries: vendorId < 3 ? [{ summaryId: `s${vendorId}`, businessNo: one.businessRegNo, itemName: '육각볼트', spec: [{ axis: '호칭', value: 'M8' }], evidence: 'goods_received' }] : [], distributionVersion: 1,
    } })
  }

  // 넷째는 첫 조회가 실패, 다섯째는 사업자등록번호를 정하지 못함. 추가 후보 둘은 권한 없음과 거래 제한
  const trade = url.pathname.match(/^\/api\/v1\/purchase-request-lines\/line-(\d+)\/vendors\/(\d+)\/trade-history$/)
  if (trade && req.method === 'GET') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    await wait(700)
    const id = Number(trade[2])
    if (!dugOf(Number(trade[1]))?.vendors.some((v) => v.vendorId === id)) return fail('NOT_FOUND', '업체를 찾을 수 없습니다.')
    if (id === 11) return fail('ERP_FORBIDDEN', 'ERP 조회 권한이 없습니다.')
    if (id === 4 && !viewed.has(trade[0])) {
      viewed.add(trade[0])
      return fail('ERP_UNAVAILABLE', 'ERP 거래 실적을 확인하지 못했습니다.')
    }
    const records = id > 2 ? [] : Array.from({ length: id === 1 ? 7 : 2 }, (_, i) => {
      const date = `2026-${String(i + 3).padStart(2, '0')}-12`
      return i ? { date, itemCode: 'MAT-100110', itemName: '육각볼트 M8X30', qty: `${i * 600}.000`, unitPrice: '85.50', leadTimeDays: 10 + i, appliedAt: date } : { date, itemCode: null, itemName: '미확인', qty: '40.000', unitPrice: null, leadTimeDays: null, appliedAt: date }
    })
    return json(200, { data: { status: id === 5 ? 'LOOKUP_FAILED' : id === 12 ? 'RESTRICTED' : records.length ? 'FOUND' : 'NONE', records } })
  }

  const digPath = url.pathname.match(/^\/api\/v1\/purchase-request-lines\/line-(\d+)\/(evidence-requests|recommendation\/rerun)$/)
  if (digPath && req.method === 'POST') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 할 수 있습니다.')
    const key = String(req.headers['idempotency-key'] ?? '')
    if (!key) return fail('VALIDATION_FAILED', 'Idempotency-Key가 필요합니다.')
    const { targets = [], conditions, removeCriterionKeys: removes = [] } = await readJson(req) as Partial<Dig> & { removeCriterionKeys?: string[] }
    const again = digPath[2] !== 'evidence-requests'
    if (again && (!conditions || !(conditions.length || removes.length) || conditions.some((c) => !c.text || c.text.length > 200) || removes.some((k) => !/^(C4|B)/.test(k)))) return fail('VALIDATION_FAILED', '조건을 확인해 주세요.')
    if (conditions?.some((c) => c.text.includes('한도'))) return fail('USAGE_LIMIT_REACHED', '이 구매요청에서 쓸 수 있는 사용량을 모두 썼습니다.')
    await wait(300)
    const n = Number(digPath[1])
    const list = digs.get(n) ?? []
    let i = list.findIndex((d) => d.key === key)
    if (i < 0) {
      if (list.some((d) => clock(n) < d.readyAt)) return fail('RECOMMENDATION_IN_PROGRESS', '추천이 진행 중입니다. 끝난 뒤 다시 요청해 주세요.')
      if (!again && list.filter((d) => !d.conditions).length >= 2) return fail('METADATA_LIMIT_REACHED', '품목행의 근거 수집 횟수를 모두 사용했습니다.')
      i = list.push({ key, taskRunId: randomUUID(), readyAt: clock(n) + 5000, stopped: again ? conditions!.some((c) => c.text.includes('실패')) : targets.length === 1 && targets[0].vendorId === 3, targets, ...(again && { conditions, removes }) }) - 1
      digs.set(n, list)
    }
    return json(202, { data: { taskRunId: list[i].taskRunId, evalRunId: list[i].taskRunId, metadataCallsRemaining: 2 - list.slice(0, i + 1).filter((d) => !d.conditions).length + (again ? 0 : 1) } })
  }

  const nextPage = url.pathname.match(/^\/api\/v1\/purchase-request-lines\/line-(\d+)\/recommendation\/next-page$/)
  const operation = url.pathname.match(/^\/api\/v1\/operations\/([^/]+)$/)
  if ((nextPage && req.method === 'POST') || (operation && req.method === 'GET')) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    const drafting = operation && [...rfqs].find(([, r]) => r.taskRunId === operation[1])
    const negoTask = operation && [...negoMails].find(([, m]) => m.taskRunId === operation[1])
    if (negoTask) return json(200, { data: { operationId: operation[1], kind: 'TASK_RUN', status: Date.now() < negoTask[1].readyAt ? 'RUNNING' : negoWritten(negoTask[0])!.status === 'WRITING' ? 'FAILED' : 'DONE', updatedAt: new Date().toISOString() } })
    if (operation?.[1] === proposing.taskRunId) {
      propose()
      return json(200, { data: { operationId: proposing.taskRunId, kind: 'TASK_RUN', status: proposing.ids.length ? 'RUNNING' : 'DONE', updatedAt: new Date().toISOString() } })
    }
    const digTask = operation && [...digs].flatMap(([n, list]) => list.map((d) => ({ n, d }))).find(({ d }) => d.taskRunId === operation[1])
    if (digTask) return json(200, taskOf(digTask.n, operation[1], digTask.d, 5000))
    if (drafting) return json(200, taskOf(drafting[0], operation[1], drafting[1], 3000))
    const reviewing = operation && [...legals].find(([, r]) => r.taskRunId === operation[1])
    if (reviewing) return json(200, taskOf(mailNo(reviewing[0]), operation[1], { readyAt: reviewing[1].readyAt, stopped: !reviewing[1].rating }, 3000))
    if (operation) return operation[1] === more.taskRunId ? json(200, taskOf(1002, more.taskRunId, more, 5000)) : fail('NOT_FOUND', '작업을 찾을 수 없습니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 할 수 있습니다.')
    await wait(300)
    const key = String(req.headers['idempotency-key'] ?? '')
    if (!key) return fail('VALIDATION_FAILED', 'Idempotency-Key가 필요합니다.')
    if (nextPage![1] !== '1002' || (more.key !== key && moreShown())) return fail('VALIDATION_FAILED', '추가로 추천할 업체가 없습니다.', [{ field: 'evalRunId' }])
    if (!more.key) {
      more.key = key
      more.taskRunId = randomUUID()
      more.readyAt = clock(1002) + 5000
    }
    return json(202, { data: { taskRunId: more.taskRunId, shownRound: 2 } })
  }

  // U-074. 최소 주문을 물으면 초안을 만들지 못하고, 결제 조건을 물으면 횟수를 다 쓴 것으로 봄
  const reinquiry = url.pathname.match(/^\/api\/v1\/purchase-request-lines\/line-(\d+)\/reinquiries$/)
  if (reinquiry && req.method === 'POST') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 할 수 있습니다.')
    const key = String(req.headers['idempotency-key'] ?? '')
    const { rfqVendorId, missingFields } = await readJson(req) as { rfqVendorId: string; missingFields: string[] }
    await wait(300)
    const [n, vendorId] = [Number(reinquiry[1]), Number(rfqVendorId.slice(3))]
    if (!rfqOf(n).made.has(vendorId)) return fail('NOT_FOUND', '대상을 찾을 수 없습니다.')
    if (closed.has(n)) return fail('LINE_CLOSED', '끝난 업무입니다.')
    if (!key || !missingFields?.length) return fail('VALIDATION_FAILED', '다시 물어볼 견적 항목을 선택해 주세요.')
    if (missingFields.includes('paymentTerms')) return fail('SEND_LIMIT_REACHED', '이 업체에 보낼 수 있는 횟수를 모두 썼습니다.')
    const rfq = rfqOf(n + 5000)
    if (rfq.key !== key) [rfq.key, rfq.taskRunId, rfq.readyAt, rfq.ids, rfq.stopped] = [key, randomUUID(), clock(n) + 3000, [vendorId], missingFields.includes('moq')]
    askedFor = missingFields
    return json(202, { data: { draftId: `d-${n + 5000}-${vendorId}`, taskRunId: rfq.taskRunId } })
  }

  // U-125. PR-2026-1013에서 씀. 사유에 '중단'을 쓰면 초안을 만들지 못하고 '유실'을 쓰면 접수한 뒤 응답이 없음
  const notices = url.pathname.match(/^\/api\/v1\/rfqs\/([^/]+)\/notice-drafts$/)
  if (notices && req.method === 'POST') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 할 수 있습니다.')
    const key = String(req.headers['idempotency-key'] ?? '')
    const { rfqVendorIds, reason } = await readJson(req) as { rfqVendorIds: string[]; reason: string }
    await wait(300)
    const n = [...rfqs].find(([, r]) => r.rfqId === notices[1])?.[0]
    if (!n || !closed.has(n)) return fail(n ? 'VALIDATION_FAILED' : 'NOT_FOUND', '구매요청이나 품목행이 삭제된 견적요청만 통지할 수 있습니다.')
    if (!key || !rfqVendorIds.length || !reason?.trim()) return fail(key ? rfqVendorIds.length ? 'REASON_REQUIRED' : 'NO_TARGET_SELECTED' : 'VALIDATION_FAILED', '업체와 사유를 입력해 주세요.')
    const rfq = rfqOf(n + 9000)
    if (rfq.key !== key) [rfq.key, rfq.taskRunId, rfq.readyAt, rfq.ids, rfq.stopped] = [key, randomUUID(), Date.now() + 3000, rfqVendorIds.map((id) => Number(id.slice(3))), reason.includes('중단')]
    if (reason.includes('유실') && !rfq.late) {
      rfq.late = true
      return res.destroy()
    }
    return json(202, { data: { draftIds: rfqVendorIds.map((id) => `d-${n + 9000}-${id.slice(3)}`), taskRunId: rfq.taskRunId } })
  }

  // U-063. 연장이 아니면 업체는 그대로임. 사유에 '선정'을 쓰면 그사이 업체를 정한 것으로 봄
  const decision = url.pathname.match(/^\/api\/v1\/rfqs\/([^/]+)\/deadline-decisions$/)
  if (decision && req.method === 'POST') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 할 수 있습니다.')
    if (!req.headers['idempotency-key']) return fail('VALIDATION_FAILED', 'Idempotency-Key가 필요합니다.')
    const { action, rfqVendorIds, newDeadlineAt, reason } = await readJson(req) as { action: string; rfqVendorIds: string[]; newDeadlineAt: string; reason: string }
    await wait(400)
    const rfq = [...rfqs.values()].find((r) => r.rfqId === decision[1])
    const ids = rfqVendorIds.map((id) => Number(id.slice(3)))
    if (!rfq || ids.some((id) => !rfq.made.has(id))) return fail('NOT_FOUND', '대상을 찾을 수 없습니다.')
    if (!reason?.trim()) return fail('REASON_REQUIRED', '사유를 입력해 주세요.')
    if (reason.includes('선정')) return fail('ALREADY_SELECTED', '이미 업체 선정이 끝난 품목행입니다.')
    const extending = action === 'EXTEND'
    if (action === 'REVIEW_RECEIVED' && ids.some((id) => new Date(rfq.deadlines.get(id) ?? rfq.replyDeadline) > new Date())) return fail('VALIDATION_FAILED', '견적요청을 보내지 않았거나 회신 기한이 지나지 않은 업체가 있습니다.')
    if (extending && ids.some((id) => new Date(newDeadlineAt) <= new Date(rfq.deadlines.get(id) ?? rfq.replyDeadline))) return fail('INVALID_DUE_DATE', '새 회신 기한은 지금과 업체의 기존 기한보다 뒤여야 합니다.')
    for (const id of extending ? ids : []) {
      rfq.deadlines.set(id, new Date(newDeadlineAt).toISOString())
      if (['NO_REPLY', 'REPLY_CHECK_WAIT', 'DEADLINE_DECISION_WAIT'].includes(rfq.made.get(id)!)) rfq.made.set(id, 'REPLY_WAIT')
    }
    return json(200, { data: { rfqId: rfq.rfqId, vendors: ids.map((id) => ({ rfqVendorId: `rv-${id}`, status: rfq.made.get(id), replyDeadline: rfq.deadlines.get(id) })) } })
  }

  // U-022. 화면이 쓰는 rfq와 종료 사유만 채움. 납품 장소에 '삭제'를 쓰면 그때 품목이 삭제됨
  const line = url.pathname.match(/^\/api\/v1\/purchase-request-lines\/line-(\d+)(\/rfqs)?$/)
  if (line && req.method === (line[2] ? 'POST' : 'GET')) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (line[2] && req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 할 수 있습니다.')
    await wait(400)
    const n = Number(line[1])
    const chosen = targets.get(n) ?? new Set<number>()
    const rfq = rfqOf(n)
    if (!line[2]) {
      rfq.reads++
      if (n === 1022 && rfq.reads === 1) return fail('ERP_UNAVAILABLE', '품목 상세를 불러오지 못했습니다.')
      const late = n === 1023 && rfq.made.size > 0 && !rfq.late // 초안을 만든 뒤 첫 조회에는 아직 없음
      if (late) rfq.late = true
      const seen = late ? [] : [...rfq.made]
      const vendors = [...seen, ...[...chosen].map((id): [number, string] => [id, 'SELECTED'])].map(([vendorId, state]) => ({ rfqVendorId: `rv-${vendorId}`, vendorId, vendorName: vendorNames[vendorId], status: state, replyDeadline: rfq.deadlines.get(vendorId) ?? rfq.replyDeadline, needsBuyerReply: n === 1002 && vendorId === 5 && !questionDone, drafts: state === 'SELECTED' ? [] : [...negoDrafts(`rv-${vendorId}`), ...(state === 'NEGOTIATING' ? [] : extraOf(n, vendorId, 3000)), ...extraOf(n, vendorId, 5000), ...extraOf(n, vendorId, 9000), { draftId: `d-${n}-${vendorId}`, kind: 'RFQ_MAIL', status: n === 1013 ? 'DONE' : mailStatus[state] ?? (rejects.get(`d-${n}-${vendorId}`) === (mails.get(`d-${n}-${vendorId}`)?.versionNo ?? 1) ? 'WRITING' : 'APPROVAL_WAIT'), sentAt: n === 1013 || ['REPLY_WAIT', 'REPLY_CHECK_WAIT', 'QUOTED', 'QUOTE_REVIEW', 'NO_REPLY', 'REPLIED_NO_QUOTE'].includes(state) ? '2026-12-27T02:00:00Z' : null }] }))
      const requestId = requestOf(registeredLineId!)
      const onHold = requestId ? heldLine(requestId, registeredLineId!) : heldAt.has(n)
      return json(200, { data: { purchaseRequestLineId: registeredLineId, stage: lineStage(n), onHold, ...closed.get(n), erpTransfers: [...sentToErp.values()].filter((t) => [`erp-${n}`, `erp-${n}9`].includes(t.draftId)), rfq: vendors.length ? { rfqId: rfq.rfqId, conditions: rfq.conditions, replyDeadline: rfq.replyDeadline, status: 'OPEN', vendors } : null } })
    }
    const key = String(req.headers['idempotency-key'] ?? '')
    const { vendorIds, replyDeadline, conditions } = await readJson(req) as { vendorIds: number[]; replyDeadline: string; conditions?: Rfq['conditions'] }
    const accepted = { data: { rfqId: rfq.rfqId, rfqVendorIds: vendorIds.map((id) => `rv-${id}`) } }
    if (conditions?.deliveryPlace?.includes('담당')) {
      handedOver.add(String(n))
      return fail('NOT_FOUND', '대상을 찾을 수 없습니다.')
    }
    if (conditions?.deliveryPlace?.includes('삭제')) {
      closed.set(n, { closedReason: 'LINE_DELETED', closedAt: new Date().toISOString() })
      for (const [id, state] of rfq.made) if (state === 'DRAFT_APPROVAL_WAIT') rfq.made.set(id, 'ENDED') // 보내지 않은 초안은 닫힘
    }
    if (closed.has(n)) return fail('LINE_CLOSED', '끝난 업무입니다.')
    if (rfq.key === key) return json(202, { data: { ...accepted.data, taskRunId: rfq.taskRunId } })
    if (!key || !(new Date(replyDeadline) > new Date())) return fail('VALIDATION_FAILED', '회신 기한은 지금보다 뒤여야 합니다.')
    if (!vendorIds.length) return fail('NO_TARGET_SELECTED', '견적요청 대상 업체가 없습니다.')
    if (vendorIds.some((id) => !chosen.has(id)) || conditions?.deliveryPlace?.includes('거절')) return fail('VENDOR_NOT_ELIGIBLE', '선택한 업체가 아닙니다.')
    if (conditions && n === 1002) return fail('RFQ_ALREADY_SENT', '이미 보낸 견적요청의 구매 조건은 바꿀 수 없습니다.')
    rfq.key = key
    rfq.taskRunId = randomUUID()
    rfq.readyAt = clock(n) + 3000
    rfq.ids = vendorIds
    rfq.replyDeadline = replyDeadline
    if (conditions) rfq.conditions = conditions
    rfq.stopped = conditions?.deliveryPlace?.includes('중단')
    console.log(`견적요청 접수 ${n}`)
    if (conditions?.deliveryPlace?.includes('유실')) return res.destroy()
    return json(202, { data: { ...accepted.data, taskRunId: rfq.taskRunId } })
  }

  const choice = url.pathname.match(/^\/api\/v1\/purchase-request-lines\/line-(\d+)\/rfq-target-choices$/)
  const ack = url.pathname.match(/^\/api\/v1\/eval-runs\/run-(\d+)\/fallback-review\/acknowledge$/)
  if ((choice || ack) && req.method === 'POST') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 할 수 있습니다.')
    await wait(300)
    const n = Number((choice ?? ack)![1])
    if (ack) {
      if (!acked.has(n)) acked.set(n, new Date().toISOString())
      return json(200, { data: { evalRunId: `run-${n}`, fallbackAckBy: me.empNo, fallbackAckAt: acked.get(n) } })
    }
    const { vendorId, action, evalCandidateId } = await readJson(req) as { vendorId: number; action: string; evalCandidateId?: string }
    if (closed.has(n)) return fail('LINE_CLOSED', '끝난 업무입니다.')
    const run = runOf(n)
    if (action === 'SELECTED' && (run?.status !== 'DONE' || !run.vendors.some((v) => v.vendorId === vendorId && v.evalCandidateId === evalCandidateId))) return fail('VENDOR_NOT_ELIGIBLE', '추천 결과에 표시된 업체만 선택할 수 있습니다.')
    if (action === 'SELECTED' && run?.isFallbackModel && !run.fallbackAckAt) return fail('FALLBACK_ACK_REQUIRED', '먼저 재확인해 주세요.')
    // PR-2026-1002의 넷째는 저장 장애, 다섯째는 이미 보냄
    if (n === 1002 && vendorId === 4) return fail('ERP_UNAVAILABLE', '저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.')
    if (n === 1002 && vendorId === 5) return fail('RFQ_ALREADY_SENT', '이미 발송한 업체입니다.')
    const chosen = targets.get(n) ?? new Set<number>()
    targets.set(n, chosen)
    if (action === 'REMOVED') {
      chosen.delete(vendorId)
      rfqOf(n).made.delete(vendorId) // 보내지 않은 초안도 닫힘
      mails.delete(`d-${n}-${vendorId}`)
    }
    else if (!rfqOf(n).made.has(vendorId)) chosen.add(vendorId)
    return json(200, { data: { rfqVendorId: randomUUID(), selectedVendorIds: [...chosen] } })
  }

  // U-052. 첫째는 ERP 주소와 같고, 둘째는 buyer2@example.com으로 고쳐야 같고, 셋째는 ERP에 없는 거래처임. PR-2026-1020의 첫째와 셋째는 ERP 확인이 한 번 실패, PR-2026-1022의 첫째는 조회가 한 번 실패함
  // U-053. example.net은 사내 주소로 봄. PR-2026-1020의 둘째는 다른 곳에서 먼저 한 번 고침, PR-2026-1022의 둘째는 저장한 뒤 응답이 한 번 유실됨
  // U-054. PR-2026-1020의 첫째는 발송이 한 번 실패, 둘째는 ERP 승인 전이라 한 번 거절됨. PR-2026-1022의 첫째는 보낸 뒤 응답이 유실되고 둘째는 결과를 모름. PR-2026-1008은 먼저 재확인해야 함(U-126). PR-2026-1019는 ERP에서 종결됨
  const mail = url.pathname.match(/^\/api\/v1\/mail-drafts\/d-(\d+)-(\d+)(\/approve|\/reject|\/legal-review(?:\/acknowledge)?)?$/) ?? url.pathname.match(/^\/api\/v1\/draft-versions\/dv-(\d+)-(\d+)-\d+(\/fallback-review\/acknowledge)$/)
  if (mail && ['GET', 'PATCH', 'POST'].includes(req.method!)) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    await wait(500)
    const [n, vendorId] = [Number(mail[1]), Number(mail[2])]
    const rfq = rfqOf(n)
    const state = rfq.made.get(vendorId)
    if (!state) return fail('NOT_FOUND', '메일 초안을 찾을 수 없습니다.')
    const first = !viewed.has(req.method + mail[0])
    viewed.add(req.method + mail[0])
    if (n === 1022 && vendorId === 1 && first && req.method === 'GET') return fail('ERP_UNAVAILABLE', '메일 초안을 불러오지 못했습니다.')
    const id = `d-${n}-${vendorId}`
    const check = n === 1020 && vendorId !== 2 && first && req.method === 'GET' ? 'CHECK_FAILED' : vendorId === 3 ? 'VENDOR_NOT_REGISTERED' : vendorId === 2 && mails.get(id)?.to[0] !== 'buyer2@example.com' ? 'EMAIL_NOT_MATCHED' : 'MATCHED'
    const changed = n === 1002 && vendorId === 3 // 승인한 뒤 고친 초안
    const terms = [rfq.conditions.deliveryPlace && `- 납품 장소: ${rfq.conditions.deliveryPlace}`, rfq.conditions.paymentTerms && `- 결제 조건: ${rfq.conditions.paymentTerms}`].filter(Boolean)
    const written = { versionNo: changed ? 2 : 1, to: vendorId === 3 ? [] : [`sales${vendorId}@example.com`], subject: n > 9000 ? '[안내] 육각볼트 M8 견적요청 취소' : n > 5000 ? '[재문의] 육각볼트 M8 견적 내용 확인' : n > 4000 ? '[협상] 육각볼트 M8 단가 협의' : '[견적요청] 육각볼트 M8 100개', body: n > 9000 ? '구매요청이 취소되어 견적을 더 준비하지 않으셔도 됩니다.' : n > 4000 && n < 5000 ? '이번 견적 금액을 170,000원으로 맞춰 주실 수 있을지 검토 부탁드립니다.' : n > 5000 ? `보내 주신 견적에서 다음 항목을 확인 부탁드립니다: ${askedFor.join(', ')}` : [`${vendorNames[vendorId]} 담당자님, 안녕하세요.`, '', '아래 품목의 견적을 요청드립니다.', '', '- 품목: 육각볼트 M8', '- 수량: 100 EA', ...terms, `- 회신 기한: ${new Date(rfq.replyDeadline).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' })}`, '', '귀사 양식의 PDF 견적서로 회신해 주시면 됩니다.', '', '감사합니다.'].join('\n') }
    const hash = `hash-${id}-${(mails.get(id) ?? written).versionNo}`
    if (req.method === 'POST') {
      if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
      const request = await readJson(req) as { payloadHash?: string; approvedPayloadHash?: string; reason?: string }
      if (mail[3] === '/reject') {
        if (!request.reason?.trim()) return fail('REASON_REQUIRED', '사유를 입력해 주세요.')
        if (state !== 'DRAFT_APPROVAL_WAIT') return fail('ALREADY_SENT', '이미 발송을 시작한 메일입니다. 발송 결과를 확인해 주세요.')
        rejects.set(id, (mails.get(id) ?? written).versionNo)
        return json(200, { data: { approvalId: randomUUID(), decision: 'REJECTED' } })
      }
      const version = `${id}-${(mails.get(id) ?? written).versionNo}`
      if ((request.payloadHash ?? request.approvedPayloadHash) !== hash) return fail('VERSION_MISMATCH', '초안이 바뀌었습니다. 다시 확인해 주세요.')
      if (mail[3] === '/approve' && rejects.get(id) === (mails.get(id) ?? written).versionNo) return fail('VERSION_MISMATCH', '거절한 초안입니다. 다시 확인해 주세요.')
      // U-079. 첫째는 위험, 둘째는 한 번 멈춘 뒤 판단 불가로 끝남. U-080
      const review = legals.get(version)
      if (mail[3] === '/legal-review') {
        const key = String(req.headers['idempotency-key'] ?? '')
        if (n !== 4025) return fail('NO_PRICE_CUT_REQUEST', '단가 인하 요청이 없는 메일입니다.')
        if (review?.key !== key) legals.set(version, { key, taskRunId: randomUUID(), readyAt: clock(n) + 3000, rating: vendorId === 1 ? 'RISK' : first ? undefined : 'UNDETERMINED' })
        return json(202, { data: { taskRunId: legals.get(version)!.taskRunId } })
      }
      if (mail[3] === '/legal-review/acknowledge') {
        if (!review || legalStatus(version) === 'LEGAL_REVIEW') return fail('LEGAL_REVIEW_REQUIRED', '아직 법률 검토 결과가 없습니다.')
        review.acked = true
        return json(200, { data: { legalAckBy: me.empNo, legalAckAt: new Date().toISOString() } })
      }
      if (mail[3] !== '/approve') {
        mailAcks.set(version, mailAcks.get(version) ?? new Date().toISOString())
        return json(200, { data: { draftVersionId: `dv-${version.slice(2)}`, fallbackAckBy: me.empNo, fallbackAckAt: mailAcks.get(version) } })
      }
      if (closed.has(n)) return fail('LINE_CLOSED', '끝난 업무입니다.')
      if (n === 4025 && !review) return fail('LEGAL_REVIEW_REQUIRED', '단가 인하 요청이 있어 법률 근거 검토가 필요합니다.')
      if (legalStatus(version)) return fail('LEGAL_ACK_REQUIRED', '검토 결과의 위험·판단 불가 사유를 먼저 확인해 주세요.')
      const key = String(req.headers['idempotency-key'])
      if (sends.has(key)) return json(202, { data: sends.get(key) })
      if (state !== 'DRAFT_APPROVAL_WAIT') return fail('ALREADY_SENT', '이미 보냈거나 발송 결과를 확인하고 있는 메일입니다.')
      if (check !== 'MATCHED') return fail('RECIPIENT_NOT_ALLOWED', '받는 사람을 확인해 주세요.')
      if (runOf(n)?.isFallbackModel && !mailAcks.has(version)) return fail('FALLBACK_ACK_REQUIRED', '대체 모델이 쓴 메일입니다. 먼저 재확인해 주세요.')
      if (n === 1020 && vendorId === 2 && first) return fail('ERP_NOT_READY', 'ERP에서 구매요청이 최종 승인되지 않았습니다.')
      if (n === 1019) return json(409, { error: { code: 'ERP_NOT_READY', message: 'ERP에서 종결된 구매요청입니다.', details: ['CLOSED'], traceId: 'mock' } })
      const send: Send = { approvalId: randomUUID(), executionId: randomUUID(), status: 'STARTED', targetId: `dv-${version.slice(2)}`, draft: id, action: 'MAIL_SEND', checks: 0, externalRef: n === 1023 ? '4500012' : null, startedAt: new Date().toISOString() }
      sends.set(key, send)
      rfq.made.set(vendorId, 'SEND_RESULT_WAIT')
      await wait(1000)
      send.status = n > 9000 && mails.get(id)?.subject.includes('실패') ? 'REJECTED' : n === 1020 && vendorId === 1 && first ? 'FAILED' : (n === 1022 && vendorId === 2) || (n === 1023 && first) ? 'UNKNOWN' : 'SUCCEEDED'
      rfq.made.set(vendorId, sentState[send.status]!)
      if (n === 1022 && vendorId === 1 && first) return res.destroy()
      return json(202, { data: sends.get(key) })
    }
    if (req.method === 'PATCH') {
      if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
      const request = await readJson(req) as { to?: string[]; subject?: string; body?: string }
      if (n === 1020 && vendorId === 2 && first) mails.set(id, { ...written, versionNo: 2, subject: '[견적요청] 육각볼트 M8 100개 (수정)' })
      const now = mails.get(id) ?? written
      if (req.headers['if-match'] !== `hash-${id}-${now.versionNo}`) return fail('VERSION_MISMATCH', '초안이 바뀌었습니다. 다시 확인해 주세요.')
      if (state !== 'DRAFT_APPROVAL_WAIT') return fail('ALREADY_SENT', '이미 보냈거나 발송 결과를 확인하고 있는 메일입니다.')
      if (request.to?.[0]!.endsWith('@example.net')) return fail('RECIPIENT_NOT_ALLOWED', '받는 사람을 확인해 주세요.')
      const next = { ...now, ...request, versionNo: now.versionNo + 1 }
      mails.set(id, next)
      if (n === 1022 && vendorId === 2 && first) return res.destroy()
      return json(200, { data: { draftId: id, versionNo: next.versionNo, payloadHash: `hash-${id}-${next.versionNo}` } })
    }
    const now = mails.get(id) ?? written
    const [review, legal] = [legals.get(`${id}-${now.versionNo}`), legalStatus(`${id}-${now.versionNo}`)]
    const risk = review?.rating === 'RISK'
    const legalReview = !review || legal === 'LEGAL_REVIEW' ? null : {
      draftVersionId: `dv-${n}-${vendorId}-${now.versionNo}`, reviewRating: review.rating, requiresRiskAck: true, reasonText: risk ? '정당한 사유를 밝히지 않고 단가를 낮춰 달라고 하면 부당한 단가 인하로 볼 수 있습니다.' : '비교할 거래 조건이 부족합니다.',
      facts: [{ name: 'finalAmount', value: '182000.00' }, { name: 'targetAmount', value: '170000.00' }], revisionSuggestion: risk ? '수량이나 결제 조건을 바꾸는 대신 금액을 조정할 수 있는지 물어보는 내용으로 고쳐 보세요.' : undefined, missingInfo: risk ? [] : ['이전 거래 단가'],
      legalRefs: risk ? [{ legalChunkId: 'law-1', articleNo: '제1조', docTitle: '시험용 거래 지침', docVersion: 'v1', effectiveDate: '2026-01-01', sourceUrl: 'https://example.com/law', excerpt: '시험용 조문입니다.' }] : [],
    }
    return json(200, { data: {
      draftId: `d-${n}-${vendorId}`, draftVersionId: `dv-${n}-${vendorId}-${now.versionNo}`, kind: n > 9000 ? 'NOTICE_MAIL' : n > 5000 ? 'REINQUIRY_MAIL' : n > 4000 ? 'NEGOTIATION_MAIL' : 'RFQ_MAIL', rfqVendorId: `rv-${vendorId}`, ...now, payloadHash: `hash-${id}-${now.versionNo}`, recipientCheck: check,
      attachments: [], status: mailStatus[state] ?? (rejects.get(id) === now.versionNo ? 'WRITING' : legal ?? 'APPROVAL_WAIT'), holdReason: n > 9000 || heldAt.has(lineOf(n)) ? '예산 확인' : null, needsReapproval: changed, priceCutRequested: n === 4025, legalReview, approvals: [...[...sends.values()].filter((s) => s.draft === id).map(({ approvalId }) => ({ approvalId, decision: 'APPROVED', approvedPayloadHash: '' })), ...(id === 'd-1002-5' ? [{ approvalId: 'ap-1002-5', decision: 'APPROVED', approvedPayloadHash: '' }] : []), ...(rejects.has(id) ? [{ approvalId: randomUUID(), decision: 'REJECTED', approvedPayloadHash: `hash-${id}-${rejects.get(id)}` }] : [])], changesFromLastApproved: changed ? ['subject', 'body'] : null, 
      isFallbackModel: !!runOf(n)?.isFallbackModel, fallbackAckAt: mailAcks.get(`${id}-${now.versionNo}`) ?? null, quotaRemaining: { REMINDER: 3, REINQUIRY: 3, NEGOTIATION: 3 },
    } })
  }

  // U-056. 발송을 시작한 뒤라 요청만 남음
  const revoke = url.pathname.match(/^\/api\/v1\/mail-approvals\/([^/]+)\/revoke$/)
  if (revoke) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const { reason } = await readJson(req) as { reason?: string }
    await wait(300)
    const send = [...sends.values()].find((s) => s.approvalId === revoke[1])
    if (!send) return fail('NOT_FOUND', '승인을 찾을 수 없습니다.')
    if (!reason?.trim()) return fail('REASON_REQUIRED', '사유를 입력해 주세요.')
    if (send.status !== 'FAILED') return fail('ALREADY_SENT', '이미 발송을 시작한 메일입니다. 발송 결과를 확인해 주세요.')
    return json(200, { data: { approvalId: randomUUID(), decision: 'WITHDRAWN' } })
  }

  // U-148. PR-2026-1023은 무엇을 골라도 ERP에서 나가지 않은 것이 확인됨
  const resolve = url.pathname.match(/^\/api\/v1\/mail-sends\/([^/]+)\/resolve$/)
  if (resolve) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const request = await readJson(req) as { resolution?: string; messageId?: string; sentAt?: string; documentClosed?: boolean; evidenceNote?: string }
    await wait(300)
    const send = [...sends.values()].find((s) => s.executionId === resolve[1])
    if (!send) return fail('NOT_FOUND', '발송 이력을 찾을 수 없습니다.')
    if ((request.evidenceNote?.trim().length ?? 0) < 10) return fail('EVIDENCE_REQUIRED', '확인한 근거를 10자 이상 입력해 주세요.')
    const sent = request.resolution === 'CONFIRMED_SENT'
    if (sent ? !request.sentAt || new Date(request.sentAt) > new Date() : request.messageId || request.sentAt || !request.documentClosed) return fail('VALIDATION_FAILED', '입력한 값을 확인해 주세요.')
    if (send.status !== 'UNKNOWN') return fail('ALREADY_COMPLETED', '결과를 확인할 수 없는 상태의 발송이 아닙니다.')
    const [n, vendorId] = send.draft.split('-').slice(1).map(Number) as [number, number]
    if (sent && !send.externalRef && !/^[1-9][0-9]*$/.test(request.messageId ?? '')) return fail('VALIDATION_FAILED', '이 메일의 번호가 아닙니다. ERP나 메일함에서 확인한 번호를 입력해 주세요.')
    send.status = n === 1023 ? 'FAILED' : sent ? 'SUCCEEDED' : 'NOT_PROCESSED'
    send.externalRef ??= request.messageId ?? null
    rfqOf(n).made.set(vendorId, sentState[send.status]!)
    return json(200, { data: { executionId: send.executionId, status: send.status, messageId: send.externalRef, erpLookupStatus: n === 1023 ? 'FAILED' : 'UNKNOWN', resolvedBy: me.empNo, resolvedAt: new Date().toISOString() } })
  }

  // U-134
  if (req.method === 'POST' && url.pathname === '/api/v1/rfq-vendors/rv-5/buyer-reply/complete') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 할 수 있습니다.')
    await wait(400)
    questionDone ??= new Date().toISOString()
    return json(200, { data: { rfqVendorId: 'rv-5', needsBuyerReply: false, completedAt: questionDone } })
  }

  // U-061. 질문에 붙은 첨부는 저장소 주소로 넘기고, 견적서는 바로 내려 줌
  const attachment = url.pathname.match(/^\/api\/v1\/received-messages\/([^/]+)\/attachments\/(\d+)$/)
  if (req.method === 'GET' && (attachment || url.pathname === '/files/mock.pdf')) {
    if (attachment && !loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    const file = attachment ? received.find((r) => r.mailMessageId === attachment[1])?.attachments[Number(attachment[2])] as { name: string; allowed: boolean } | undefined : { name: '도금 규격.pdf', allowed: true }
    await wait(300)
    if (!file?.allowed) return fail('NOT_FOUND', '첨부를 찾을 수 없습니다.')
    if (attachment?.[1] === 'm-2') return res.writeHead(302, { Location: `http://localhost:${process.env.PORT ?? 8080}/files/mock.pdf` }).end()
    return res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}` }).end('%PDF-1.4\n%%EOF\n')
  }

  // U-071
  const source = req.method === 'GET' && url.pathname.match(/^\/api\/v1\/quotes\/([^/]+)\/source$/)?.[1]
  if (source) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    await wait(300)
    const q = quotes.get(source)
    const md = url.searchParams.get('format') === 'md'
    if (!q?.sourceDocId || md && q.convertStatus !== 'CONVERTED') return fail('NOT_FOUND', '대상을 찾을 수 없습니다.')
    return res.writeHead(200, { 'Content-Type': md ? 'text/markdown;charset=UTF-8' : 'application/pdf', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(`견적서.${md ? 'md' : 'pdf'}`)}` }).end(md ? '# 견적서\n' : '%PDF-1.4\n%%EOF\n')
  }

  // U-051. 회신 후보의 품목만 씀
  const asked = url.pathname.match(/^\/api\/v1\/rfqs\/([^/]+)$/)
  if (asked && req.method === 'GET') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    await wait(300)
    if (asked[1] === 'rfq-other') return json(200, { data: { rfqId: 'rfq-other', erpPrNo: 'PR-2026-0991', snapshot: { itemName: '평와셔 M8', qty: '500.000', uom: 'EA' }, vendors: [] } })
    return rfqs.get(1002)?.rfqId === asked[1] ? json(200, { data: { rfqId: asked[1], erpPrNo: 'PR-2026-1002', snapshot: { itemName: '육각볼트 M8', qty: '100.000', uom: 'EA' }, vendors: [] } }) : fail('NOT_FOUND', '견적요청을 찾을 수 없습니다.')
  }

  // U-062
  const linking = url.pathname.match(/^\/api\/v1\/received-messages\/([^/]+)\/links$/)
  if (linking && req.method === 'POST') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const { rfqVendorIds, replyType } = await readJson(req) as { rfqVendorIds: string[]; replyType: string }
    await wait(400)
    const mail = received.find((r) => r.mailMessageId === linking[1])
    if (!mail) return fail('NOT_FOUND', '회신을 찾을 수 없습니다.')
    if (mail.processStatus !== 'LINK_WAIT') return fail('ALREADY_ATTRIBUTED', '이미 견적요청에 연결된 회신입니다.')
    if (!rfqVendorIds?.length || rfqVendorIds.some((id) => candidatesOf(mail).length ? !candidatesOf(mail).some((c) => c.rfqVendorId === id) : !/^rv-20\d\d-\d-[01]$/.test(id))) return fail('VALIDATION_FAILED', '이 회신에 연결할 수 없는 업체가 있습니다.')
    Object.assign(mail, { processStatus: 'LINKED', replyType, rfqVendorId: rfqVendorIds.includes('rv-5') ? 'rv-5' : rfqVendorIds[0] })
    if (rfqVendorIds.includes('rv-5')) {
      rfqOf(1002).made.set(5, 'REPLIED_NO_QUOTE')
      if (replyType === 'QUESTION') questionDone = undefined
    }
    return json(200, { data: { mailMessageId: mail.mailMessageId, rfqVendorIds, processStatus: 'LINKED' } })
  }

  // U-132, U-133. V31은 확정한 뒤 응답이 유실됨
  const mapping = url.pathname.match(/^\/api\/v1\/erp-code-mappings(?:\/([^/]+)\/confirm)?$/)
  if (mapping && req.method === (mapping[1] ? 'POST' : 'GET')) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    await wait(300)
    const candidate = { vendorId: null, termId: null, rawText: null, context: null }
    const all = [
      { tenantCodeMapId: 'map-1', mapKind: 'ERP_VENDOR_CODE', sourceKey: 'V30', sourceText: '한빛정밀(주)', candidates: [{ ...candidate, vendorId: 1, name: '한빛정밀' }, { ...candidate, vendorId: 2, name: '한빛정밀' }] },
      { tenantCodeMapId: 'map-2', mapKind: 'ERP_VENDOR_CODE', sourceKey: 'V31', sourceText: '동서볼트', candidates: [{ ...candidate, vendorId: 5, name: '동서볼트' }] },
      { tenantCodeMapId: 'map-3', mapKind: 'ERP_ITEM_CODE', sourceKey: 'MAT-047', sourceText: '리프트 핀', candidates: [{ ...candidate, termId: 'term-1', name: '리프트 핀', rawText: '리프트 핀', context: { 재질: '석영' } }] },
      { tenantCodeMapId: 'map-4', mapKind: 'ERP_ITEM_CODE', sourceKey: 'MAT-048', sourceText: '특수 가공품', candidates: [] },
    ].filter((m) => !mapped.has(m.tenantCodeMapId)).map((m) => ({ ...m, status: 'CANDIDATE', confirmedBy: null, confirmedAt: null }))
    if (!mapping[1]) return json(200, { data: all, meta: { nextCursor: null, hasMore: false } })
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    if (mapped.has(mapping[1])) return fail('VALIDATION_FAILED', '이미 다른 대상으로 확정된 대응은 변경할 수 없습니다.')
    if (!all.some((m) => m.tenantCodeMapId === mapping[1])) return fail('NOT_FOUND', '코드 대응 항목을 찾을 수 없습니다.')
    mapped.add(mapping[1])
    if (mapping[1] === 'map-2') return res.destroy()
    return json(200, { data: { tenantCodeMapId: mapping[1], status: 'CONFIRMED', confirmedBy: me.empNo, confirmedAt: new Date().toISOString() } })
  }

  // U-135
  if (req.method === 'GET' && url.pathname === '/api/v1/received-messages') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    await wait(300)
    const waiting = received.filter((r) => r.processStatus === 'LINK_WAIT').map((r) => ({ mailMessageId: r.mailMessageId, sender: r.sender, subject: r.subject, receivedAt: r.receivedAt, processStatus: r.processStatus, candidateBindings: candidatesOf(r) }))
    return json(200, { data: waiting, meta: { nextCursor: null } })
  }

  // U-149
  const excluding = url.pathname.match(/^\/api\/v1\/received-messages\/([^/]+)\/candidate-exclusions$/)
  if (excluding && req.method === 'POST') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const { rfqVendorId, reason } = await readJson(req) as { rfqVendorId: string; reason: string }
    await wait(400)
    const mail = received.find((r) => r.mailMessageId === excluding[1])
    if (!mail) return fail('NOT_FOUND', '회신을 찾을 수 없습니다.')
    if (!reason?.trim()) return fail('REASON_REQUIRED', '이 업체의 회신이 아니라고 판단한 근거를 입력해 주세요.')
    if (mail.processStatus !== 'LINK_WAIT') return fail('ALREADY_ATTRIBUTED', '이미 견적요청에 연결된 회신입니다.')
    excluded.add(rfqVendorId)
    return json(200, { data: { mailMessageId: mail.mailMessageId, rfqVendorId, processStatus: 'LINK_WAIT' } })
  }

  // U-146. 카탈로그는 읽지 못하고, 나머지는 4초 뒤에 읽힘
  const picking = url.pathname.match(/^\/api\/v1\/quotes\/([^/]+)\/source-selection$/)?.[1]
  if (req.method === 'PUT' && picking) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const { rawDocId } = await readJson(req) as { rawDocId: string }
    await wait(400)
    const old = quotes.get(picking)
    if (!old) return fail('NOT_FOUND', '견적을 찾을 수 없습니다.')
    const file = (old.sourceCandidates as { rawDocId: string; name: string }[]).find((c) => c.rawDocId === rawDocId)
    if (!file || old.status === 'SUPERSEDED') return fail('VALIDATION_FAILED', '이 회신에 붙은 허용된 PDF만 고를 수 있습니다.')
    const isNew = ['VALID', 'INCOMPLETE'].includes(old.status as string)
    const quoteId = isNew ? `q-${quotes.size + 1}` : picking
    if (isNew) {
      Object.assign(old, { status: 'SUPERSEDED', isLatest: false })
      received.find((r) => r.mailMessageId === old.mailMessageId)!.quoteIds.push(quoteId)
    }
    const next = { ...old, ...unread, quoteId, versionNo: isNew ? quotes.size + 1 : old.versionNo, sourceDocId: rawDocId, sourceSelectionRequired: false }
    quotes.set(quoteId, next)
    setTimeout(() => Object.assign(next, file.name === '카탈로그.pdf' ? { status: 'EXTRACT_FAILED', convertStatus: 'FAILED', conversionFailure: { code: 'UNREADABLE_PDF', message: '암호가 설정된 PDF라 읽을 수 없습니다. 암호를 푼 파일을 업체에 요청해 주세요.' } } : { status: 'VALID', convertStatus: 'CONVERTED', isLatest: true, rawItemText: '육각볼트 M8 × 30 SUS304', quotedQty: '100.000', uom: 'EA', finalAmount: '179000.00', leadTimeDays: 7, leadTimeBasis: 'CALENDAR_DAYS', priceTerms: '부가세 별도', paymentTerms: '월말 현금' }), 4000)
    return json(200, { data: { quoteId, rawDocId, status: 'REVIEWING' } })
  }

  // U-072, U-073, U-082. PR-2026-1025에는 여러 업체의 견적이 있음. PR-2026-1013은 끝나기 전에 만든 비교표가 있음
  const comparing = url.pathname.match(/^\/api\/v1\/(?:purchase-request-lines\/line-(\d+)\/comparisons|comparisons\/cmp-(\d+)-(\d+))$/)
  if (comparing) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    const n = Number(comparing[1] ?? comparing[2])
    if (n === 1013 && !comparisons.get(n)!.length) compare(n, '2026-12-24')
    await wait(400)
    if (req.method === 'POST') {
      if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
      if (closed.has(n)) return fail('LINE_CLOSED', '끝난 업무입니다.')
      const { assumedOrderDate } = await readJson(req) as { assumedOrderDate?: string }
      if (![1002, 1025].includes(n)) return fail('NO_VALID_QUOTE', '받은 견적이 없습니다.')
      return json(200, { data: compare(n, assumedOrderDate ?? new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)) })
    }
    const made = comparisons.get(n) ?? []
    if (comparing[1]) return json(200, { data: made.slice(-1).map(({ quoteComparisonId, versionNo, assumedOrderDate, calendarKey, createdAt }) => ({ quoteComparisonId, versionNo, assumedOrderDate, calendarKey, createdAt })), meta: { nextCursor: null } })
    const found = made[Number(comparing[3]) - 1]
    return found ? json(200, { data: found }) : fail('NOT_FOUND', '비교표를 찾을 수 없습니다.')
  }

  // U-090, U-091, U-092. 견적이 없는 업체가 있으면 회신 기한 전으로 봄. 사유에 '협상'을 쓰면 협상 중으로 봄. PR-2026-1013은 업체를 선정한 뒤 끝남
  const reviewing = url.pathname.match(/^\/api\/v1\/(?:purchase-request-lines\/line-(\d+)\/final-reviews|final-reviews\/rev-(\d+)-(\d+))$/)
  if (reviewing) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    const n = Number(reviewing[1] ?? reviewing[2])
    if (n === 1013 && !reviews.has(n)) {
      const review = rankOf(n, compare(n, '2026-12-24'), '')
      Object.assign(review, { status: 'CONFIRMED', selection: { rfqVendorId: 'rv-1', quoteId: 'q-3', reason: '납기와 품질을 함께 봄', selectedBy: me.empNo, selectedAt: '2026-12-26T06:00:00Z' } })
    }
    await wait(500)
    const made = reviews.get(n) ?? []
    if (req.method === 'POST') {
      if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
      if (!req.headers['idempotency-key']) return fail('VALIDATION_FAILED', 'Idempotency-Key가 필요합니다.')
      if (closed.has(n)) return fail('LINE_CLOSED', '끝난 업무입니다.')
      const { basisQuoteComparisonId, earlyDecision } = await readJson(req) as { basisQuoteComparisonId: string; earlyDecision?: { reason?: string } }
      const basis = comparisons.get(n)?.at(-1)
      if (basis?.quoteComparisonId !== basisQuoteComparisonId) return fail('REVIEW_VERSION_STALE', '최신 비교표가 아닙니다. 비교표를 다시 확인해 주세요.')
      const why = earlyDecision?.reason?.trim() ?? ''
      if ([...rfqOf(n).made.values()].includes('NEGOTIATING')) return fail('NEGOTIATION_NOT_CLOSED', '협상이 진행 중인 업체가 있어 최종 검토판을 만들 수 없습니다.')
      if (why.includes('협상')) return fail('NEGOTIATION_NOT_CLOSED', '협상이 진행 중인 업체가 있어 최종 검토판을 만들 수 없습니다.')
      if (!why && basis!.rows.some((r: any) => !r.quoteId)) return fail('REASON_REQUIRED', '회신 기한 전 견적을 받지 못한 업체가 있어 조기 진행 사유가 필요합니다.')
      const last = made.at(-1)
      return json(200, { data: last?.basis === basisQuoteComparisonId && (last.earlyDecision?.reason ?? '') === why ? last : rankOf(n, basis!, why) })
    }
    if (reviewing[1]) return json(200, { data: made.slice(-1).map(({ quoteComparisonId, versionNo, rankingBasis, status, createdAt }) => ({ quoteComparisonId, versionNo, rankingBasis, status, createdAt })), meta: { nextCursor: null } })
    const found = made[Number(reviewing[3]) - 1]
    return found ? json(200, { data: found }) : fail('NOT_FOUND', '최종 검토판을 찾을 수 없습니다.')
  }

  // U-095, U-096, U-142. 전송 묶음은 검토판을 만들고 3초 뒤에 생김. 선정 이유에 '보류', '승인 전', '거절', '모름'을 쓰면 그 결과가 됨
  const selecting = url.pathname.match(/^\/api\/v1\/purchase-request-lines\/line-(\d+)\/erp-transfer(-target)?s$/)
  const checking = url.pathname.match(/^\/api\/v1\/comparisons\/rev-(\d+)-(\d+)\/fallback-review\/acknowledge$/)
  if (selecting || checking) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    if (req.method === 'POST' && req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    await wait(500)
    if (checking) {
      const review = reviews.get(Number(checking[1]))?.[Number(checking[2]) - 1]
      if (!review) return fail('NOT_FOUND', '비교 결과를 찾을 수 없습니다.')
      review.fallbackAckAt ??= new Date().toISOString()
      return json(200, { data: { quoteComparisonId: review.quoteComparisonId, fallbackAckBy: me.empNo, fallbackAckAt: review.fallbackAckAt } })
    }
    const n = Number(selecting![1])
    const review = reviews.get(n)?.at(-1)
    if (selecting![2]) {
      const t = sentToErp.get(`erp-${n}9`) ?? sentToErp.get(`erp-${n}`)
      if (t) return json(200, { data: { draftId: t.draftId, versionNo: t.versionNo ?? 1, payloadHash: `hash-${t.draftId}-${t.versionNo ?? 1}`, erpCondition: { ready: true, reason: null, erpStatus: 'approved' }, targets: t.targets ?? [], excluded: t.excluded } })
      if (!review || Date.now() - Date.parse(review.createdAt) < 3000) return fail('NOT_FOUND', '전송 묶음 초안을 찾을 수 없습니다.')
      const quoted = review.rows.filter((r: any) => r.inclusion === 'INCLUDED')
      return json(200, { data: {
        draftId: `erp-${n}`, versionNo: 1, payloadHash: `hash-${review.quoteComparisonId}`, erpCondition: { ready: true, reason: null, erpStatus: 'approved' },
        targets: quoted.map((r: any, i: number) => ({ rfqVendorId: r.rfqVendorId, vendorId: i, vendorName: r.vendorName, erpVendorCode: `V${i}`, quoteId: r.quoteId, finalAmount: r.finalAmount, deliveryDate: r.expectedArrivalDate, leadTimeDays: null, validUntil: r.validUntil })),
        excluded: review.rows.filter((r: any) => r.inclusion !== 'INCLUDED').map((r: any) => ({ rfqVendorId: r.rfqVendorId, vendorName: r.vendorName, quoteId: null, reason: 'NO_VALID_QUOTE' })),
      } })
    }
    const key = String(req.headers['idempotency-key'] ?? '')
    if (!key) return fail('VALIDATION_FAILED', 'Idempotency-Key가 필요합니다.')
    if (transfers.has(key)) return json(202, { data: transfers.get(key) })
    const { quoteComparisonId, rfqVendorId, selectionReason, approvedPayloadHash } = await readJson(req) as Record<string, string>
    if (closed.has(n)) return fail('LINE_CLOSED', '끝난 업무입니다.')
    if (review?.selection) return fail('ALREADY_SELECTED', '이미 업체 선정이 완료된 품목행입니다.')
    if (!selectionReason?.trim()) return fail('REASON_REQUIRED', '업체 선정 사유가 필요합니다.')
    if (review?.quoteComparisonId !== quoteComparisonId || comparisons.get(n)?.at(-1)?.quoteComparisonId !== review.basis) return fail('REVIEW_VERSION_STALE', '최신 최종 검토판이 아닙니다.')
    if (approvedPayloadHash !== `hash-${quoteComparisonId}`) return fail('VERSION_MISMATCH', '전송 묶음 버전 또는 해시가 일치하지 않습니다.')
    if (selectionReason.includes('보류')) return fail('BUYER_HOLD', '보류 중인 구매요청입니다.')
    if (selectionReason.includes('승인 전')) return fail('ERP_NOT_READY', 'ERP 승인 조건이 충족되지 않았습니다.')
    const row = review.rows.find((r: any) => r.rfqVendorId === rfqVendorId)
    if (!row?.rank) return fail('VENDOR_NOT_ELIGIBLE', '선정 가능한 유효 견적 업체가 아닙니다.')
    const selectedAt = new Date().toISOString()
    Object.assign(review, { status: 'CONFIRMED', selection: { rfqVendorId, quoteId: row.quoteId, reason: selectionReason, selectedBy: me.empNo, selectedAt } })
    const last = selectionReason.includes('거절') ? { status: 'REJECTED', rejectReason: 'RFQ_NOT_PUBLISHED' } : selectionReason.includes('모름') ? { status: 'UNKNOWN' } : {}
    const receipts = review.rows.filter((r: any) => r.inclusion === 'INCLUDED').map((r: any, i: number, all: unknown[]) => ({
      handoffReceiptId: `hr-${n}-${i}`, rfqVendorId: r.rfqVendorId, vendorName: r.vendorName, quoteId: r.quoteId, lastCheckedAt: selectedAt,
      status: 'RECEIVED', receiptNo: `80179853${i}`, revision: 1, rejectReason: null, matched: true, ...(i === all.length - 1 && 'status' in last && { receiptNo: null, revision: null, matched: null, ...last }),
    }))
    const status = selectionReason.includes('거절') ? 'CORRECTION_WAIT' : selectionReason.includes('모름') ? 'PARTIAL' : 'DONE'
    if (selectionReason.includes('회신')) afterQuotes.set(n, { quoteId: `after-${n}`, versionNo: 2, rfqVendorId: receipts[0].rfqVendorId, vendorName: receipts[0].vendorName, receivedAt: new Date().toISOString(), prevQuoteId: receipts[0].quoteId, priorHandoffReceiptId: receipts[0].handoffReceiptId, changes: [{ name: 'finalAmount', previousValue: '180000.00', value: '171000.00' }, { name: 'leadTimeDays', previousValue: 14, value: 10 }], rehandoffDecision: null })
    const unlisted = selectionReason.includes('등록') ? receipts.splice(0, 1).map((r: any) => ({ rfqVendorId: r.rfqVendorId, vendorName: r.vendorName, reason: 'ERP_UNREGISTERED' })) : []
    sentToErp.set(`erp-${n}`, { draftId: `erp-${n}`, status, approvedBy: me.empNo, approvedAt: selectedAt, firstExecutedAt: selectedAt, completedAt: status === 'DONE' ? selectedAt : null, receipts, excluded: [...unlisted, ...review.rows.filter((r: any) => r.inclusion !== 'INCLUDED').map((r: any) => ({ rfqVendorId: r.rfqVendorId, vendorName: r.vendorName, reason: 'NO_VALID_QUOTE' }))] })
    transfers.set(key, { draftId: `erp-${n}`, selectedAt, status })
    if (status !== 'DONE') notifyResult(n, 'HUMAN_REVIEW', 'ERP 전송 결과를 확인해 주세요.', { draftId: `erp-${n}` })
    return json(202, { data: transfers.get(key) })
  }

  // U-097, U-098, U-129, U-131, U-147. 이유에 '모름'을 쓴 선정은 두 번째로 다시 확인할 때 접수된 것으로 나옴
  const sent = url.pathname.match(/^\/api\/v1\/erp-transfers\/(erp-\d+)(\/reconcile|\/approve|\/receipts\/([^/]+)\/resolve)?$/)
  if (sent) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    await wait(300)
    const t = sentToErp.get(sent[1])
    if (!t) return fail('NOT_FOUND', '전송 묶음을 찾을 수 없습니다.')
    if (!sent[2] && req.method === 'GET') return json(200, { data: t })
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const hash = `hash-${t.draftId}-${t.versionNo ?? 1}`
    if (!sent[2]) {
      if (t.receipts.some((r: any) => r.status === 'UNKNOWN')) return fail('TRANSFER_IN_PROGRESS', '결과를 확인하지 못한 접수가 있습니다.')
      if (req.headers['if-match'] !== hash) return fail('VERSION_MISMATCH', 'If-Match 해시가 현재 판과 일치하지 않습니다.')
      const { excluded: out } = await readJson(req) as unknown as { excluded: { rfqVendorId: string; reason: string }[] }
      if (out.some((e) => !e.reason?.trim())) return fail('REASON_REQUIRED', '제외 사유가 필요합니다.')
      const left = [...t.receipts, ...(t.fresh ?? [])].filter((r: any) => !r.matched)
      const outs = new Map(out.map((e) => [e.rfqVendorId, e.reason]))
      t.targets = left.filter((r: any) => !outs.has(r.rfqVendorId)).map((r: any, i: number) => ({ rfqVendorId: r.rfqVendorId, vendorId: i, vendorName: r.vendorName, erpVendorCode: `V${i}`, quoteId: r.quoteId, finalAmount: '171000.00', deliveryDate: '2027-01-08', leadTimeDays: null, validUntil: '2027-02-28' }))
      t.excluded = [...t.excluded.filter((e: any) => e.reason === 'NO_VALID_QUOTE'), ...left.filter((r: any) => outs.has(r.rfqVendorId)).map((r: any) => ({ rfqVendorId: r.rfqVendorId, vendorName: r.vendorName, reason: outs.get(r.rfqVendorId) }))]
      Object.assign(t, { versionNo: (t.versionNo ?? 1) + 1, approvedAt: null }, t.targets.length ? { status: 'APPROVAL_WAIT' } : { status: 'DONE', completedAt: new Date().toISOString() })
      return json(200, { data: { draftId: t.draftId, versionNo: t.versionNo, payloadHash: `hash-${t.draftId}-${t.versionNo}`, targets: t.targets, excluded: t.excluded } })
    }
    if (!req.headers['idempotency-key']) return fail('VALIDATION_FAILED', 'Idempotency-Key가 필요합니다.')
    const now = new Date().toISOString()
    if (sent[2] === '/approve') {
      const key = String(req.headers['idempotency-key'])
      if (transfers.has(key)) return json(202, { data: transfers.get(key) })
      if (t.status !== 'APPROVAL_WAIT') return fail('ALREADY_COMPLETED', '이미 완료된 전송 묶음입니다.')
      const { approvedPayloadHash } = await readJson(req) as Record<string, string>
      if (approvedPayloadHash !== hash) return fail('VERSION_MISMATCH', '전송 묶음 버전 또는 해시가 일치하지 않습니다.')
      t.receipts.push(...(t.fresh ?? []).splice(0))
      for (const r of t.receipts) if (t.targets.some((x: any) => x.rfqVendorId === r.rfqVendorId)) Object.assign(r, { status: 'RECEIVED', receiptNo: '801798700', revision: 1, rejectReason: null, matched: true, lastCheckedAt: now })
      Object.assign(t, { status: 'DONE', approvedAt: now, completedAt: now, targets: [] })
      if (t.draftId.endsWith('9')) afterQuotes.delete(Number(t.draftId.slice(4, -1)))
      transfers.set(key, { draftId: t.draftId, selectedAt: now, status: t.status })
      return json(202, { data: transfers.get(key) })
    }
    if (sent[3]) {
      const r = t.receipts.find((x: any) => x.handoffReceiptId === sent[3])
      if (!r) return fail('NOT_FOUND', '접수 내역을 찾을 수 없습니다.')
      const { resolution, receiptNo, contentConfirmed, evidenceNote } = await readJson(req) as Record<string, string>
      if (r.status !== 'UNKNOWN') return fail('ALREADY_COMPLETED', '이미 확정된 접수 건입니다.')
      if (!evidenceNote || evidenceNote.trim().length < 10) return fail('EVIDENCE_REQUIRED', '수동 해소 근거는 10자 이상 입력해야 합니다.')
      const received = resolution === 'CONFIRMED_RECEIVED'
      if (received ? !receiptNo || !contentConfirmed : receiptNo != null || contentConfirmed != null) return fail('VALIDATION_FAILED', '입력값을 확인해 주세요.')
      Object.assign(r, received ? { status: 'RECEIVED', receiptNo, matched: true } : { status: 'FAILED', rejectReason: 'MANUAL_CONFIRMED_NOT_RECEIVED' })
      Object.assign(t, received ? { status: 'DONE', completedAt: now } : { status: 'CORRECTION_WAIT' })
      return json(200, { data: { draftId: t.draftId, handoffReceiptId: r.handoffReceiptId, receiptStatus: r.status, receiptNo: r.receiptNo, erpRevision: null, matched: r.matched, draftStatus: t.status, erpLookupStatus: 'NOT_FOUND', resolvedBy: me.empNo, resolvedAt: now } })
    }
    t.checks = (t.checks ?? 0) + 1
    for (const r of t.receipts) if (r.status === 'UNKNOWN') Object.assign(r, { lastCheckedAt: now }, t.checks > 1 && { status: 'RECEIVED', receiptNo: '801798599', revision: 1, matched: true })
    if (t.receipts.every((r: any) => r.matched)) Object.assign(t, { status: 'DONE', completedAt: t.completedAt ?? now })
    return json(200, { data: { status: t.status, receipts: t.receipts } })
  }

  // U-130. 이유에 '등록'을 쓴 선정은 첫 업체가 거래처가 아니라서 빠진 것으로 나옴. 첫 요청은 아직 등록 전으로 답함
  const adding = req.method === 'POST' && url.pathname.match(/^\/api\/v1\/purchase-request-lines\/line-(\d+)\/erp-transfer-drafts$/)
  if (adding) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 할 수 있습니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    await wait(300)
    const key = String(req.headers['idempotency-key'] ?? '')
    if (!key) return fail('VALIDATION_FAILED', 'Idempotency-Key가 필요합니다.')
    if (transfers.has(key)) return json(200, { data: transfers.get(key) })
    const first = sentToErp.get(`erp-${adding[1]}`)
    const { rfqVendorIds } = await readJson(req) as unknown as { rfqVendorIds: string[] }
    const v = first?.excluded.find((e: any) => e.rfqVendorId === rfqVendorIds[0])
    if (!v) return fail('NOT_FOUND', '이 품목행의 견적요청 업체를 찾을 수 없습니다.')
    if (!first.asked) { first.asked = true; return fail('VENDOR_NOT_REGISTERED', 'ERP에 등록되지 않은 거래처입니다.') }
    const draftId = `erp-${adding[1]}9`
    const target = { rfqVendorId: v.rfqVendorId, vendorId: 0, vendorName: v.vendorName, erpVendorCode: 'V0', quoteId: 'q-new', finalAmount: '171000.00', deliveryDate: '2027-01-08', leadTimeDays: null, validUntil: '2027-02-28' }
    sentToErp.set(draftId, { draftId, status: 'APPROVAL_WAIT', approvedAt: null, completedAt: null, receipts: [], excluded: [], fresh: [{ handoffReceiptId: `hr-${adding[1]}-9`, rfqVendorId: v.rfqVendorId, vendorName: v.vendorName, quoteId: 'q-new' }], targets: [target] })
    transfers.set(key, { draftId, versionNo: 1, payloadHash: `hash-${draftId}-1`, targets: [target], excluded: [] })
    return json(200, { data: transfers.get(key) })
  }

  // U-065, U-066. 이유에 '회신'을 쓴 선정은 전송이 끝난 뒤 첫 업체가 새 견적을 보낸 것으로 나옴
  const after = url.pathname.match(/^\/api\/v1\/(?:purchase-request-lines\/line-(\d+)\/post-handoff-quotes|quotes\/after-(\d+)\/rehandoff-decision)$/)
  if (after) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    await wait(300)
    const n = Number(after[1] ?? after[2])
    const quote = afterQuotes.get(n)
    if (after[1]) return json(200, { data: quote ? [quote] : [] })
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const key = String(req.headers['idempotency-key'] ?? '')
    if (!key) return fail('VALIDATION_FAILED', 'Idempotency-Key가 필요합니다.')
    if (transfers.has(key)) return json(200, { data: transfers.get(key) })
    const { decision, reason } = await readJson(req) as Record<string, string>
    if (!reason?.trim()) return fail('REASON_REQUIRED', '사유를 입력해 주세요.')
    if (!quote || quote.rehandoffDecision === 'REAPPLY') return fail('NOT_POST_HANDOFF', 'ERP 전송이 끝난 뒤 온 견적이 아닙니다.')
    if (reason.includes('확인 전')) return fail('NO_VALID_QUOTE', '확인이 끝난 최신 유효 견적만 재반영할 수 있습니다.')
    quote.rehandoffDecision = decision
    const draftId = decision === 'REAPPLY' ? `erp-${n}9` : null
    if (draftId) sentToErp.set(draftId, { draftId, status: 'APPROVAL_WAIT', approvedAt: null, completedAt: null, receipts: [], excluded: [], fresh: [{ handoffReceiptId: `hr-${n}-9`, rfqVendorId: quote.rfqVendorId, vendorName: quote.vendorName, quoteId: quote.quoteId }], targets: [{ rfqVendorId: quote.rfqVendorId, vendorId: 0, vendorName: quote.vendorName, erpVendorCode: 'V0', quoteId: quote.quoteId, finalAmount: '171000.00', deliveryDate: null, leadTimeDays: 10, validUntil: '2027-02-28' }] })
    transfers.set(key, { quoteId: quote.quoteId, rehandoffDecision: decision, draftId })
    return json(200, { data: transfers.get(key) })
  }

  // U-075, U-076, U-077, U-081, U-126, U-136
  const goal = url.pathname.match(/^\/api\/v1\/(?:purchase-request-lines\/line-(1025)\/negotiation-targets|rfq-vendors\/(rv-\d+)\/(negotiation-targets|negotiation-closure)|(?:negotiation-targets|draft-versions)\/nt-(rv-\d+)-(\d+)\/(approve|fallback-review\/acknowledge))$/)
  if (goal) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 할 수 있습니다.')
    if (req.method === 'POST' && req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    await wait(400)
    propose()
    const { made } = rfqOf(1025)
    const stateOf = (rv: string) => made.get(Number(rv.slice(3)))
    const body = req.method === 'POST' ? await readJson(req) as Record<string, any> : {}
    if (goal[1]) {
      const key = String(req.headers['idempotency-key'] ?? '')
      if (key !== proposing.key) {
        if (comparisons.get(1025)?.at(-1)?.quoteComparisonId !== body.quoteComparisonId) return fail('REVIEW_VERSION_STALE', '최신 비교표가 아닙니다. 비교표를 다시 확인해 주세요.')
        if (body.rfqVendorIds.some((rv: string) => stateOf(rv) !== 'QUOTED' && stateOf(rv) !== 'NEGOTIATING')) return fail('NO_VALID_QUOTE', '최신 유효 견적이 없는 업체가 있습니다.')
        for (const rv of body.rfqVendorIds) {
          made.set(Number(rv.slice(3)), 'NEGOTIATING')
          addGoal(rv, { targetAmount: null, targetDeliveryDate: null, targetLeadDays: null, proposed: {}, edited: null, basis: [], isFallbackModel: false })
        }
        proposing.key = key
        proposing.taskRunId = randomUUID()
        proposing.readyAt = Date.now() + 4000
        proposing.ids = body.rfqVendorIds
      }
      return json(202, { data: { taskRunId: proposing.taskRunId } })
    }
    const rv = (goal[2] ?? goal[4])!
    if (!stateOf(rv)) return fail('NOT_FOUND', '대상을 찾을 수 없습니다.')
    if (req.method === 'GET') return json(200, { data: { rfqVendorId: rv, vendorName: vendorNames[Number(rv.slice(3))], versions: goals.get(rv) ?? [] } })
    if (goal[3] === 'negotiation-closure') {
      if (!body.endReason?.trim()) return fail('REASON_REQUIRED', '협상을 끝내는 사유를 입력해 주세요.')
      made.set(Number(rv.slice(3)), 'QUOTED')
      for (const g of goals.get(rv) ?? []) if (g.status !== 'DONE' && g.status !== 'SUPERSEDED') g.status = 'CLOSED'
      return json(200, { data: { rfqVendorId: rv, negoClosedAt: new Date().toISOString(), negoClosedBy: me.empNo } })
    }
    const now = goals.get(rv)![0]!
    if (stateOf(rv) !== 'NEGOTIATING' || now.draftVersionId !== (body.baseDraftVersionId ?? `nt-${rv}-${goal[5]}`)) return fail('SUPERSEDED', '목표가 바뀌었거나 협상이 끝났습니다. 다시 확인해 주세요.')
    if (goal[3]) {
      const { targetAmount, targetDeliveryDate, targetLeadDays } = body
      const fresh = { ...(targetAmount && { targetAmount: `${targetAmount}.00` }), ...(targetDeliveryDate && { targetDeliveryDate }), ...(targetLeadDays && { targetLeadDays }) }
      return json(200, { data: addGoal(rv, { ...fresh, edited: { ...now.edited, ...fresh, editedBy: me.empNo } }) })
    }
    if (goal[6] === 'approve') {
      if (now.missingInputs.length) return fail('VALIDATION_FAILED', '목표 금액과 납기를 입력해 주세요.')
      if (now.isFallbackModel && !now.fallbackAckAt) return fail('FALLBACK_ACK_REQUIRED', '대체 모델이 제안한 목표입니다. 먼저 재확인해 주세요.')
      Object.assign(now, { status: 'DONE', approvedBy: me.empNo, approvedAt: new Date().toISOString() })
      return json(200, { data: { draftVersionId: now.draftVersionId, approvalId: randomUUID(), decision: 'APPROVED', decidedAt: now.approvedAt } })
    }
    now.fallbackAckAt = new Date().toISOString()
    return json(200, { data: { draftVersionId: now.draftVersionId, fallbackAckBy: me.empNo, fallbackAckAt: now.fallbackAckAt } })
  }

  // U-078, 협상 메일의 U-052, U-053, U-054, U-055
  const negoMail = url.pathname.match(/^\/api\/v1\/(?:negotiation-targets\/nt-(rv-\d+)-(\d+)\/drafts|mail-drafts\/nm-(rv-\d+)-\d+(\/approve|\/reject)?)$/)
  if (negoMail) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 할 수 있습니다.')
    if (req.method !== 'GET' && req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    await wait(400)
    const rv = (negoMail[1] ?? negoMail[3])!
    const m = negoWritten(rv)
    if (negoMail[1]) {
      const key = String(req.headers['idempotency-key'] ?? '')
      if (m?.key === key) return json(202, { data: { draftId: m.draftId, taskRunId: m.taskRunId } })
      const target = goals.get(rv)?.[0]
      if (target?.versionNo !== Number(negoMail[2]) || target.status !== 'DONE') return fail('TARGET_NOT_APPROVED', '승인된 최신 협상 목표가 아닙니다.')
      const tried = (m?.tried ?? 0) + 1
      const next = { draftId: `nm-${rv}-${tried}`, taskRunId: randomUUID(), key, readyAt: Date.now() + 3000, versionNo: 0, status: 'WRITING', tried }
      negoMails.set(rv, next)
      return json(202, { data: { draftId: next.draftId, taskRunId: next.taskRunId } })
    }
    if (!m) return fail('NOT_FOUND', '메일 초안을 찾을 수 없습니다.')
    const hash = m.versionNo ? `hash-${m.draftId}-${m.versionNo}` : null
    if (negoMail[4] === '/reject') {
      if (!((await readJson(req)) as { reason?: string }).reason?.trim()) return fail('REASON_REQUIRED', '사유를 입력해 주세요.')
      if (m.status !== 'APPROVAL_WAIT') return fail('ALREADY_SENT', '이미 발송을 시작한 메일입니다. 발송 결과를 확인해 주세요.')
      Object.assign(m, { status: 'WRITING', rejected: hash })
      return json(200, { data: { approvalId: randomUUID(), decision: 'REJECTED' } })
    }
    if (req.method === 'PATCH') {
      const text = await readJson(req) as NegoMail['text']
      if (req.headers['if-match'] !== hash) return fail('VERSION_MISMATCH', '초안이 바뀌었습니다. 다시 확인해 주세요.')
      Object.assign(m, { status: 'APPROVAL_WAIT', versionNo: m.versionNo + 1, text: { ...m.text, ...text } })
      return json(200, { data: { draftId: m.draftId, versionNo: m.versionNo, payloadHash: `hash-${m.draftId}-${m.versionNo}` } })
    }
    if (negoMail[4]) {
      if (m.status !== 'APPROVAL_WAIT') return fail('ALREADY_SENT', '이미 보냈거나 발송 결과를 확인하고 있는 메일입니다.')
      m.status = 'DONE'
      return json(202, { data: { approvalId: randomUUID(), executionId: randomUUID(), status: 'SUCCEEDED' } })
    }
    const vendorId = Number(rv.slice(3))
    return json(200, { data: { draftId: m.draftId, draftVersionId: `nmv-${rv}`, kind: 'NEGOTIATION_MAIL', rfqVendorId: rv, versionNo: m.versionNo, payloadHash: hash, to: m.versionNo ? [`sales${vendorId}@example.com`] : [], subject: m.versionNo ? '[협상 요청] 육각볼트 M8 100개' : '', body: m.versionNo ? `${vendorNames[vendorId]} 담당자님, 안녕하세요.\n\n보내 주신 견적을 확인했습니다. 납기와 금액을 조정할 수 있는지 회신 부탁드립니다.` : '', ...m.text, recipientCheck: 'MATCHED', attachments: [], status: m.status, holdReason: null, needsReapproval: false, priceCutRequested: false, approvals: m.rejected ? [{ approvalId: `na-${m.draftId}`, decision: 'REJECTED', approvedPayloadHash: m.rejected }] : [], changesFromLastApproved: null, legalReview: null, isFallbackModel: false, fallbackAckAt: null, quotaRemaining: { REMINDER: 3, REINQUIRY: 3, NEGOTIATION: 3 } } })
  }

  // U-128
  const settling = req.method === 'PUT' && url.pathname.match(/^\/api\/v1\/rfq-vendors\/([^/]+)\/latest-quote$/)?.[1]
  if (settling) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const { quoteId } = await readJson(req) as { quoteId: string }
    await wait(400)
    const q = quotes.get(quoteId)
    if (!q || settling !== 'rv-5') return fail('NOT_FOUND', '견적을 찾을 수 없습니다.')
    if (![...quotes.values()].some((x) => x.status === 'VERSION_CONFIRM_WAIT')) return q.isLatest ? json(200, { data: { rfqVendorId: settling, latestQuoteId: quoteId, status: q.status } }) : fail('VALIDATION_FAILED', '최신 견적 확정이 필요한 업체가 아닙니다.')
    for (const x of quotes.values()) if (x !== q && x.status !== 'REVIEWING') Object.assign(x, { status: 'SUPERSEDED', isLatest: false })
    Object.assign(q, { status: (q.missingFields as string[] | null)?.length ? 'INCOMPLETE' : 'VALID', isLatest: true })
    return json(200, { data: { rfqVendorId: settling, latestQuoteId: quoteId, status: q.status } })
  }

  // U-064. 늦게 온 q-1만 정할 수 있음. 넣기로 하면 더 뒤에 온 견적이 없을 때만 최신이 됨
  const late = req.method === 'POST' && url.pathname.match(/^\/api\/v1\/quotes\/([^/]+)\/late-decision$/)?.[1]
  if (late) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const { decision, reason } = await readJson(req) as { decision: string; reason?: string }
    await wait(400)
    const q = quotes.get(late)
    if (!q) return fail('NOT_FOUND', '견적을 찾을 수 없습니다.')
    if (!reason?.trim()) return fail('REASON_REQUIRED', '사유를 입력해 주세요.')
    if (late !== 'q-1') return fail('NOT_LATE', '회신 기한 안에 도착한 견적입니다.')
    const newer = [...quotes.values()].some((x) => x !== q && x.isLatest)
    if (decision === 'DECLINED') q.isLatest = false
    else if (q.status === 'VALID') Object.assign(q, newer ? { status: 'SUPERSEDED' } : { isLatest: true })
    return json(200, { data: { quoteId: late, lateDecision: decision, lateDecidedBy: me.empNo } })
  }

  // U-127. 값과 근거만 확인하고 형식은 숫자인지만 봄
  const fixing = url.pathname.match(/^\/api\/v1\/quotes\/([^/]+)\/fields$/)?.[1]
  if (req.method === 'PATCH' && fixing) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const { fields } = await readJson(req) as { fields: { name: string; status: string; value?: string | true; evidence?: string }[] }
    await wait(400)
    const q = quotes.get(fixing) as Record<string, any> | undefined
    if (!q) return fail('NOT_FOUND', '견적을 찾을 수 없습니다.')
    if (['SUPERSEDED', 'REVIEWING', 'EXTRACT_FAILED'].includes(q.status)) return fail('VALIDATION_FAILED', '값을 보완하거나 불일치로 표시할 수 없는 견적 상태입니다.')
    const digits = { finalAmount: 2, unitPrice: 2, quotedQty: 3, moq: 3, leadTimeDays: 0 } as Record<string, number>
    const values = new Map<string, unknown>()
    for (const f of fields) {
      if (!f.evidence || (f.status === 'BUYER_CONFIRMED' && !f.value)) return fail('EVIDENCE_REQUIRED', '확정 값과 근거가 모두 필요합니다.')
      const number = Number(String(f.value).replaceAll(',', ''))
      if (f.status === 'BUYER_CONFIRMED' && f.name in digits && !(number > 0)) return fail('VALIDATION_FAILED', f.name === 'finalAmount' ? '원화 최종 금액 형식이 올바르지 않습니다.' : '수량 형식이 올바르지 않습니다.')
      values.set(f.name, f.status === 'MISMATCH' ? null : f.name === 'leadTimeDays' ? number : f.name in digits ? number.toFixed(digits[f.name]) : f.value)
    }
    for (const { name, status, evidence } of fields) {
      q.fieldStatus = { ...q.fieldStatus, [name]: { status, evidence } }
      q.mismatches = [...q.mismatches.filter((m: { name: string }) => m.name !== name), ...(status === 'MISMATCH' ? [{ name, mailValue: null, mailLocation: null, pdfValue: null, pdfLocation: null }] : [])]
      if (name === 'itemMatch') q.itemMatch = { ...q.itemMatch, matched: status !== 'MISMATCH', status: status === 'MISMATCH' ? 'UNMATCHED' : status }
      else q[name] = values.get(name)
      if (status === 'BUYER_CONFIRMED' && name === 'deliveryDate') Object.assign(q, { leadTimeDays: null, leadTimeBasis: null, fieldStatus: { ...q.fieldStatus, leadTimeDays: { status: 'UNVERIFIED' }, leadTimeBasis: { status: 'UNVERIFIED' } } })
      if (status === 'BUYER_CONFIRMED' && ['leadTimeDays', 'leadTimeBasis'].includes(name) && q.leadTimeDays && q.deliveryDate) Object.assign(q, { deliveryDate: null, fieldStatus: { ...q.fieldStatus, deliveryDate: { status: 'UNVERIFIED' } } })
    }
    q.missingFields = [!q.itemMatch.matched && 'itemMatch', !q.quotedQty && 'quotedQty', !q.uom && 'uom', !q.finalAmount && 'finalAmount', !q.deliveryDate && !q.leadTimeDays && 'delivery', !q.deliveryDate && q.leadTimeDays && !q.leadTimeBasis && 'leadTimeBasis'].filter(Boolean)
    q.status = q.missingFields.length || Number(q.quotedQty) !== 100 || q.uom !== 'EA' ? 'INCOMPLETE' : 'VALID'
    const valid = q.status === 'VALID'
    notifyResult(q.rfqVendorId === 'rv-3' ? 1025 : 1002, valid ? 'REPLY_STATUS' : 'HUMAN_REVIEW', valid ? '견적 검증이 완료되었습니다.' : '견적을 확인해 주세요.', { quoteId: fixing })
    return json(200, { data: { quoteId: fixing, fieldStatus: q.fieldStatus, missingFields: q.missingFields, status: q.status } })
  }

  // U-070
  const quoteId = url.pathname.match(/^\/api\/v1\/quotes\/([^/]+)$/)?.[1]
  if (req.method === 'GET' && quoteId) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    await wait(300)
    return quotes.has(quoteId) ? json(200, { data: quotes.get(quoteId) }) : fail('NOT_FOUND', '견적을 찾을 수 없습니다.')
  }
  // U-059, U-060. PR-2026-1002의 다섯째 업체만 회신했음
  const reply = url.pathname.match(/^\/api\/v1\/(?:rfqs\/([^/]+)\/replies|received-messages\/([^/]+))$/)
  if (reply && req.method === 'GET') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    await wait(300)
    if (reply[1]) {
      const of = url.searchParams.get('rfqVendorId')
      const seen = (of === 'rv-5' && rfqs.get(1002)?.rfqId === reply[1]) || (of === 'rv-3' && rfqs.get(1025)?.rfqId === reply[1])
      return json(200, { data: seen ? received.filter((r) => r.processStatus === 'LINK_WAIT' ? candidatesOf(r).some((c) => c.rfqVendorId === of) : r.rfqVendorId === of).map(({ sender: _, subject: __, bodyText: ___, ...r }) => r) : [] })
    }
    const mail = received.find((r) => r.mailMessageId === reply[2])
    return mail ? json(200, { data: { ...mail, candidateBindings: candidatesOf(mail) } }) : fail('NOT_FOUND', '회신을 찾을 수 없습니다.')
  }

  // U-117, U-058. PR-2026-1022는 두 번째 확인에서 나간 것으로, PR-2026-1023은 첫 확인에서 나가지 않은 것으로 나옴
  const reconcile = url.pathname.match(/^\/api\/v1\/mail-sends\/([^/]+)\/reconcile$/)
  if (reconcile || url.pathname === '/api/v1/executions') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    await wait(300)
    if (!reconcile) return json(200, { data: [...sends.values()].filter((s) => s.targetId === url.searchParams.get('targetId')).reverse().slice(0, 1), meta: { nextCursor: null } })
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const send = [...sends.values()].find((s) => s.executionId === reconcile[1])
    if (!send) return fail('NOT_FOUND', '발송 이력을 찾을 수 없습니다.')
    const [n, vendorId] = send.draft.split('-').slice(1).map(Number) as [number, number]
    if (send.status === 'UNKNOWN') send.status = n === 1023 ? 'FAILED' : send.checks++ ? 'SUCCEEDED' : 'UNKNOWN'
    if (send.status !== 'STARTED') rfqOf(n).made.set(vendorId, sentState[send.status]!)
    return json(200, { data: { status: send.status, result: null, lastCheckedAt: new Date().toISOString() } })
  }

  const submit = url.pathname.match(/^\/api\/v1\/purchase-requests\/([^/]+)\/(submit|submission|cancel)$/)
  if (submit) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    const draft = [...drafts.values()].find((d) => d.purchaseRequestId === submit[1])
    if (!draft) return fail('NOT_FOUND', '구매요청을 찾을 수 없습니다.')
    if (submit[2] === 'submission') {
      if (!['SUBMITTING', 'RESULT_WAIT', 'CORRECTION_WAIT', 'REGISTERED', 'CANCELLED'].includes(draft.status)) return fail('NOT_FOUND', '제출한 구매요청이 없습니다.')
      const { status, purchaseRequestId, erpPrNo = null, rejectReason = null, rejectedLines = [] } = draft
      if (status === 'RESULT_WAIT') Object.assign(draft, { status: 'REGISTERED', erpPrNo: 'PR-2026-3001' }) // 다음 확인부터 등록됨
      return json(200, { data: { status, purchaseRequestId, erpPrNo, erpDocStatus: null, lines: [], rejectReason, rejectedLines, lastCheckedAt: new Date().toISOString() } })
    }
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    if (submit[2] === 'cancel') {
      await wait(500)
      const how = draft.cancel
      draft.cancel = undefined
      if (how === '취소 오류') return fail('ERP_UNAVAILABLE', '잠시 뒤 다시 시도해 주세요.')
      if (how === '이미 등록') { draft.status = 'REGISTERED'; draft.erpPrNo = 'PR-2026-3001' }
      if (how === '취소 지연') draft.status = 'RESULT_WAIT'
      if (draft.status === 'REGISTERED') return fail('ALREADY_REGISTERED', '이미 등록된 구매요청입니다.')
      if (draft.status === 'RESULT_WAIT') return json(200, { data: { status: 'RESULT_WAIT', executionId: randomUUID() } })
      draft.status = 'CANCELLED'
      return how === '취소 유실' ? res.destroy() : json(200, { data: { status: 'CANCELLED' } })
    }
    const { confirmedVersionNo } = await readJson(req) as { confirmedVersionNo: number }
    await wait(500)
    if (draft.key !== req.headers['idempotency-key']) {
      if (draft.status === 'REGISTERED') return fail('ALREADY_REGISTERED', '이미 등록된 구매요청입니다.')
      if (draft.submit === '등록 차단') return fail('ERP_FORBIDDEN', 'ERP 쓰기 권한이 없습니다.')
      if (draft.submit === '등록 누락') return json(422, { error: { code: 'MISSING_REQUIRED', message: '품목행의 필수 등록 정보를 확인해 주세요.', details: draft.lines.map((l) => ({ field: 'specs', lineId: l.purchaseRequestLineId })), traceId: 'mock' } })
      if (draft.conflict) { draft.versionNo += 1; draft.conflict = false }
      if (confirmedVersionNo !== draft.versionNo || !['CONFIRM_WAIT', 'CORRECTION_WAIT'].includes(draft.status)) return fail('VERSION_MISMATCH', '최신 구매요청 초안을 다시 확인해 주세요.')
      draft.key = String(req.headers['idempotency-key'])
      const how = draft.submit
      draft.submit = undefined
      draft.status = how === '등록 지연' ? 'RESULT_WAIT' : how === '등록 거절' || how === '등록 금지' ? 'CORRECTION_WAIT' : 'REGISTERED'
      if (draft.status === 'REGISTERED') draft.erpPrNo = 'PR-2026-3001'
      if (how === '등록 금지') draft.rejectReason = 'ERP 등록 권한이 없습니다.'
      if (how === '등록 거절') {
        draft.rejectReason = 'ERP가 응답하지 않아 처리하지 않았습니다.'
        draft.rejectedLines = [{ purchaseRequestLineId: draft.lines[0].purchaseRequestLineId, reason: '사용이 중지된 품목코드' }]
      }
      if (how === '응답 유실') return res.destroy()
      if (how === '등록 금지') return fail('ERP_FORBIDDEN', 'ERP 등록 권한이 없습니다.')
    }
    return json(202, { data: { executionId: randomUUID(), status: 'STARTED' } })
  }

  const pr = url.pathname.match(/^\/api\/v1\/purchase-requests\/([^/]+)\/(?:draft|lines\/([^/]+?)(\/item-selection)?)$/)
  if (pr) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    const draft = [...drafts.values()].find((d) => d.purchaseRequestId === pr[1])
    if (!draft) return fail('NOT_FOUND', '구매요청을 찾을 수 없습니다.')
    if (req.method === 'GET' && !pr[2]) {
      if (draft.broken) { draft.broken = false; return fail('ERP_UNAVAILABLE', '잠시 뒤 다시 시도해 주세요.') }
      return json(200, { data: draft.stale ? { ...draft, versionNo: draft.versionNo - draft.stale--, lines: [] } : draft })
    }
    const line = draft.lines.find((l) => l.purchaseRequestLineId === pr[2])
    if (!(pr[3] ? ['POST'] : ['PATCH', 'DELETE']).includes(req.method!) || !line) return fail('NOT_FOUND', '품목을 찾을 수 없습니다.')
    if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
    const { itemCode, unregistered, candidatesChecked, manualConversion: manual, ...change } = req.method === 'DELETE' ? {} as never : await readJson(req) as { itemCode?: string; unregistered?: true; candidatesChecked?: boolean; manualConversion?: { quantityPerUnit: string; unit: string } } & Partial<Line>
    await wait(300)
    if (draft.conflict) { draft.versionNo += 1; draft.conflict = false }
    if (['SUBMITTING', 'RESULT_WAIT', 'REGISTERED', 'CANCELLED'].includes(draft.status)) return fail('DRAFT_NOT_EDITABLE', '지금은 고칠 수 없는 구매요청입니다.')
    if (req.headers['if-match'] !== String(draft.versionNo)) return fail('VERSION_MISMATCH', '초안이 바뀌었습니다.')
    if (req.method === 'DELETE' && draft.lines.length === 1) return fail('LAST_LINE', '마지막 품목은 지울 수 없습니다. 초안을 취소해 주세요.')
    if (draft.edit === '저장 오류') { draft.edit = undefined; return fail('ERP_UNAVAILABLE', '잠시 뒤 다시 시도해 주세요.') }
    if (draft.edit === '저장 없음') { draft.edit = undefined; return fail('NOT_FOUND', '품목을 찾을 수 없습니다.') }
    if (pr[3] && (!itemCode === !unregistered || (candidatesChecked !== undefined && !unregistered))) return fail('VALIDATION_FAILED', '품목코드와 미등록 중 하나만 보내 주세요.')
    // 가짜 품목의 주문 단위는 모두 EA임
    if (manual && (unregistered || line.requestedUom === 'EA' || manual.unit !== 'EA' || !/^\d+\.\d{3}$/.test(manual.quantityPerUnit) || !Number(manual.quantityPerUnit))) return fail('VALIDATION_FAILED', '포장당 수량과 단위를 확인해 주세요.')
    if (unregistered && !candidatesChecked && draft.similar) return fail('ITEM_AMBIGUOUS', 'ERP에 비슷한 품목이 있습니다. 품목을 다시 선택해 주세요.')
    draft.versionNo += 1
    const settle = () => { draft.status = draft.lines.every((l) => l.erpItemCode && l.lineStatus !== 'QTY_HOLD' && !l.missingFields.length && !l.needsReconfirm.length) ? 'CONFIRM_WAIT' : 'ANSWER_WAIT' }
    if (!pr[3]) {
      if (req.method === 'DELETE') draft.lines = draft.lines.filter((l) => l !== line)
      else {
        const recount = 'requestedQty' in change || 'requestedUom' in change
        Object.assign(line, change, { missingFields: line.missingFields.filter((f) => !(f in change)), needsReconfirm: line.needsReconfirm.filter((f) => !(f in change)) })
        // 품목을 다시 골라야 새 수량으로 환산함
        if (recount && line.erpItemCode) Object.assign(line, { lineStatus: 'NEEDS_ANSWER', holdReason: undefined, erpQty: null, erpUom: null, conversionEvidence: undefined, needsReconfirm: [...line.needsReconfirm.filter((f) => f !== 'erpItemCode'), 'erpItemCode'] })
      }
      settle()
      if (draft.edit === '저장 유실') { draft.edit = undefined; return res.destroy() }
      return json(200, { data: { purchaseRequestId: draft.purchaseRequestId, versionNo: draft.versionNo, ...(req.method === 'PATCH' && { line, needsReconfirm: line.needsReconfirm }) } })
    }
    line.needsReconfirm = line.needsReconfirm.filter((f) => f !== 'erpItemCode')
    // 단위가 EA가 아니면 포장당 수량을 받아야 환산함. 주문 수량은 정수만 받음
    const total = Number(line.requestedQty) * Number(manual?.quantityPerUnit ?? 1)
    const holdReason = unregistered ? undefined : line.requestedUom !== 'EA' && !manual ? 'CONVERSION_UNKNOWN' : Number.isInteger(total) ? undefined : 'INEXACT_CONVERSION'
    const converted = !unregistered && !holdReason
    Object.assign(line, {
      erpItemCode: itemCode ?? null, holdReason, lineStatus: unregistered ? 'ITEM_UNREGISTERED' : holdReason ? 'QTY_HOLD' : line.missingFields.length || line.needsReconfirm.length ? 'NEEDS_ANSWER' : 'READY',
      erpQty: converted ? total.toFixed(3) : undefined, erpUom: converted ? 'EA' : undefined,
      conversionEvidence: converted ? { kind: manual ? 'REQUESTER_ANSWER' : 'ERP_PACK', itemCode, fromUnit: line.requestedUom, toUnit: 'EA', conversionFactor: manual?.quantityPerUnit ?? '1.000' } : undefined,
    })
    settle()
    const { erpItemCode, lineStatus, erpQty, erpUom, conversionEvidence } = line
    return json(200, { data: { versionNo: draft.versionNo, line: { erpItemCode, lineStatus, erpQty, erpUom, conversionEvidence, holdReason } } })
  }

  const alert = url.pathname.match(/^\/api\/v1\/notifications(?:\/(stream)|\/([^/]+)\/read)?$/)
  if (alert) {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    if (alert[2]) {
      if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다.')
      const found = alerts.find((a) => a.notificationId === alert[2])
      if (req.method !== 'POST' || !found) return fail('NOT_FOUND', '알림을 찾을 수 없습니다.')
      found.readAt ??= new Date().toISOString()
      return json(200, { data: { readAt: found.readAt } })
    }
    if (alertMode === 'error') return fail('ERP_UNAVAILABLE', '알림을 불러오지 못했습니다.')
    if (alert[1]) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' })
      res.write(': 연결됨\n\n')
      streams.add(res)
      return res.on('close', () => streams.delete(res))
    }
    const found = url.searchParams.get('unreadOnly') === 'true' ? alerts.filter((a) => !a.readAt) : alerts
    const from = Math.max(0, found.findIndex((a) => a.notificationId === url.searchParams.get('cursor')) + 1)
    const page = found.slice(from, from + 20)
    return json(200, { data: page, meta: { nextCursor: from + 20 < found.length ? page.at(-1)!.notificationId : null, partial: alertMode === 'partial', failedSources: [] } })
  }

  if (url.pathname === '/api/v1/purchase-requests' && req.method === 'GET') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    await wait(200)
    const prNo = url.searchParams.get('prNo')
    const n = Number(prNo?.slice(-4)) - 1000 // 대화 목록의 순번
    if (n === 4) return fail('ERP_UNAVAILABLE', '구매요청을 불러오지 못했습니다.')
    const known = registered.find((r) => r.erpPrNo === prNo)
    if (!known && !(n >= 0 && n < 25)) return json(200, { data: [], meta: { nextCursor: null, partial: false } })
    if (n === 22) { // 처음은 읽히고, 2초 뒤의 다음 조회는 실패하고, 그다음은 다시 읽힘
      if (Date.now() - (stageRead ?? Infinity) > 2000) { stageRead = undefined; return fail('ERP_UNAVAILABLE', '구매요청을 불러오지 못했습니다.') }
      stageRead = Date.now()
    }
    if (handedOver.has(String(n + 1000))) return json(200, { data: [], meta: { nextCursor: null, partial: false } }) // 볼 수 없는 구매요청은 오류가 아니라 빈 목록으로 옴
    const stage = [null, 'RECOMMEND', 'RFQ', 'REPLY', 'COMPARE', 'ERP_TRANSFER'][Math.floor(n / 3) % 6]
    const purchaseRequestId = known?.purchaseRequestId ?? [...listed].find(([, number]) => number === n)?.[0] ?? randomUUID()
    if (!known) listed.set(purchaseRequestId, n)
    if (!known && heldAt.has(n + 1000) && !holdRecords.has(purchaseRequestId)) {
      recordHold(purchaseRequestId, `line-${n + 1000}`, 'HOLD', '예산 확인', new Date(heldAt.get(n + 1000)!).toISOString())
    }
    const onHold = known ? known.lines.some((l) => heldLine(purchaseRequestId, l.purchaseRequestLineId)) : heldAt.has(n + 1000)
    return json(200, { data: [{ purchaseRequestId, erpPrNo: prNo, status: n === 1 ? 'DELETED' : 'REGISTERED', registeredAt: '2026-12-20T01:00:00Z', itemNames: [], lineCount: 1, stage, onHold, ...(n === 1 && { deletedAt: closed.get(1001)!.closedAt }), asOf: new Date().toISOString() }], meta: { nextCursor: null, partial: false } })
  }

  if (/^\/api\/v1\/purchase-requests\/[^/]+\/audit-trail$/.test(url.pathname) && req.method === 'GET') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    await wait(200)
    const work = (day: number, kind: string, actorKind: string, actor: string, targetType: string, more = {}) => ({ createdAt: `2026-12-${day}T02:00:00Z`, purchaseRequestLineId: url.searchParams.get('purchaseRequestLineId'), kind, actorKind, actor, targetType, targetId: randomUUID(), ...more })
    const older = url.searchParams.has('cursor')
    const requestId = url.pathname.split('/')[4]
    const lineId = url.searchParams.get('purchaseRequestLineId')
    const records = (holdRecords.get(requestId) ?? []).filter((r) => !lineId || !r.purchaseRequestLineId || r.purchaseRequestLineId === lineId)
      .map((r) => ({ ...r, actorKind: 'USER', actor: me.empNo, targetType: r.purchaseRequestLineId ? 'PURCHASE_REQUEST_LINE' : 'PURCHASE_REQUEST', targetId: r.purchaseRequestLineId ?? requestId }))
    if (!lineId) return json(200, { data: records, meta: { nextCursor: null } })
    return json(200, {
      data: older
        ? [work(21, 'MAIL_SENT', 'TOOL', 'mail.send', 'MAIL_MESSAGE', { detail: { draft_id: 'd-1002-5', version_no: 1 } }), work(21, 'APPROVED', 'USER', me.empNo, 'APPROVAL', { targetId: 'ap-1002-5', detail: { draft_version_id: 'dv-1002-5-1' } }), work(21, 'DRAFT_CREATED', 'AGENT', 'mail.draft.create', 'DRAFT_VERSION', { detail: { draft_id: 'd-1002-5', version_no: 1 } }), work(21, 'RFQ_TARGET_CONFIRMED', 'USER', me.empNo, 'PURCHASE_REQUEST_LINE', { detail: { vendor_ids: [1, 5] } }), work(20, 'PR_REGISTERED', 'USER', 'M20101', 'PURCHASE_REQUEST', { detail: { erp_pr_no: 'PR-2026-1002' } })]
        : [...records, work(24, 'HOLD', 'USER', me.empNo, 'PURCHASE_REQUEST_LINE', { detail: { reason: '예산 확인' } }), work(23, 'STATUS_CHANGED', 'USER', me.empNo, 'QUOTE', { targetId: 'q-1', fromStatus: 'INCOMPLETE', toStatus: 'VALID', detail: { action: 'FIELDS_UPDATED', fields: [{ name: 'finalAmount', status: 'BUYER_CONFIRMED' }] } }), work(22, 'REPLY_RECEIVED', 'EVENT_HANDLER', 'mail.collect', 'MAIL_MESSAGE', { targetId: 'm-3', detail: { vendor_id: 5, rfq_vendor_id: 'rv-5' } })],
      meta: { nextCursor: older ? null : '3' },
    })
  }

  const used = url.pathname.match(/^\/api\/v1\/purchase-requests\/([^/]+)\/usage$/)
  if (used && req.method === 'GET') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    await wait(200)
    const n = listed.get(used[1])
    if (n === undefined || !(me.roles as string[]).includes('BUYER')) return fail('NOT_FOUND', '구매요청을 찾을 수 없습니다.')
    const none = n % 5 === 0 // 추천이 시작되기 전
    const over = n % 5 === 1
    const unset = n % 5 === 3 // 한도를 정하지 않은 고객사
    const model = (modelId: string, callCount: number, inputTokens: number, outputTokens: number, costUsd: string, more = {}) => ({ modelId, callCount, inputTokens, outputTokens, costUsd, ...more })
    return json(200, { data: {
      perModel: none ? [] : [model('claude-haiku-5-5', 42, 118400, 9230, '0.1646'), model('claude-sonnet-5-6', over ? 60 : 18, 96100, 12050, '0.4691', over && { limitReachedAt: '2026-12-29T05:20:00Z' })],
      totalCostUsd: none ? '0' : '0.6337',
      limits: unset ? null : { perModel: { 'claude-haiku-5-5': { calls: 200, tokens: 600000, costUsd: '1.00' }, 'claude-sonnet-5-6': { calls: 60, tokens: 400000, costUsd: '2.00' } }, totalCostUsd: '3.00', recommendationTimeSec: 900, concurrentCalls: 3, maxInputTokensPerCall: 16000, metadataCalls: 3, maxMailSendsPerType: 3, maxModelRetries: 2 },
      metadataCalls: [{ purchaseRequestLineId: `line-${1000 + n}`, used: none ? 0 : over ? 3 : 1, limit: unset ? null : 3 }],
      stopped: over, ...(over && { stopReason: 'MODEL_CALL_LIMIT' }),
    } })
  }

  const detail = url.pathname.match(/^\/api\/v1\/(?:briefing|purchase-requests\/([^/]+))$/)
  if (detail && req.method === 'GET') {
    if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    if (!detail[1] && !(me.roles as string[]).includes('BUYER')) return fail('FORBIDDEN', '구매 담당자만 볼 수 있습니다.')
    await wait(200)
    const asOf = new Date().toISOString()
    if (detail[1]) {
      const n = Number(detail[1].match(/^pr-(\d+)$/)?.[1])
      if (n) return json(200, { data: { purchaseRequestId: detail[1], erpPrNo: `PR-2026-${n}`, status: 'REGISTERED', lines: [{ purchaseRequestLineId: `line-${n}`, lineNo: 1, erpItemCode: null, itemName: '육각볼트' }], asOf } })
      const found = registered.find((r) => r.purchaseRequestId === detail[1] && me.roles.length)
      const number = listed.get(detail[1])
      if (!found && number === undefined) return fail('NOT_FOUND', '구매요청을 찾을 수 없습니다.')
      const lines = linesOf(detail[1]).map((l) => ({ ...l, onHold: heldLine(detail[1], l.purchaseRequestLineId),
        ...(deletedTargets.has(l.purchaseRequestLineId) && { closedReason: 'LINE_DELETED', closedAt: asOf }) }))
      return json(200, { data: { purchaseRequestId: detail[1], erpPrNo: found?.erpPrNo ?? `PR-2026-${1000 + number!}`, status: number === 1 ? 'DELETED' : 'REGISTERED', lines, asOf } })
    }
    const mode = process.env.MOCK_BRIEFING
    if (mode === 'error') return fail('ERP_UNAVAILABLE', '잠시 뒤 다시 시도해 주세요.')
    const groups: Record<string, unknown[]> = { OVERDUE: [], DUE_TODAY: [], UPCOMING: [], NO_DUE: [] }
    for (const [group, type, i, hours, vendorName] of mode ? [] : tasks) {
      const r = registered[i]
      const onHold = !!r && r.lines.some((line, index) => (type === 'NEW_PR' || index === 0) && heldLine(r.purchaseRequestId, line.purchaseRequestLineId))
      groups[group].push({ type, purchaseRequestId: r?.purchaseRequestId ?? 'missing', ...(type !== 'NEW_PR' && { purchaseRequestLineId: r?.lines[0].purchaseRequestLineId ?? 'missing' }), ...(vendorName && { vendorId: '1', vendorName }), ...(hours !== undefined && { dueAt: new Date(Date.now() + hours * 3600_000).toISOString() }), nextAction: null, onHold })
    }
    return json(200, { data: { groups, asOf }, meta: { partial: mode === 'partial', failedSources: mode === 'partial' ? ['mail_message'] : [] } })
  }

  switch (`${req.method} ${url.pathname}`) {
    case 'GET /api/v1/auth/login': {
      const returnTo = url.searchParams.get('returnTo') ?? '/'
      if (!/^\/(?!\/)/.test(returnTo)) return fail('VALIDATION_FAILED', '돌아갈 화면의 주소가 올바르지 않습니다.')
      res.writeHead(302, { Location: returnTo, 'Set-Cookie': ['VENFIT_SESSION=mock; Path=/; HttpOnly; SameSite=Lax', 'XSRF-TOKEN=mock-csrf; Path=/; SameSite=Lax'] })
      return res.end()
    }
    case 'GET /api/v1/me':
      if (process.env.MOCK_ME_ERROR) return fail(process.env.MOCK_ME_ERROR, '가짜 오류입니다.')
      return loggedIn ? json(200, { data: me }) : fail('AUTH_REQUIRED', '로그인이 필요합니다.')
    case 'GET /api/v1/data/mirror/status': {
      if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
      if (!me.roles.length) return fail('FORBIDDEN', '접근 권한이 없습니다.')
      const none = process.env.MOCK_MIRROR === 'none'
      const failed = process.env.MOCK_MIRROR === 'failed'
      const store = (appliedVersion: number) => none ? { appliedVersion: null, appliedAt: null } : { appliedVersion, appliedAt: '2026-12-29T01:00:00Z' }
      return json(200, { data: { distributionVersion: none ? null : 12, dataAsOf: none ? null : '2026-12-28T21:00:00Z', lastSuccessAt: none ? null : '2026-12-29T01:00:00Z', lastAttemptAt: none ? null : '2026-12-29T02:00:00Z', stores: { aurora: store(12), neo4j: store(failed ? 11 : 12), elasticsearch: store(12) }, ...(failed && { lastError: 'neo4j 적용 실패', failedSide: 'LOCAL' }) } })
    }
    case 'POST /api/v1/auth/logout':
      if (!loggedIn) return fail('AUTH_REQUIRED', '로그인이 필요합니다.')
      if (req.headers['x-xsrf-token'] !== 'mock-csrf') return fail('FORBIDDEN', '요청을 확인하지 못했습니다. 화면을 새로 고친 뒤 다시 시도해 주세요.')
      res.writeHead(204, { 'Set-Cookie': ['VENFIT_SESSION=; Path=/; Max-Age=0', 'XSRF-TOKEN=; Path=/; Max-Age=0'] })
      return res.end()
    default:
      return fail('NOT_FOUND', '찾을 수 없습니다.')
  }
}).listen(Number(process.env.PORT ?? 8080), 'localhost')
