import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { api, clearToken, getToken, setToken } from '../lib/api'
import { withoutStorage } from '../lib/storage'
import { portal } from '../../shared/exam'

const TOKEN_NOT_SAVED = 'この端末にログインの情報を保存できなかったため、ブラウザの設定を確かめてからまなびばでやり直してください。'

export function SsoCallback({ onDone }: { onDone: () => void }) {
  const [params] = useSearchParams()
  const [error, setError] = useState('')
  useEffect(() => {
    const code = params.get('code')
    if (!code) { setError('コードがありません。まなびばからやり直してください'); return }
    api<{ token: string }>('/auth/sso', { method: 'POST', body: { code }, anonymous: true })
      .then((r) => {
        if (getToken()) clearToken()
        if (!withoutStorage(() => (setToken(r.token), true), false)) {
          setError(TOKEN_NOT_SAVED)
          return
        }
        onDone()
      })
      .catch((e) => setError(e.message))
  }, [])
  return (
    <div className="center">
      <h1>{error ? 'ログインできませんでした' : 'ログイン中…'}</h1>
      {error ? (
        <>
          <p className="error">{error}</p>
          <a className="btn" href={portal.url}>{portal.name}へ戻る</a>
        </>
      ) : (
        <p className="muted">{portal.name}から戻ってきました。少しお待ちください。</p>
      )}
    </div>
  )
}
