import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/utils/supabase/server";
import { hasFreshAccessToken } from "@/utils/supabase/token-check";

export const dynamic = "force-dynamic";

export interface LineFollowerProfile {
  userId: string;
  displayName: string;
  pictureUrl: string | null;
}

interface FollowersCache {
  fetchedAt: number;
  profiles: LineFollowerProfile[];
}

const CACHE_TTL_MS = 3 * 60 * 1000; // 3分キャッシュ
let followersCache: FollowersCache | null = null;

function normalizeName(s: string | null | undefined): string {
  return (s || "")
    .replace(/[\s　]/g, "")
    .trim()
    .toLowerCase();
}

async function fetchAllFollowerIds(token: string): Promise<string[]> {
  const allIds: string[] = [];
  let nextToken: string | undefined = undefined;
  let pages = 0;

  while (pages < 10) {
    const url = new URL("https://api.line.me/v2/bot/followers/ids");
    url.searchParams.set("limit", "300");
    if (nextToken) {
      url.searchParams.set("start", nextToken);
    }

    const res = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
    });

    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new Error(`LINE followers API error (${res.status}): ${text}`);
    }

    const data = await res.json();
    if (Array.isArray(data?.userIds)) {
      allIds.push(...data.userIds);
    }

    if (data?.next) {
      nextToken = data.next;
      pages += 1;
    } else {
      break;
    }
  }

  return Array.from(new Set(allIds));
}

async function fetchFollowerProfiles(
  token: string,
  userIds: string[]
): Promise<LineFollowerProfile[]> {
  const results: LineFollowerProfile[] = [];
  const BATCH_SIZE = 20;

  for (let i = 0; i < userIds.length; i += BATCH_SIZE) {
    const batch = userIds.slice(i, i + BATCH_SIZE);
    const batchResults = await Promise.all(
      batch.map(async (uid): Promise<LineFollowerProfile> => {
        try {
          const res = await fetch(
            `https://api.line.me/v2/bot/profile/${encodeURIComponent(uid)}`,
            {
              headers: { Authorization: `Bearer ${token}` },
              cache: "no-store",
            }
          );
          if (!res.ok) {
            return {
              userId: uid,
              displayName: "LINEユーザー（名前取得不可）",
              pictureUrl: null,
            };
          }
          const p = await res.json();
          return {
            userId: uid,
            displayName: p?.displayName || "LINEユーザー",
            pictureUrl: p?.pictureUrl || null,
          };
        } catch {
          return {
            userId: uid,
            displayName: "LINEユーザー（名前取得不可）",
            pictureUrl: null,
          };
        }
      })
    );
    results.push(...batchResults);
  }

  return results;
}

export async function GET(request: Request) {
  try {
    const isFresh = await hasFreshAccessToken();
    if (!isFresh) {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
    if (!token) {
      return NextResponse.json(
        { success: false, error: "LINE_CHANNEL_ACCESS_TOKEN が未設定です" },
        { status: 500 }
      );
    }

    const { searchParams } = new URL(request.url);
    const forceRefresh = searchParams.get("refresh") === "1";

    const admin = createAdminClient();

    // 顧客一覧を取得（紐づけ判定・候補マッチング・紐づけ選択用）
    const customersPromise = admin
      .from("customers")
      .select("id, name, name_kana, phone, line_user_id")
      .order("name", { ascending: true });

    let profiles: LineFollowerProfile[];
    if (
      !forceRefresh &&
      followersCache &&
      Date.now() - followersCache.fetchedAt < CACHE_TTL_MS
    ) {
      profiles = followersCache.profiles;
    } else {
      const userIds = await fetchAllFollowerIds(token);
      profiles = await fetchFollowerProfiles(token, userIds);
      followersCache = {
        fetchedAt: Date.now(),
        profiles,
      };
    }

    const { data: customersData, error: custErr } = await customersPromise;
    if (custErr) {
      throw new Error(`customers fetch failed: ${custErr.message}`);
    }

    const customers = customersData || [];
    const linkedByLineId = new Map<string, { id: string; name: string }>();
    const unlinkedCustomers: Array<{
      id: string;
      name: string;
      name_kana: string | null;
      normName: string;
      normKana: string;
    }> = [];

    for (const c of customers) {
      if (c.line_user_id) {
        linkedByLineId.set(c.line_user_id, { id: c.id, name: c.name });
      } else {
        unlinkedCustomers.push({
          id: c.id,
          name: c.name,
          name_kana: c.name_kana || null,
          normName: normalizeName(c.name),
          normKana: normalizeName(c.name_kana),
        });
      }
    }

    const followers = profiles.map((p) => {
      const linked = linkedByLineId.get(p.userId) || null;
      let suggestedCustomer: { id: string; name: string } | null = null;

      if (!linked) {
        const normDisplay = normalizeName(p.displayName);
        if (normDisplay.length >= 2) {
          const hit = unlinkedCustomers.find(
            (c) =>
              (c.normName && c.normName === normDisplay) ||
              (c.normKana && c.normKana === normDisplay)
          );
          if (hit) {
            suggestedCustomer = { id: hit.id, name: hit.name };
          }
        }
      }

      return {
        line_user_id: p.userId,
        display_name: p.displayName,
        picture_url: p.pictureUrl,
        is_linked: Boolean(linked),
        linked_customer_id: linked?.id || null,
        linked_customer_name: linked?.name || null,
        suggested_customer_id: suggestedCustomer?.id || null,
        suggested_customer_name: suggestedCustomer?.name || null,
      };
    });

    // 見やすくソート：一致候補あり未連携 → その他未連携 → 連携済み
    followers.sort((a, b) => {
      const rank = (x: typeof a) => {
        if (!x.is_linked && x.suggested_customer_id) return 0;
        if (!x.is_linked) return 1;
        return 2;
      };
      const diff = rank(a) - rank(b);
      if (diff !== 0) return diff;
      return a.display_name.localeCompare(b.display_name, "ja");
    });

    return NextResponse.json({
      success: true,
      totalFollowers: followers.length,
      linkedCount: followers.filter((f) => f.is_linked).length,
      unlinkedCount: followers.filter((f) => !f.is_linked).length,
      followers,
      customers: customers.map((c) => ({
        id: c.id,
        name: c.name,
        name_kana: c.name_kana || null,
        phone: c.phone || null,
        line_user_id: c.line_user_id || null,
      })),
    });
  } catch (error: any) {
    console.error("[API /api/line/followers GET] Error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "友だち一覧の取得に失敗しました" },
      { status: 500 }
    );
  }
}
