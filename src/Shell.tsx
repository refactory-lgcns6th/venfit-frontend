import { useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react'
import type { Me, Role } from './api'
import logo from './assets/logo.svg'
import { flowMode, MODES, savedMode } from './mode'

const ROLE: Record<Role, string> = { REQUESTER: '요청자', BUYER: '구매 담당', ADMIN: '관리자', OPERATOR: '운영자' }

function ModeSwitch() {
  const [mode, setMode] = useState(savedMode)
  return (
    <div className="mode" role="group" aria-label="화면 모드" style={{ '--i': MODES.findIndex((m) => m.value === mode) } as CSSProperties}>
      <span className="mode-thumb" aria-hidden="true" />
      {MODES.map((m) => (
        <button key={m.value} type="button" aria-pressed={mode === m.value} onClick={(e) => { if (m.value !== mode) { flowMode(m.value, e.currentTarget); setMode(m.value) } }}>{m.label}</button>
      ))}
    </div>
  )
}

type Props = { me: Me; onNewChat?: () => void; onLogout: () => void; error?: string; children: ReactNode }

export function Shell({ me, onNewChat, onLogout, error, children }: Props) {
  const open = (e: MouseEvent) => {
    if (!onNewChat || e.metaKey || e.ctrlKey || e.shiftKey) return // 새 탭으로 열기는 브라우저에 맡김
    e.preventDefault()
    onNewChat()
  }
  return (
    <div className="app">
      <nav className="side" aria-label="벤핏">
        <a className="brand" href="/" onClick={open} aria-label="벤핏 첫 화면으로"><img className="brand-icon" src={logo} alt="" />Ven:Fit</a>
        {onNewChat && <a className="new-btn" href="/" onClick={open}>새 대화</a>}
        <div className="side-scroll" />
        {error && <p role="alert" className="side-err">{error}</p>}
        <ModeSwitch />
        <div className="me">
          <span className="avatar" aria-hidden="true">{me.displayName.slice(-2)}</span>
          <div><b>{me.displayName}</b><span>{me.roles.map((r) => ROLE[r]).join(' · ')}</span></div>
          <button type="button" className="logout" onClick={onLogout}>로그아웃</button>
        </div>
      </nav>
      {children}
    </div>
  )
}
