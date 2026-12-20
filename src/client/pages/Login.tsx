import { useEffect, useState } from 'react'
import { api, takeSessionExpired } from '../lib/api'
import { exam } from '../exam'
import { portal } from '../../shared/exam'

type AuthConfig = { sso: boolean; portal: string | null; app: string }

export function Login(_props: { onDone: () => void }) {
  const [expired] = useState(takeSessionExpired)
  const [cfg, setCfg] = useState<AuthConfig | null>(null)
  useEffect(() => {
    api<AuthConfig>('/auth/config').then(setCfg).catch(() => setCfg({ sso: false, portal: null, app: exam.key }))
  }, [])

  const base = ((cfg?.sso ? cfg.portal : null) ?? portal.url).replace(/\/$/, '')

  return (
    <div className="center">
      <h1>{exam.brand}</h1>
      <p className="lead">
        {exam.roadmapSpec?.loginLead ?? 'シラバスの論点を学ぶ順にたどり、過去問の出題頻度を重みの目安にしながら進める学習アプリです。'}
      </p>
      {expired && (
        <div className="notice">
          ログインの有効期限が切れました。もう一度ログインしてください。
        </div>
      )}
      {cfg === null && <p className="muted">読み込み中…</p>}
      {cfg !== null && (
        <div className="card">
          <p style={{ marginTop: 0 }}>ログインは「{portal.name}」でまとめて行います。1 つのアカウントで、権限のある学びをすべて開けます。</p>
          <a className="btn btn-primary btn-block" href={`${base}/sso/start?app=${encodeURIComponent(cfg.app)}`}>
            {portal.name}でログイン
          </a>
          <p className="muted small" style={{ marginTop: '0.8rem' }}>アカウントは管理者が作ります。パスワードを忘れたら管理者に再設定を頼んでください。</p>
        </div>
      )}
    </div>
  )
}
