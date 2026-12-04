import { type NextRequest } from 'next/server'
import { updateSession } from '@/utils/supabase/middleware'

export async function middleware(request: NextRequest) {
  return await updateSession(request)
}

export const config = {
  matcher: [
    /*
     * 静的ファイル・API・マニフェスト・画像類を除外し、
     * 不要な並列リクエストでのトークンリフレッシュ衝突を防ぐ
     */
    '/((?!_next/static|_next/image|api/|favicon.ico|manifest\\.json|manifest\\.webmanifest|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|json|woff2|pdf)$).*)',
  ],
}
