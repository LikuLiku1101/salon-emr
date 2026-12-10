"use server";

import { createClient } from "@/utils/supabase/server";
import { revalidatePath } from "next/cache";
import { logStaffActivity } from "@/lib/activity-log";

export async function deleteTreatment(treatmentId: string, customerId: string) {
  const supabase = await createClient();

  const { data: cust } = await supabase
    .from("customers")
    .select("name")
    .eq("id", customerId)
    .maybeSingle();

  // 1. treatment_details（子テーブル）の削除
  const { error: detailsError } = await supabase
    .from("treatment_details")
    .delete()
    .eq("treatment_id", treatmentId);

  if (detailsError) {
    console.error("Delete Treatment Details Error:", detailsError);
    return { success: false, error: "施術詳細の削除に失敗しました" };
  }

  // 2. treatments（親テーブル）の削除
  const { error: treatmentError } = await supabase
    .from("treatments")
    .delete()
    .eq("id", treatmentId);

  if (treatmentError) {
    console.error("Delete Treatment Error:", treatmentError);
    return { success: false, error: "施術記録の削除に失敗しました" };
  }

  await logStaffActivity({
    actionType: "treatment_delete",
    summary: "カルテを削除しました",
    targetCustomerId: customerId,
    targetCustomerName: cust?.name || "お客様",
    targetUrl: `/customers/${customerId}`,
  });

  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/treatments");
  return { success: true };
}

export async function deleteCustomer(customerId: string) {
  const supabase = await createClient();

  const { data: cust } = await supabase
    .from("customers")
    .select("name")
    .eq("id", customerId)
    .maybeSingle();

  const { error } = await supabase
    .from("customers")
    .delete()
    .eq("id", customerId);

  if (error) {
    console.error("Delete Customer Error:", error);
    return { success: false, error: "お客様情報の削除に失敗しました" };
  }

  await logStaffActivity({
    actionType: "customer_delete",
    summary: "顧客データを削除しました",
    targetCustomerName: cust?.name || "お客様",
    targetUrl: "/customers",
  });

  revalidatePath("/customers");
  return { success: true };
}
export async function updateCustomerLineUserId(customerId: string, lineUserId: string) {
  const supabase = await createClient();

  const { error } = await supabase
    .from("customers")
    .update({ line_user_id: lineUserId })
    .eq("id", customerId);

  if (error) {
    console.error("Update Customer Line User ID Error:", error);
    return { success: false, error: "LINE IDの更新に失敗しました" };
  }

  revalidatePath(`/customers/${customerId}`);
  return { success: true };
}

export async function updateCustomer(customerId: string, formData: FormData) {
  const supabase = await createClient();

  const name = formData.get("name") as string;
  const name_kana = formData.get("name_kana") as string;
  const gender = formData.get("gender") as string;
  const phone = formData.get("phone") as string;
  const email = formData.get("email") as string;

  const { error } = await supabase
    .from("customers")
    .update({ name, name_kana, gender, phone, email })
    .eq("id", customerId);

  if (error) {
    console.error("Update Customer Error:", error);
    return { success: false, error: "お客様情報の更新に失敗しました" };
  }

  await logStaffActivity({
    actionType: "customer_update",
    summary: "顧客情報を編集しました",
    targetCustomerId: customerId,
    targetCustomerName: name,
    targetUrl: `/customers/${customerId}`,
  });

  revalidatePath(`/customers/${customerId}`);
  revalidatePath("/customers");
  return { success: true };
}

export async function sendManualLineMessage(customerId: string, text: string) {
  const supabase = await createClient();

  const { data: customer, error } = await supabase
    .from("customers")
    .select("name, line_user_id")
    .eq("id", customerId)
    .single();

  if (error || !customer?.line_user_id) {
    return { success: false, error: "LINE IDが見つかりませんでした" };
  }

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    let staffId: string | null = null;
    let staffName: string | null = null;
    if (user?.email) {
      const { data: st } = await supabase
        .from("staff")
        .select("id, name")
        .eq("email", user.email)
        .maybeSingle();
      staffId = st?.id || null;
      staffName = st?.name || null;
    }

    const { sendLineMessage } = await import("@/lib/line");
    await sendLineMessage(customer.line_user_id, text, Boolean(staffName?.includes("守屋")), {
      customerId,
      senderName: staffName || "スタッフ",
      senderStaffId: staffId,
    });

    const preview = text.replace(/\s+/g, " ").slice(0, 26);
    await logStaffActivity({
      actionType: "line_send",
      summary: `LINEを送信しました「${preview}${text.length > 26 ? "…" : ""}」`,
      targetCustomerId: customerId,
      targetCustomerName: customer.name,
      targetUrl: `/customers/${customerId}#line-chat`,
      actor: staffName ? { id: staffId, name: staffName } : undefined,
    });
    
    revalidatePath(`/customers/${customerId}`);
    return { success: true };
  } catch (err: any) {
    console.error("Manual Message Send Error:", err);
    return { success: false, error: "LINE送信に失敗しました" };
  }
}
