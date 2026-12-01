"use server";

import { createClient } from "@/utils/supabase/server";
import { sendLineMessage } from "@/lib/line";

export async function sendPayrollLineMessage(
  staffLineUserId: string,
  staffName: string,
  messageText: string
) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "ログインが必要です" };
  }

  if (!staffLineUserId || !staffLineUserId.trim()) {
    return {
      success: false,
      error: `${staffName}さんのLINE IDが登録されていません`,
    };
  }

  try {
    await sendLineMessage(staffLineUserId.trim(), messageText);
    return { success: true };
  } catch (err: any) {
    console.error("Send payroll LINE error:", err);
    return {
      success: false,
      error: err?.message || "LINE送信に失敗しました",
    };
  }
}
