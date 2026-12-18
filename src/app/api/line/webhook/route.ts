import crypto from "crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/utils/supabase/server";
import { sendPushToStaffIds, getUnreadLineCount } from "@/lib/push";

function verifyLineSignature(rawBody: string, signature: string | null): boolean {
  const secret = process.env.LINE_CHANNEL_SECRET;
  if (!secret) {
    console.warn("[LINE Webhook] LINE_CHANNEL_SECRET is not set.");
    return false;
  }
  if (!signature) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody)
    .digest("base64");

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

async function fetchLineDisplayName(lineUserId: string): Promise<string | null> {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) return null;
  try {
    const res = await fetch(`https://api.line.me/v2/bot/profile/${encodeURIComponent(lineUserId)}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.displayName || null;
  } catch (err) {
    console.error("[LINE Webhook] Failed to fetch LINE profile:", err);
    return null;
  }
}

async function fetchAndStoreLineImage(
  supabase: ReturnType<typeof createAdminClient>,
  lineUserId: string,
  messageId: string
): Promise<string | null> {
  const token = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!token) return null;

  try {
    const res = await fetch(
      `https://api-data.line.me/v2/bot/message/${encodeURIComponent(messageId)}/content`,
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );
    if (!res.ok) {
      console.error("[LINE Webhook] Failed to fetch image content:", res.status);
      return null;
    }

    const contentType = res.headers.get("content-type") || "image/jpeg";
    const ext = contentType.includes("png")
      ? "png"
      : contentType.includes("webp")
      ? "webp"
      : contentType.includes("gif")
      ? "gif"
      : "jpg";

    const arrayBuffer = await res.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const safeUser = lineUserId.replace(/[^A-Za-z0-9_-]/g, "");
    const path = `incoming/${safeUser}/${messageId}.${ext}`;

    const { error: uploadErr } = await supabase.storage
      .from("line-media")
      .upload(path, buffer, {
        contentType,
        upsert: true,
      });

    if (uploadErr) {
      console.error("[LINE Webhook] Storage upload failed:", uploadErr.message);
      return null;
    }

    const { data } = supabase.storage.from("line-media").getPublicUrl(path);
    return data?.publicUrl || null;
  } catch (err) {
    console.error("[LINE Webhook] fetchAndStoreLineImage error:", err);
    return null;
  }
}

/**
 * 顧客の担当スタッフID（直近の未来予約を優先、なければ最新の施術担当）と
 * オーナー（守屋）IDを合算して重複排除した通知先リストを返す
 */
