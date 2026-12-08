import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/utils/supabase/server";
import { hasFreshAccessToken } from "@/utils/supabase/token-check";
import { sendPushToStaff } from "@/lib/push";

async function getAuthenticatedStaff() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.email) {
    return null;
  }

  const admin = createAdminClient();
  const { data: staff } = await admin
    .from("staff")
    .select("id, name, email")
    .eq("email", user.email)
    .maybeSingle();

  return staff;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { subscription, sendTest } = body;

    // 起動時の自動同期（sendTest === false）でトークン期限切れ時はリフレッシュを起こさずスキップ
    if (!sendTest && !(await hasFreshAccessToken())) {
      return NextResponse.json({ success: true, skipped: true });
    }

    const staff = await getAuthenticatedStaff();
    if (!staff) {
      return NextResponse.json({ success: false, error: "ログインが必要です" }, { status: 401 });
    }

    if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
      return NextResponse.json(
        { success: false, error: "購読情報が不正です" },
        { status: 400 }
      );
    }

    const admin = createAdminClient();
    const userAgent = request.headers.get("user-agent") || "";

    const { error } = await admin.from("push_subscriptions").upsert(
      {
        staff_id: staff.id,
        staff_name: staff.name,
        endpoint: subscription.endpoint,
        p256dh: subscription.keys.p256dh,
        auth: subscription.keys.auth,
        user_agent: userAgent.slice(0, 300),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "endpoint" }
    );

    if (error) {
      console.error("[push/subscribe] upsert error:", error);
      if (error.code === "42P01" || error.message?.includes("push_subscriptions")) {
        return NextResponse.json(
          {
            success: false,
            error: "Supabaseで初回セットアップSQL（add_push_subscriptions.sql）を実行してください",
          },
          { status: 500 }
        );
      }
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    if (sendTest) {
      await sendPushToStaff(staff.id, {
        title: "SHINE プッシュ通知ON ✨",
        body: `${staff.name}さんの端末でプッシュ通知を受け取れるようになりました！`,
        url: "/",
        tag: "shine-push-test",
      });
    }

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("[push/subscribe] POST error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "登録に失敗しました" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const staff = await getAuthenticatedStaff();
    if (!staff) {
      return NextResponse.json({ success: false, error: "ログインが必要です" }, { status: 401 });
    }

    const body = await request.json();
    const { endpoint } = body;

    if (!endpoint) {
      return NextResponse.json({ success: false, error: "endpoint が必要です" }, { status: 400 });
    }

    const admin = createAdminClient();
    await admin
      .from("push_subscriptions")
      .delete()
      .eq("endpoint", endpoint)
      .eq("staff_id", staff.id);

    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("[push/subscribe] DELETE error:", err);
    return NextResponse.json(
      { success: false, error: err?.message || "解除に失敗しました" },
      { status: 500 }
    );
  }
}
