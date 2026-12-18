import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/utils/supabase/server";
import { hasFreshAccessToken } from "@/utils/supabase/token-check";
import { sendLineMessage, sendLineImageMessage } from "@/lib/line";
import { logStaffActivity } from "@/lib/activity-log";
import { getLineThreadsData } from "@/lib/line-threads";
import { getUnreadLineCount } from "@/lib/push";

export interface TreatmentBrief {
  id: string;
  visitDate: string;
  visitTime: string | null;
  content: string;
  staffName: string | null;
}

function summarizeTreatmentContent(t: any): string {
  const contract = Array.isArray(t.contracts) ? t.contracts[0] : t.contracts;
  if (contract?.course_name) return contract.course_name;
  if (t.reserved_content) return t.reserved_content;
  if (Array.isArray(t.treatment_details) && t.treatment_details.length > 0) {
    const parts = t.treatment_details.map((d: any) => d.body_part).filter(Boolean);
    if (parts.length > 0) {
      return parts.length > 3 ? `${parts.slice(0, 3).join("・")} 他` : parts.join("・");
    }
  }
  return t.visit_count ? `${t.visit_count}回目施術` : "施術内容未定";
}

async function fetchLastAndNextTreatments(
  admin: ReturnType<typeof createAdminClient>,
  customerId: string
): Promise<{ lastTreatment: TreatmentBrief | null; nextTreatment: TreatmentBrief | null }> {
  const { data: list } = await admin
    .from("treatments")
    .select(
      "id, visit_date, visit_time, visit_count, reserved_content, status, staff(name), contracts(course_name), treatment_details(body_part)"
    )
    .eq("customer_id", customerId)
    .neq("status", "キャンセル")
    .order("visit_date", { ascending: false })
    .order("visit_time", { ascending: false })
    .limit(30);

  if (!list || list.length === 0) {
    return { lastTreatment: null, nextTreatment: null };
  }

  const nowUtc = new Date();
  const nowJst = new Date(nowUtc.getTime() + 9 * 60 * 60 * 1000);
  const todayStr = nowJst.toISOString().split("T")[0];
  const nowTimeStr = nowJst.toISOString().split("T")[1].substring(0, 8);

  const isFuture = (t: any) => {
    if (!t.visit_date) return false;
    if (t.visit_date > todayStr) return true;
    if (t.visit_date === todayStr) {
      return (t.visit_time || "00:00:00") > nowTimeStr;
    }
    return false;
  };

  const toBrief = (t: any): TreatmentBrief => {
    const st = Array.isArray(t.staff) ? t.staff[0] : t.staff;
    return {
      id: t.id,
      visitDate: t.visit_date,
      visitTime: t.visit_time ? t.visit_time.substring(0, 5) : null,
      content: summarizeTreatmentContent(t),
      staffName: st?.name || null,
    };
  };

  const futureList = list
    .filter(isFuture)
    .sort(
      (a: any, b: any) =>
        a.visit_date.localeCompare(b.visit_date) ||
        (a.visit_time || "").localeCompare(b.visit_time || "")
    );
  const pastList = list.filter((t: any) => !isFuture(t));

  return {
    lastTreatment: pastList[0] ? toBrief(pastList[0]) : null,
    nextTreatment: futureList[0] ? toBrief(futureList[0]) : null,
  };
}

export interface LineMessageItem {
  id: string;
  line_user_id: string;
  customer_id: string | null;
  direction: "incoming" | "outgoing";
  message_type: string;
  content: string | null;
  media_url: string | null;
  sender_name: string | null;
  sender_staff_id: string | null;
  is_read: boolean;
  created_at: string;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const mode = searchParams.get("mode");
    const isBackground = searchParams.get("bg") === "1" || mode === "unreadCount";

    const isFresh = await hasFreshAccessToken();

    // バックグラウンド通信時に access_token が期限切れなら、
    // ここでリフレッシュトークンを回転させず静かにスキップ（ログアウト事故防止）
    if (isBackground && !isFresh) {
      return NextResponse.json({ success: true, skipped: true });
    }

