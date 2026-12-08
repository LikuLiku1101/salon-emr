import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365
export const VERIFIED_USER_EMAIL_HEADER = 'x-shine-verified-email'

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

  // クライアントからの偽装防止のため内部認証ヘッダーを必ず除去
  const requestHeaders = new Headers(request.headers)
  requestHeaders.delete(VERIFIED_USER_EMAIL_HEADER)

  // /login への直接アクセス（ホーム画面ショートカットやブックマークが /login になっている場合など）:
  // すでにログイン済みであればログイン画面を出さず即座にホーム（または next）へ転送する
  if (pathname === '/login' && request.method === 'GET') {
    const hasReason = request.nextUrl.searchParams.has('reason')
    if (!hasReason && hasAuthCookie(request)) {
      const loginCookies: Array<{ name: string; value: string; options: any }> = []
      const loginSupabase = createServerClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
        {
          cookies: {
            getAll() {
              return request.cookies.getAll()
            },
            setAll(cookiesToSet) {
              loginCookies.length = 0
              cookiesToSet.forEach(({ name, value, options }) => {
                request.cookies.set(name, value)
                loginCookies.push({ name, value, options })
              })
            },
          },
        }
      )

      const {
        data: { user: existingUser },
      } = await loginSupabase.auth.getUser()

      if (existingUser) {
        const nextRaw = request.nextUrl.searchParams.get('next') || '/'
        const safeNext =
          nextRaw.startsWith('/') && !nextRaw.startsWith('//') && !nextRaw.startsWith('/login')
            ? nextRaw
            : '/'
        const redirectRes = NextResponse.redirect(new URL(safeNext, request.url))
        loginCookies.forEach(({ name, value, options }) => {
          redirectRes.cookies.set(name, value, {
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
        })
        return redirectRes
      }
    }
    return NextResponse.next({ request: { headers: requestHeaders } })
  }

  // 認証不要の公開パス・APIはそのまま通す
  if (
    pathname.startsWith('/login') ||
    pathname.startsWith('/auth') ||
    pathname.startsWith('/join') ||
    pathname.startsWith('/api')
  ) {
    return NextResponse.next({ request: { headers: requestHeaders } })
  }

  // Next.js の <Link> 裏プリフェッチは絶対に Server Component へ到達させない
  const isPrefetch =
    request.headers.get('next-router-prefetch') === '1' ||
    request.headers.get('purpose') === 'prefetch' ||
    request.headers.get('sec-purpose') === 'prefetch'

  if (isPrefetch) {
    return new NextResponse(null, { status: 204 })
  }

  const hadCookie = hasAuthCookie(request)
  const pendingCookies: Array<{ name: string; value: string; options: any }> = []

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          pendingCookies.length = 0
          cookiesToSet.forEach(({ name, value, options }) => {
            request.cookies.set(name, value)
            pendingCookies.push({ name, value, options })
          })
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

  // Server Component (RootLayout 等) が二重に getUser() してトークンを消費しないよう、
  // 検証済みメールと更新後 Cookie をリクエストヘッダーに反映して渡す
  if (user.email) {
    requestHeaders.set(VERIFIED_USER_EMAIL_HEADER, user.email)
  }
  const updatedCookieHeader = request.cookies
    .getAll()
    .filter((c) => c.value !== '')
    .map((c) => `${c.name}=${c.value}`)
    .join('; ')
  if (updatedCookieHeader) {
    requestHeaders.set('cookie', updatedCookieHeader)
  }

  const supabaseResponse = NextResponse.next({
    request: { headers: requestHeaders },
  })

  pendingCookies.forEach(({ name, value, options }) => {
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
  })

  return supabaseResponse
}
