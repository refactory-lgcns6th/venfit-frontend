import { whenOf } from './conversations.ts'

type Store = { appliedVersion: number | null; appliedAt: string | null }
// U-100. 업체 데이터를 한 번도 받지 않았으면 모두 null
export type Mirror = {
  dataAsOf: string | null
  lastSuccessAt: string | null
  lastAttemptAt: string | null
  stores: { aurora: Store; neo4j: Store; elasticsearch: Store }
  lastError?: string
  failedSide?: 'CENTRAL' | 'LOCAL'
}

const FAILED = { CENTRAL: '중앙 서버에서 새 데이터를 받지 못했어요.', LOCAL: '새 데이터를 사내에 반영하지 못했어요.' }

export function mirrorOf(m: Mirror, now = new Date()) {
  const { aurora, neo4j, elasticsearch } = m.stores
  const stores = [['업체 정보', aurora], ['제품 관계', neo4j], ['업체 검색', elasticsearch]] as const
  const other = stores.filter(([, s]) => s.appliedVersion !== aurora.appliedVersion).map(([name]) => name)
  const at = (iso: string | null, none: string) => iso ? whenOf(iso, now) : none
  return {
    title: m.dataAsOf ? `업체 데이터 ${whenOf(m.dataAsOf, now)} 기준` : '아직 받은 업체 데이터가 없어요',
    // lastError는 내부 오류 글이라 보여 주지 않음
    warnings: [
      (m.failedSide || m.lastError) && (FAILED[m.failedSide!] ?? '새 데이터를 받지 못했어요.'),
      other.length && `${other.join(', ')} 데이터는 업체 정보와 버전이 달라요.`,
    ].filter((w): w is string => !!w),
    rows: [
      ['마지막 성공', at(m.lastSuccessAt, '없음')],
      ['마지막 시도', at(m.lastAttemptAt, '없음')],
      ...stores.map(([name, s]) => [name, s.appliedVersion === null ? '없음' : [`버전 ${s.appliedVersion}`, s.appliedAt && whenOf(s.appliedAt, now)].filter(Boolean).join(' · ')]),
    ],
  }
}