async function resolveNotificationStaffIds(
  supabase: ReturnType<typeof createAdminClient>,
  customerId: string | null
): Promise<string[]> {
  const staffIdSet = new Set<string>();

  // 1. オーナー（守屋）は必ず含める
  const { data: owners } = await supabase
    .from("staff")
    .select("id")
    .ilike("name", "%守屋%");
  for (const o of owners || []) {
    if (o.id) staffIdSet.add(o.id);
  }

  // 2. 顧客が紐付いている場合、担当スタッフを判定して含める
  if (customerId) {
    const nowUtc = new Date();
    const nowJst = new Date(nowUtc.getTime() + 9 * 60 * 60 * 1000);
    const todayStr = nowJst.toISOString().split("T")[0];

    // 優先1: 今日以降の直近予約の担当スタッフ
    const { data: upcoming } = await supabase
      .from("treatments")
      .select("staff_id")
      .eq("customer_id", customerId)
      .neq("status", "キャンセル")
      .not("staff_id", "is", null)
      .gte("visit_date", todayStr)
      .order("visit_date", { ascending: true })
      .order("visit_time", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (upcoming?.staff_id) {
      staffIdSet.add(upcoming.staff_id);
    } else {
      // 優先2: 過去の最新施術の担当スタッフ
      const { data: recent } = await supabase
        .from("treatments")
        .select("staff_id")
        .eq("customer_id", customerId)
        .neq("status", "キャンセル")
        .not("staff_id", "is", null)
        .order("visit_date", { ascending: false })
        .order("visit_time", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (recent?.staff_id) {
        staffIdSet.add(recent.staff_id);
      }
    }
  }

  return Array.from(staffIdSet);
}

export async function GET() {
  return NextResponse.json({ ok: true, service: "shine-line-webhook" });
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get("x-line-signature");

    if (!verifyLineSignature(rawBody, signature)) {
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }

    const body = JSON.parse(rawBody || "{}");
    const events: any[] = Array.isArray(body?.events) ? body.events : [];

    // LINE Developers の「検証」ボタン（events が空配列）は即座に 200 を返す
    if (events.length === 0) {
      return NextResponse.json({ success: true, processed: 0 });
    }

    const supabase = createAdminClient();
    let processed = 0;

    for (const event of events) {
      if (event?.type !== "message") continue;
      const lineUserId: string | undefined = event?.source?.userId;
      if (!lineUserId) continue;

      // アプリ側でブロック済みのアカウントからのメッセージは保存・通知とも完全スルー
      const { data: blockedRow } = await supabase
        .from("line_messages")
        .select("id")
        .eq("line_user_id", lineUserId)
        .eq("message_type", "blocked")
        .limit(1)
        .maybeSingle();

      if (blockedRow) {
        continue;
      }

      const msg = event.message || {};
      const lineMessageId: string | null = msg.id || null;
      const rawType: string = msg.type || "other";

      // 1. 顧客を検索
      const { data: customer } = await supabase
        .from("customers")
        .select("id, name")
        .eq("line_user_id", lineUserId)
        .maybeSingle();

      let displayName = customer?.name || null;
      if (!displayName) {
        displayName = (await fetchLineDisplayName(lineUserId)) || "LINEユーザー（未連携）";
      }

      // 2. メッセージ種別ごとに本文・メディアURLを組み立て
      let messageType = rawType;
      let content = "";
      let mediaUrl: string | null = null;

      if (rawType === "text") {
        content = msg.text || "";
      } else if (rawType === "image") {
        content = "[画像]";
        if (lineMessageId) {
          mediaUrl = await fetchAndStoreLineImage(supabase, lineUserId, lineMessageId);
        }
      } else if (rawType === "sticker") {
        content = "[スタンプ]";
        if (msg.stickerId) {
          mediaUrl = `https://stickershop.line-scdn.net/stickershop/v1/sticker/${msg.stickerId}/android/sticker.png`;
        }
      } else if (rawType === "video") {
        content = "[動画]";
      } else if (rawType === "audio") {
        content = "[音声メッセージ]";
      } else if (rawType === "file") {
        content = msg.fileName ? `[ファイル] ${msg.fileName}` : "[ファイル]";
      } else if (rawType === "location") {
        const loc = [msg.title, msg.address].filter(Boolean).join(" / ");
        content = loc ? `[位置情報] ${loc}` : "[位置情報]";
      } else {
        messageType = "other";
        content = `[${rawType}メッセージ]`;
      }

      // 3. line_messages へ保存（同じ line_message_id の再送は無視）
      const createdAtIso = event.timestamp
        ? new Date(event.timestamp).toISOString()
        : new Date().toISOString();

      const { error: insertErr } = await supabase.from("line_messages").insert({
        line_user_id: lineUserId,
        customer_id: customer?.id || null,
        direction: "incoming",
        message_type: messageType,
        content,
        media_url: mediaUrl,
        line_message_id: lineMessageId,
        sender_name: displayName,
        is_read: false,
        created_at: createdAtIso,
      });

      if (insertErr) {
        // 23505 = unique violation (LINEリトライによる重複受信)
        if (insertErr.code === "23505") {
          continue;
        }
        console.error("[LINE Webhook] Failed to save line_messages:", insertErr.message);
      }

      // 4. 担当スタッフ ＋ オーナー（守屋）へ Webプッシュ通知
      try {
        const recipientStaffIds = await resolveNotificationStaffIds(
          supabase,
          customer?.id || null
        );

        const senderLabel = customer ? `${customer.name}様` : `${displayName}（未連携）`;
        const preview = content.replace(/\s+/g, " ").slice(0, 120);
        const targetUrl = customer
          ? `/customers/${customer.id}#line-chat`
          : `/messages?lineUserId=${encodeURIComponent(lineUserId)}`;

        const unreadCount = await getUnreadLineCount();

        await sendPushToStaffIds(recipientStaffIds, {
          title: `LINE受信：${senderLabel}`,
          body: preview || "新しいメッセージが届きました",
          url: targetUrl,
          tag: `shine-line-in-${lineUserId}`,
          badgeCount: Math.max(1, unreadCount),
        });
      } catch (pushErr) {
        console.error("[LINE Webhook] Push notification failed:", pushErr);
      }

      processed += 1;
    }

    return NextResponse.json({ success: true, processed });
  } catch (error: any) {
    console.error("[LINE Webhook] Unhandled error:", error);
    return NextResponse.json({ error: error?.message || "Webhook error" }, { status: 500 });
  }
}
