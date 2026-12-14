"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient, createAdminClient } from "@/utils/supabase/server";
import { VERIFIED_USER_EMAIL_HEADER } from "@/utils/supabase/middleware";

export interface RoomRentalRecord {
  id: string;
  rental_date: string;
  start_time: string;
  end_time: string;
  created_at?: string;
}

type ActionResult<T = undefined> =
  | { success: true; data?: T }
  | { success: false; error: string };

async function verifyOwner(): Promise<
  { ok: true; staffId: string | null } | { ok: false; error: string }
> {
  const headerList = await headers();
  let email = headerList.get(VERIFIED_USER_EMAIL_HEADER);

  if (!email) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    email = user?.email || null;
  }

  if (!email) {
    return { ok: false, error: "ログインが必要です" };
  }

  const admin = createAdminClient();
  const { data: staff } = await admin
    .from("staff")
    .select("id, name")
    .eq("email", email)
    .maybeSingle();

  if (!staff?.name?.includes("守屋")) {
    return { ok: false, error: "箱貸しの登録・編集・削除はオーナーのみ可能です" };
  }

  return { ok: true, staffId: staff.id || null };
}

function normalizeTime(value: string): string | null {
  const trimmed = (value || "").trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`;
}

function validateInput(rentalDate: string, startTime: string, endTime: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test((rentalDate || "").trim())) {
    return { ok: false as const, error: "日付を正しく入力してください" };
  }
  const startNorm = normalizeTime(startTime);
  const endNorm = normalizeTime(endTime);
  if (!startNorm || !endNorm) {
    return { ok: false as const, error: "開始時刻・終了時刻を正しく入力してください" };
  }
  if (endNorm <= startNorm) {
    return { ok: false as const, error: "終了時刻は開始時刻より後の時間を指定してください" };
  }
  return {
    ok: true as const,
    rentalDate: rentalDate.trim(),
    startTime: startNorm,
    endTime: endNorm,
  };
}

function formatDbError(error: any): string {
  const msg = String(error?.message || "");
  if (
    error?.code === "42P01" ||
    error?.code === "PGRST205" ||
    msg.includes("room_rentals")
  ) {
    return "DBに room_rentals テーブルが未作成です（add_room_rentals.sql を Supabase の SQL Editor で実行してください）";
  }
  return msg || "保存に失敗しました";
}

export async function createRoomRental(input: {
  rentalDate: string;
  startTime: string;
  endTime: string;
}): Promise<ActionResult<RoomRentalRecord>> {
  const owner = await verifyOwner();
  if (!owner.ok) return { success: false, error: owner.error };

  const validated = validateInput(input.rentalDate, input.startTime, input.endTime);
  if (!validated.ok) return { success: false, error: validated.error };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("room_rentals")
    .insert({
      rental_date: validated.rentalDate,
      start_time: validated.startTime,
      end_time: validated.endTime,
      created_by: owner.staffId,
    })
    .select("id, rental_date, start_time, end_time, created_at")
    .single();

  if (error) {
    console.error("[createRoomRental] error:", error);
    return { success: false, error: formatDbError(error) };
  }

  revalidatePath("/treatments");
  revalidatePath("/");
  return { success: true, data };
}

export async function updateRoomRental(input: {
  id: string;
  rentalDate: string;
  startTime: string;
  endTime: string;
}): Promise<ActionResult<RoomRentalRecord>> {
  const owner = await verifyOwner();
  if (!owner.ok) return { success: false, error: owner.error };

  if (!input.id) {
    return { success: false, error: "対象の箱貸し予定が見つかりません" };
  }

  const validated = validateInput(input.rentalDate, input.startTime, input.endTime);
  if (!validated.ok) return { success: false, error: validated.error };

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("room_rentals")
    .update({
      rental_date: validated.rentalDate,
      start_time: validated.startTime,
      end_time: validated.endTime,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.id)
    .select("id, rental_date, start_time, end_time, created_at")
    .single();

  if (error) {
    console.error("[updateRoomRental] error:", error);
    return { success: false, error: formatDbError(error) };
  }

  revalidatePath("/treatments");
  revalidatePath("/");
  return { success: true, data };
}

export async function deleteRoomRental(input: {
  id: string;
}): Promise<ActionResult> {
  const owner = await verifyOwner();
  if (!owner.ok) return { success: false, error: owner.error };

  if (!input.id) {
    return { success: false, error: "対象の箱貸し予定が見つかりません" };
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("room_rentals")
    .delete()
    .eq("id", input.id);

  if (error) {
    console.error("[deleteRoomRental] error:", error);
    return { success: false, error: formatDbError(error) };
  }

  revalidatePath("/treatments");
  revalidatePath("/");
  return { success: true };
}
