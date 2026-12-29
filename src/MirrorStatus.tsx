import { useEffect, useState } from 'react'
import { api, type ApiError } from './api'
import { mirrorOf, type Mirror } from './mirror'

// U-100. 창을 오래 켜 두어도 옛 기준 시각이 남지 않게 10분마다 다시 읽음
export function MirrorStatus({ onSignedOut }: { onSignedOut: () => void }) {
  const [found, setFound] = useState<Mirror>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const stop = new AbortController()
    const read = () => api<Mirror>('GET', '/data/mirror/status', { signal: stop.signal }).then(
      (data) => { setFound(data); setFailed(false) },
      (e: ApiError) => {
        if (stop.signal.aborted) return
        if (e.code === 'AUTH_REQUIRED') return onSignedOut()
        setFailed(e.code !== 'FORBIDDEN') // 역할이 없는 사람에게는 보여 주지 않음
      },
    )
    void read()
    const timer = setInterval(read, 10 * 60_000)
    return () => { stop.abort(); clearInterval(timer) }
  }, [])

  if (failed) return <p className="side-note">업체 데이터 기준 시각을 확인하지 못했어요.</p>
  if (!found) return null
  const { title, warnings, rows } = mirrorOf(found)
  return (
    <details className="mirror">
      <summary>{title}{warnings.map((w) => <span key={w}>{w}</span>)}</summary>
      <dl>{rows.map(([name, text]) => <div key={name}><dt>{name}</dt><dd>{text}</dd></div>)}</dl>
    </details>
  )
}
