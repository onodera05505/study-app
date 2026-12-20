import { useEffect, useRef, useState } from 'react'
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { api, clearToken, getToken, getUserName } from './lib/api'
import { ensureGlossary } from './lib/glossary'
import { Login } from './pages/Login'
import { SsoCallback } from './pages/SsoCallback'
import { Home } from './pages/Home'
import { Topics } from './pages/Topics'
import { Roadmap } from './pages/Roadmap'
import { TopicDetail } from './pages/TopicDetail'
import { Practice } from './pages/Practice'
import { Exams } from './pages/Exams'
import { Session } from './pages/Session'
import { Result } from './pages/Result'
import { History } from './pages/History'
import { Feedback } from './pages/Feedback'
import { PmFields } from './pages/PmFields'
import { PmField } from './pages/PmField'
import { PmCase } from './pages/PmCase'
import { PmAttempts } from './pages/PmAttempts'
import { PmAttempt } from './pages/PmAttempt'
import { hasPmSection } from './lib/pmApi'
import { setLastPage } from './lib/lastPage'
import { withoutStorage } from './lib/storage'
import { CHECK_INTERVAL_MS, checkForUpdate, rememberBuild } from './lib/version'
import { exam } from './exam'

export function App() {
  const [authed, setAuthed] = useState(!!getToken())
  const [menuOpen, setMenuOpen] = useState(false)
  const [updateReady, setUpdateReady] = useState(false)
  const [portal, setPortal] = useState<string | null>(null)
  const navigate = useNavigate()
  const location = useLocation()

  const navRef = useRef<HTMLElement | null>(null)
  const [navScroll, setNavScroll] = useState(false)
  useEffect(() => {
    const el = navRef.current
    if (!el) return
    const check = () => setNavScroll(el.scrollWidth > el.clientWidth + 1)
    check()
    window.addEventListener('resize', check)
    return () => window.removeEventListener('resize', check)
  })

  const headerRef = useRef<HTMLElement | null>(null)
  const mainRef = useRef<HTMLElement | null>(null)
  const accountBtnRef = useRef<HTMLButtonElement | null>(null)
  const [headerCollapsed, setHeaderCollapsed] = useState(false)
  const [stacked, setStacked] = useState(false)
  const [outsideFocused, setOutsideFocused] = useState(false)
  const keepFull = menuOpen || outsideFocused
  const keepFullRef = useRef(keepFull)
  useEffect(() => {
    keepFullRef.current = keepFull
    if (keepFull) setHeaderCollapsed(false)
  }, [keepFull])
  const menuOpenRef = useRef(menuOpen)
  const focusOutsideTabs = () => {
    const active = document.activeElement
    return !!active && !!headerRef.current?.contains(active) && !navRef.current?.contains(active)
  }
  const menuWasOpen = useRef(menuOpen)
  useEffect(() => {
    menuOpenRef.current = menuOpen
    if (menuWasOpen.current && !menuOpen)
      setOutsideFocused(focusOutsideTabs() && document.activeElement !== accountBtnRef.current)
    menuWasOpen.current = menuOpen
  }, [menuOpen])
  const shrunk = stacked && headerCollapsed && !keepFull
  useEffect(() => {
    const header = headerRef.current
    const nav = navRef.current
    if (!header || !nav) return
    let isStacked = false
    const measure = () => {
      const lift = Math.max(0, Math.round(nav.getBoundingClientRect().top - header.getBoundingClientRect().top) - 4)
      isStacked = lift > 12
      header.style.setProperty('--header-lift', `${isStacked ? lift : 0}px`)
      setStacked(isStacked)
      if (!isStacked) setHeaderCollapsed(false)
    }
    measure()
    let lastY = window.scrollY
    let downFrom = lastY
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        const y = window.scrollY
        const stale = keepFullRef.current && !menuOpenRef.current && !focusOutsideTabs()
        if (stale) setOutsideFocused(false)
        if (y < 48 || y < lastY || (keepFullRef.current && !stale)) {
          setHeaderCollapsed(false)
          downFrom = y
        } else if (isStacked && y > downFrom + 6) {
          const active = document.activeElement
          if (active && header.contains(active) && !nav.contains(active))
            mainRef.current?.focus({ preventScroll: true })
          setHeaderCollapsed(true)
        }
        lastY = y
      })
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', measure)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', measure)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [authed, portal])

  useEffect(() => {
    api<{ sso: boolean; portal: string | null }>('/auth/config')
      .then((c) => setPortal(c.sso ? c.portal : null))
      .catch(() => setPortal(null))
  }, [])

  useEffect(() => {
    rememberBuild()
    const id = setInterval(() => {
      checkForUpdate().then((v) => v && setUpdateReady(true))
    }, CHECK_INTERVAL_MS)
    return () => clearInterval(id)
  }, [])
  const seenPath = useRef(location.pathname)
  useEffect(() => {
    if (location.pathname === seenPath.current) return
    seenPath.current = location.pathname
    checkForUpdate().then((v) => v && setUpdateReady(true))
  }, [location.pathname])

  useEffect(() => {
    if (location.pathname.startsWith('/feedback')) return
    withoutStorage(() => setLastPage({ path: location.pathname, label: pageLabel(location.pathname) }), null)
  }, [location.pathname])

  useEffect(() => {
    if (!menuOpen) return
    const close = () => setMenuOpen(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('click', close)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('click', close)
      document.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  const onCallback = location.pathname === '/sso/callback'
  useEffect(() => {
    if (authed && !onCallback) ensureGlossary()
  }, [authed, onCallback])

  useEffect(() => {
    const check = () => setAuthed(!!getToken())
    window.addEventListener('storage', check)
    const id = setInterval(check, 2000)
    return () => {
      window.removeEventListener('storage', check)
      clearInterval(id)
    }
  }, [])

  if (location.pathname === '/sso/callback') {
    return (
      <main>
        <SsoCallback onDone={() => { setAuthed(true); navigate('/', { replace: true }) }} />
      </main>
    )
  }

  if (!authed) {
    return (
      <main>
        <Login onDone={() => setAuthed(true)} />
      </main>
    )
  }

  return (
    <>
      {updateReady && (
        <div className="update-bar" role="status">
          <span>新しい版があります。</span>
          <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
            更新
          </button>
        </div>
      )}
      <header
        ref={headerRef}
        className={shrunk ? 'header header-collapsed' : 'header'}
        onFocus={(e) => setOutsideFocused(!navRef.current?.contains(e.target as Node))}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOutsideFocused(false)
        }}
      >
        <div className="header-inner">
          <span className="brand" inert={shrunk} aria-hidden={shrunk || undefined}>
            {exam.brand}
          </span>

          {portal && (
            <a className="portal-link" href={portal} inert={shrunk} aria-hidden={shrunk || undefined}>
              ← まなびば
            </a>
          )}

          <div
            className="account"
            inert={shrunk}
            aria-hidden={shrunk || undefined}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              ref={accountBtnRef}
              type="button"
              className="account-btn"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((v) => !v)}
            >
              {getUserName() ?? 'アカウント'}
            </button>
            {menuOpen && (
              <div className="account-menu" role="menu">
                <p className="account-name">
                  {getUserName() ?? 'ログイン中'} としてログイン中
                </p>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false)
                    clearToken()
                    setAuthed(false)
                    navigate('/')
                  }}
                >
                  ログアウト
                </button>
              </div>
            )}
          </div>

          <nav className={navScroll ? 'nav nav-scroll' : 'nav'} ref={navRef}>
            {exam.roadmap ? (
              <>
                <NavLink to="/topics">ロードマップ</NavLink>
                <NavLink to="/feedback">フィードバック</NavLink>
              </>
            ) : (
              <>
                <NavLink to="/" end>ホーム</NavLink>
                <NavLink to="/topics">学習</NavLink>
                <NavLink to="/practice">練習テスト</NavLink>
                <NavLink to="/exams">{exam.words.mock}</NavLink>
                {hasPmSection() && <NavLink to="/pm">午後</NavLink>}
                <NavLink to="/history">履歴</NavLink>
                <NavLink to="/feedback">フィードバック</NavLink>
              </>
            )}
          </nav>
        </div>
      </header>
      <main ref={mainRef} tabIndex={-1}>
        <Routes>
          <Route path="/" element={exam.roadmap ? <Navigate to="/topics" replace /> : <Home />} />
          <Route path="/topics" element={exam.roadmap ? <Roadmap /> : <Topics />} />
          <Route path="/topics/:id" element={<TopicDetail />} />
          <Route path="/practice" element={exam.roadmap ? <Navigate to="/topics" replace /> : <Practice />} />
          <Route path="/exams" element={exam.roadmap ? <Navigate to="/topics" replace /> : <Exams />} />
          <Route path="/sessions/:id" element={<Session />} />
          <Route path="/sessions/:id/result" element={<Result />} />
          <Route path="/history" element={exam.roadmap ? <Navigate to="/topics" replace /> : <History />} />
          <Route path="/feedback" element={<Feedback />} />
          {hasPmSection() && (
            <>
              <Route path="/pm" element={<PmFields />} />
              <Route path="/pm/fields/:code" element={<PmField />} />
              <Route path="/pm/cases/:id" element={<PmCase />} />
              <Route path="/pm/cases/:id/attempts" element={<PmAttempts />} />
              <Route path="/pm/attempts/:id" element={<PmAttempt />} />
            </>
          )}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  )
}

function pageLabel(path: string): string {
  if (path === '/') return 'ホーム'
  if (path.startsWith('/topics/')) return '学習の単位'
  if (path.startsWith('/topics')) return exam.roadmap ? 'ロードマップ' : '学習の一覧'
  if (path.startsWith('/practice')) return '練習テスト'
  if (path.startsWith('/exams')) return exam.words.mock
  if (path.startsWith('/sessions/') && path.endsWith('/result')) return 'テストの結果'
  if (path.startsWith('/sessions/')) return 'テスト中の問題'
  if (path.startsWith('/history')) return '履歴'
  if (path === '/pm') return '午後の分野の一覧'
  if (path.startsWith('/pm/fields/')) return '午後の分野'
  if (path.startsWith('/pm/cases/') && path.endsWith('/attempts')) return '過去の取り組み'
  if (path.startsWith('/pm/cases/')) return '事例'
  if (path.startsWith('/pm/attempts/')) return '取り組み'
  return path
}

