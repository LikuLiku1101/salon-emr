import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

/**
 * リクエストの Cookie に Supabase 認証トークンが存在するか判定
 */
function hasAuthCookie(request: NextRequest): boolean {
  return request.cookies
    .getAll()
    .some((c) => c.name.startsWith('sb-') && c.name.includes('-auth-token'))
}

export async function updateSession(request: NextRequest) {
  const pathname = request.nextUrl.pathname

  // 認証不要の公開パス・APIはそのまま通す
  if (
    pathname.startsWith('/login') ||
    pathname.startsWith('/auth') ||
    pathname.startsWith('/join') ||
    pathname.startsWith('/api')
  ) {
    return NextResponse.next({ request })
  }

  // Next.js の <Link> 裏プリフェッチは絶対に Server Component (layout.tsx 等) へ到達させない。
  // （Server Component では Cookie を書き換えられないため、トークン期限切れ時に
  //   リフレッシュトークンだけ消費してブラウザへ保存できず強制ログアウトするのを防ぐ）
  const isPrefetch =
    request.headers.get('next-router-prefetch') === '1' ||
    request.headers.get('purpose') === 'prefetch' ||
    request.headers.get('sec-purpose') === 'prefetch'

  if (isPrefetch) {
    return new NextResponse(null, { status: 204 })
  }

  const hadCookie = hasAuthCookie(request)

  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, {
              ...options,
              path: '/',
              sameSite: 'lax',
              secure: process.env.NODE_ENV === 'production',
              ...(value
                ? {
                    maxAge: ONE_YEAR_SECONDS,
                    expires: new Date(Date.now() + ONE_YEAR_SECONDS * 1000),
                  }
                : {}),
            })
          )
        },
      },
    }
  )

  let {
    data: { user },
    error,
  } = await supabase.auth.getUser()

  // スマホのスリープ復帰直後などの一時的なネットワークエラー時は1回だけ再試行
  if (!user && error && (error.status === 0 || error.name === 'AuthRetryableFetchError')) {
    const retry = await supabase.auth.getUser()
    user = retry.data.user
    error = retry.error
  }

  if (!user) {
    const reason = !hadCookie
      ? 'no_cookie'
      : error?.code || error?.name || 'session_invalid'
    console.warn('[auth-middleware] redirect to /login:', {
      pathname,
      hadCookie,
      reason,
      message: error?.message,
    })

    const url = request.nextUrl.clone()
    const originalPath = `${pathname}${request.nextUrl.search}`
    const params = new URLSearchParams()
    if (originalPath && originalPath !== '/') {
      params.set('next', originalPath)
    }
    params.set('reason', reason)
    url.pathname = '/login'
    url.search = `?${params.toString()}`
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
