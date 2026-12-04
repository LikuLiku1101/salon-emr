import { createBrowserClient } from '@supabase/ssr'

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

export function createClient() {
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        // トークンの自動更新はサーバー側(middleware.ts)に一元化し、
        // クライアントとの同時リフレッシュ衝突による強制ログアウトと
        // Safari ITP による JS Cookie 期限短縮を防ぐ
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
      cookieOptions: {
        maxAge: ONE_YEAR_SECONDS,
        path: '/',
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
      },
    }
  )
}
