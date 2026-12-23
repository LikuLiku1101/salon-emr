import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { createClient, createAdminClient } from "@/utils/supabase/server";
import { logStaffActivity } from "@/lib/activity-log";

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
    const lineUserId = String(body?.lineUserId || "").trim();
    const customerId = String(body?.customerId || "").trim();

    if (!lineUserId || !customerId) {
      return NextResponse.json(
        { success: false, error: "LINEユーザーIDと顧客IDが必要です" },
        { status: 400 }
      );
    }

    const admin = createAdminClient();

    // すでに別の顧客に同じ LINE User ID が紐づいていないかチェック
    const { data: existingOwner } = await admin
      .from("customers")
      .select("id, name")
      .eq("line_user_id", lineUserId)
      .neq("id", customerId)
      .maybeSingle();

    if (existingOwner) {
      return NextResponse.json(
        {
          success: false,
          error: `このLINEアカウントは既に「${existingOwner.name}」様に連携されています`,
        },
        { status: 409 }
      );
    }

    const { data: targetCustomer, error: custFetchErr } = await admin
      .from("customers")
      .select("id, name")
      .eq("id", customerId)
      .maybeSingle();

    if (custFetchErr || !targetCustomer) {
      return NextResponse.json(
        { success: false, error: "指定された顧客が見つかりません" },
        { status: 404 }
      );
    }

    // 1. 顧客レコードへ line_user_id を保存
    const { error: updateErr } = await admin
      .from("customers")
      .update({ line_user_id: lineUserId })
      .eq("id", customerId);

    if (updateErr) {
      throw updateErr;
    }

    // 2. この LINE User ID の過去トーク履歴にも customer_id を一括紐づけ
    await admin
      .from("line_messages")
      .update({ customer_id: customerId })
      .eq("line_user_id", lineUserId);

    await logStaffActivity({
      actionType: "customer_update",
      summary: "LINEトーク画面から顧客とLINEアカウントを紐づけました",
      targetCustomerId: targetCustomer.id,
      targetCustomerName: targetCustomer.name,
      targetUrl: `/customers/${targetCustomer.id}#line-chat`,
    });

    revalidatePath("/messages");
    revalidatePath(`/customers/${customerId}`);

    return NextResponse.json({
      success: true,
      customer: targetCustomer,
    });
  } catch (error: any) {
    console.error("[API /api/line/link POST] Error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "紐づけに失敗しました" },
      { status: 500 }
    );
  }
}
