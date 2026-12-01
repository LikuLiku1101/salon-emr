"use server";

import { createClient } from "@/utils/supabase/server";
import { sendLineMessage, sendLineImageMessage } from "@/lib/line";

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

export async function sendPayrollLineImage(
  staffLineUserId: string,
  staffName: string,
  imageUrl: string,
  captionText?: string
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

  if (!imageUrl || !imageUrl.startsWith("https://")) {
    return {
      success: false,
      error: "画像URLの生成に失敗しました",
    };
  }

  try {
    await sendLineImageMessage(staffLineUserId.trim(), imageUrl, captionText);
    return { success: true };
  } catch (err: any) {
    console.error("Send payroll LINE image error:", err);
    return {
      success: false,
      error: err?.message || "LINE画像送信に失敗しました",
    };
  }
}
