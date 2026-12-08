import { cookies } from "next/headers";

/**
 * 現在のリクエスト Cookie に含まれる Supabase の access_token が
 * まだ有効期限内（30秒以上の余裕あり）かどうかを、
 * Supabase Auth へリフレッシュ要求を出さずにローカル判定する。
 *
 * バックグラウンドポーリング（未読数取得・購読同期など）が
 * 期限切れトークンで並列リフレッシュを起こしてセッションを破壊するのを防ぐために使用する。
 */
export async function hasFreshAccessToken(minRemainingSeconds = 30): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    const all = cookieStore.getAll();

    // sb-*-auth-token または sb-*-auth-token.0, .1 ... を抽出
    const authCookies = all.filter(
      (c) => c.name.startsWith("sb-") && c.name.includes("-auth-token")
    );
    if (authCookies.length === 0) return false;

    // ベース名でグループ化（通常は1プロジェクト分のみ）
    const baseName = authCookies[0].name.replace(/\.\d+$/, "");
    const exact = authCookies.find((c) => c.name === baseName);

    let rawValue = "";
    if (exact) {
      rawValue = exact.value;
    } else {
      const chunks = authCookies
        .filter((c) => c.name.startsWith(`${baseName}.`))
        .sort((a, b) => {
          const ai = parseInt(a.name.slice(baseName.length + 1), 10) || 0;
          const bi = parseInt(b.name.slice(baseName.length + 1), 10) || 0;
          return ai - bi;
        });
      rawValue = chunks.map((c) => c.value).join("");
    }

    if (!rawValue) return false;

    let jsonStr = rawValue;
    if (rawValue.startsWith("base64-")) {
      const b64url = rawValue.slice("base64-".length);
      jsonStr = Buffer.from(b64url, "base64url").toString("utf8");
    } else if (rawValue.startsWith("%7B") || rawValue.startsWith("%22")) {
      jsonStr = decodeURIComponent(rawValue);
    }

    const parsed = JSON.parse(jsonStr);
    const nowSec = Math.floor(Date.now() / 1000);

    if (typeof parsed?.expires_at === "number") {
      return parsed.expires_at > nowSec + minRemainingSeconds;
    }

    if (typeof parsed?.access_token === "string") {
      const parts = parsed.access_token.split(".");
      if (parts.length === 3) {
        const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
        if (typeof payload?.exp === "number") {
          return payload.exp > nowSec + minRemainingSeconds;
        }
      }
    }

    return false;
  } catch {
    return false;
  }
}
