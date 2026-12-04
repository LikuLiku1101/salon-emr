import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365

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

  // Next.js の <Link> 裏プリフェッチで並列にトークンリフレッシュが走り、
  // Supabase の Refresh Token Reuse Detection で強制ログアウトされるのを防ぐ
  const isPrefetch =
    request.headers.get('next-router-prefetch') === '1' ||
    request.headers.get('purpose') === 'prefetch' ||
    request.headers.get('sec-purpose') === 'prefetch'

  if (isPrefetch) {
    return NextResponse.next({ request })
  }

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

  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    const url = request.nextUrl.clone()
    const originalPath = `${pathname}${request.nextUrl.search}`
    url.pathname = '/login'
    url.search = originalPath && originalPath !== '/' ? `?next=${encodeURIComponent(originalPath)}` : ''
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