    // 有効期限内のJWTが存在する場合は外部Auth往復を省いて高速化（期限切れ時のみgetUserで検証）
    if (!isFresh) {
      const supabase = await createClient();
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (!user) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      }
    }

    const admin = createAdminClient();

    // 1. 未読総数のみ返す軽量モード
    if (mode === "unreadCount") {
      const unreadCount = await getUnreadLineCount();
      return NextResponse.json({ success: true, unreadCount });
    }

    // 2. トーク一覧（スレッド一覧）モード
    if (mode === "threads") {
      const data = await getLineThreadsData();
      return NextResponse.json({
        success: true,
        ...data,
      });
    }

    // 3. 特定顧客 / LINEユーザー のトーク履歴取得
    const customerId = searchParams.get("customerId");
    let lineUserId = searchParams.get("lineUserId");
    const markRead = searchParams.get("markRead") === "1";

    let customer: { id: string; name: string; line_user_id: string | null } | null = null;

    if (customerId) {
      const { data: cust } = await admin
        .from("customers")
        .select("id, name, line_user_id")
        .eq("id", customerId)
        .maybeSingle();
      if (cust) {
        customer = cust;
        if (!lineUserId && cust.line_user_id) {
          lineUserId = cust.line_user_id;
        }
      }
    } else if (lineUserId) {
      const { data: cust } = await admin
        .from("customers")
        .select("id, name, line_user_id")
        .eq("line_user_id", lineUserId)
        .maybeSingle();
      if (cust) {
        customer = cust;
      }
    }

    if (!lineUserId && !customerId) {
      return NextResponse.json(
        { success: false, error: "customerId または lineUserId が必要です" },
        { status: 400 }
      );
    }

    if (!lineUserId) {
      return NextResponse.json({
        success: true,
        lineUserId: null,
        customer,
        messages: [],
        unreadCount: 0,
      });
    }

    const resolvedCustId = customer?.id || customerId || null;

    const [rowsRes, treatmentSummary] = await Promise.all([
      admin
        .from("line_messages")
        .select("id, line_user_id, customer_id, direction, message_type, content, media_url, sender_name, sender_staff_id, is_read, created_at")
        .eq("line_user_id", lineUserId)
        .not("message_type", "in", "(blocked,unanswered_reminder)")
        .order("created_at", { ascending: false })
        .limit(120),
      resolvedCustId
        ? fetchLastAndNextTreatments(admin, resolvedCustId)
        : Promise.resolve({ lastTreatment: null, nextTreatment: null }),
    ]);

    const { data: rows, error: rowsErr } = rowsRes;

    if (rowsErr) {
      return NextResponse.json({
        success: true,
        lineUserId,
        customer,
        messages: [],
        unreadCount: 0,
        lastTreatment: treatmentSummary.lastTreatment,
        nextTreatment: treatmentSummary.nextTreatment,
        tableMissing: true,
      });
    }

    const messages = (rows || []).reverse();
    const unreadIds = messages
      .filter((m) => m.direction === "incoming" && !m.is_read)
      .map((m) => m.id);

    let totalUnread: number | undefined = undefined;
    if (markRead && unreadIds.length > 0) {
      await admin
        .from("line_messages")
        .update({ is_read: true })
        .in("id", unreadIds);
      totalUnread = await getUnreadLineCount();
    }

    return NextResponse.json({
      success: true,
      lineUserId,
      customer,
      messages,
      unreadCount: markRead ? 0 : unreadIds.length,
      ...(typeof totalUnread === "number" ? { totalUnread } : {}),
      lastTreatment: treatmentSummary.lastTreatment,
      nextTreatment: treatmentSummary.nextTreatment,
    });
  } catch (error: any) {
    console.error("[API /api/line/messages GET] Error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "取得に失敗しました" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.email) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const customerId: string | null = body?.customerId || null;
    let lineUserId: string | null = body?.lineUserId || null;
    const text: string = typeof body?.text === "string" ? body.text.trim() : "";
    const imageUrl: string | null = body?.imageUrl || null;

    if (!text && !imageUrl) {
      return NextResponse.json(
        { success: false, error: "メッセージまたは画像を指定してください" },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    // ログイン中のスタッフ情報を取得
    const { data: staff } = await admin
      .from("staff")
      .select("id, name")
      .eq("email", user.email)
      .maybeSingle();

    let resolvedCustomerId = customerId;
    let resolvedCustomerName: string | null = null;

    if (customerId && !lineUserId) {
      const { data: cust } = await admin
        .from("customers")
        .select("id, name, line_user_id")
        .eq("id", customerId)
        .maybeSingle();
      lineUserId = cust?.line_user_id || null;
      resolvedCustomerName = cust?.name || null;
    } else if (lineUserId) {
      const { data: cust } = await admin
        .from("customers")
        .select("id, name")
        .eq("line_user_id", lineUserId)
        .maybeSingle();
      if (!resolvedCustomerId) resolvedCustomerId = cust?.id || null;
      resolvedCustomerName = cust?.name || null;
    }

    if (!lineUserId) {
      return NextResponse.json(
        { success: false, error: "このお客様はLINE未連携のため送信できません" },
        { status: 400 }
      );
    }

    const isOwner = Boolean(staff?.name?.includes("守屋"));
    const logMeta = {
      customerId: resolvedCustomerId,
      senderName: staff?.name || "スタッフ",
      senderStaffId: staff?.id || null,
    };

    if (imageUrl) {
      await sendLineImageMessage(
        lineUserId,
        imageUrl,
        text || undefined,
        isOwner,
        logMeta
      );
    } else {
      await sendLineMessage(lineUserId, text, isOwner, logMeta);
    }

    // 返信したらこのお客様の未読は既読にする
    await admin
      .from("line_messages")
      .update({ is_read: true })
      .eq("line_user_id", lineUserId)
      .eq("direction", "incoming")
      .eq("is_read", false);

    // スタッフ操作ログに記録
    const previewText = imageUrl
      ? text
        ? `画像＋「${text.replace(/\s+/g, " ").slice(0, 20)}」をLINE送信しました`
        : "画像をLINE送信しました"
      : `LINEを送信しました「${text.replace(/\s+/g, " ").slice(0, 26)}${text.length > 26 ? "…" : ""}」`;
    await logStaffActivity({
      actionType: "line_send",
      summary: previewText,
      targetCustomerId: resolvedCustomerId,
      targetCustomerName: resolvedCustomerName || "お客様",
      targetUrl: resolvedCustomerId ? `/customers/${resolvedCustomerId}#line-chat` : "/messages",
      actor: staff ? { id: staff.id, name: staff.name } : undefined,
    });

    const totalUnread = await getUnreadLineCount();

    return NextResponse.json({ success: true, totalUnread });
  } catch (error: any) {
    console.error("[API /api/line/messages POST] Error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "LINE送信に失敗しました" },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user?.email) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const action: string = body?.action || "";
    const customerId: string | null = body?.customerId || null;
    let lineUserId: string | null = body?.lineUserId || null;

    if (action !== "resolve") {
      return NextResponse.json(
        { success: false, error: "不正な操作です" },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    if (!lineUserId && customerId) {
      const { data: cust } = await admin
        .from("customers")
        .select("line_user_id")
        .eq("id", customerId)
        .maybeSingle();
      lineUserId = cust?.line_user_id || null;
    }

    if (!lineUserId) {
      return NextResponse.json(
        { success: false, error: "lineUserId が必要です" },
        { status: 400 }
      );
    }

    const { data: staff } = await admin
      .from("staff")
      .select("id, name")
      .eq("email", user.email)
      .maybeSingle();

    let resolvedCustomerId = customerId;
    if (!resolvedCustomerId) {
      const { data: cust } = await admin
        .from("customers")
        .select("id")
        .eq("line_user_id", lineUserId)
        .maybeSingle();
      resolvedCustomerId = cust?.id || null;
    }

    // 対応済みマーカーを保存（未返信リマインド対象から外す）
    const { error: insertErr } = await admin.from("line_messages").insert({
      line_user_id: lineUserId,
      customer_id: resolvedCustomerId,
      direction: "outgoing",
      message_type: "resolved",
      content: "[対応済み（返信不要）]",
      sender_name: staff?.name || "スタッフ",
      sender_staff_id: staff?.id || null,
      is_read: true,
    });

    if (insertErr) throw insertErr;

    // あわせて未読の受信メッセージを既読にする
    await admin
      .from("line_messages")
      .update({ is_read: true })
      .eq("line_user_id", lineUserId)
      .eq("direction", "incoming")
      .eq("is_read", false);

    const totalUnread = await getUnreadLineCount();

    return NextResponse.json({ success: true, totalUnread });
  } catch (error: any) {
    console.error("[API /api/line/messages PATCH] Error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "対応済みの更新に失敗しました" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await request.json();
    const lineUserId: string | undefined = body?.lineUserId;
    const mode: "delete" | "block" | "unblock" = body?.mode || "delete";
    const displayName: string | undefined = body?.displayName;

    if (!lineUserId) {
      return NextResponse.json(
        { success: false, error: "lineUserId が必要です" },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    if (mode === "unblock") {
      const { error } = await admin
        .from("line_messages")
        .delete()
        .eq("line_user_id", lineUserId)
        .eq("message_type", "blocked");
      if (error) throw error;
      return NextResponse.json({ success: true, mode: "unblock" });
    }

    // 該当ユーザーのトーク履歴をすべて削除
    const { error: delErr } = await admin
      .from("line_messages")
      .delete()
      .eq("line_user_id", lineUserId);
    if (delErr) throw delErr;

    // ブロック指定時は再受信・通知遮断用のブロックマーカーを1件登録
    if (mode === "block") {
      const { error: blockErr } = await admin.from("line_messages").insert({
        line_user_id: lineUserId,
        customer_id: null,
        direction: "outgoing",
        message_type: "blocked",
        content: "[ブロック済み]",
        sender_name: displayName || "ブロック済みユーザー",
        is_read: true,
      });
      if (blockErr) throw blockErr;
    }

    await logStaffActivity({
      actionType: "line_delete",
      summary:
        mode === "block"
          ? `LINEトークを削除＆ブロックしました（${displayName || "不明"}）`
          : `LINEトークを削除しました（${displayName || "不明"}）`,
      targetUrl: "/messages",
    });

    return NextResponse.json({ success: true, mode });
  } catch (error: any) {
    console.error("[API /api/line/messages DELETE] Error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "削除に失敗しました" },
      { status: 500 }
    );
  }
}
