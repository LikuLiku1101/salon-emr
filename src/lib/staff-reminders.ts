import { createClient } from "@supabase/supabase-js";
import { sendPushToStaff } from "@/lib/push";
import { format, addDays } from "date-fns";
import { ja } from "date-fns/locale";

export interface StaffReminderResult {
  type: "tomorrow" | "today";
  date: string;
  message?: string;
  processed: Array<{
    staff: string;
    status: "sent" | "no_subscription" | "failed";
    sentCount?: number;
    error?: string;
  }>;
}

/**
 * 指定日（isTomorrow=true: 翌日 / false: 当日）の予約を担当スタッフへ Web プッシュ通知でリマインド送信する。
 */
export async function sendStaffBookingReminders(
  isTomorrow: boolean
): Promise<StaffReminderResult> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  // 1. 対象日を取得 (JST固定)
  const todayJst = new Date(
    new Date().toLocaleString("en-US", { timeZone: "Asia/Tokyo" })
  );
  const targetDate = isTomorrow ? addDays(todayJst, 1) : todayJst;
  const targetDateStr = format(targetDate, "yyyy-MM-dd");
  const dayLabel = isTomorrow ? "明日" : "本日";

  // 2. 対象日の予約情報を取得 (スタッフ、顧客、契約情報込み)
  const { data: treatments, error } = await supabase
    .from("treatments")
    .select(
      `
      visit_time,
      reserved_content,
      customers ( name ),
      staff ( id, name ),
      contracts ( course_name )
    `
    )
    .eq("visit_date", targetDateStr)
    .neq("status", "キャンセル")
    .order("visit_time", { ascending: true });

  if (error) throw error;

  if (!treatments || treatments.length === 0) {
    return {
      type: isTomorrow ? "tomorrow" : "today",
      date: targetDateStr,
      message: `${dayLabel}（${targetDateStr}）の予約はありませんでした`,
      processed: [],
    };
  }

  // 3. スタッフごとに予約をグループ分け
  const staffSchedules: Record<string, { staff: any; appointments: any[] }> = {};

  for (const t of treatments) {
    const staff = Array.isArray((t as any).staff)
      ? (t as any).staff[0]
      : (t as any).staff;
    if (!staff?.id) continue;

    if (!staffSchedules[staff.id]) {
      staffSchedules[staff.id] = { staff, appointments: [] };
    }
    staffSchedules[staff.id].appointments.push(t);
  }

  // 4. 各スタッフに Web プッシュ通知でリマインドを送信
  const processed: StaffReminderResult["processed"] = [];
  const dateDisplay = format(targetDate, "M月d日(E)", { locale: ja });

  for (const staffId in staffSchedules) {
    const { staff, appointments } = staffSchedules[staffId];

    const bulletLines = appointments
      .map((a) => {
        const time = a.visit_time ? a.visit_time.substring(0, 5) : "--:--";
        const cust = Array.isArray(a.customers) ? a.customers[0] : a.customers;
        const contract = Array.isArray(a.contracts) ? a.contracts[0] : a.contracts;
        const customerName = cust?.name || "お客様";
        const content = a.reserved_content || contract?.course_name || "内容未定";
        return `・${time} ${customerName}様 (${content})`;
      })
      .join("\n");

    const greeting = isTomorrow
      ? `お疲れ様です、${staff.name}さん！😊\n明日（${dateDisplay}）の予約リストです。`
      : `おはようございます、${staff.name}さん！😊\n本日（${dateDisplay}）の予約リストです。`;
    const closing = isTomorrow
      ? `明日のご出勤よろしくお願いします！✨`
      : `今日も一日よろしくお願いします！✨`;

    const fullBody = `${greeting}\n\n${bulletLines}\n\n${closing}`.slice(0, 450);

    try {
      const pushRes = await sendPushToStaff(staffId, {
        title: `${dayLabel}（${dateDisplay}）の予約 ${appointments.length}件`,
        body: fullBody,
        url: "/treatments",
        tag: `shine-staff-reminder-${isTomorrow ? "eve" : "day"}-${targetDateStr}`,
      });
      processed.push({
        staff: staff.name,
        status: pushRes.sent > 0 ? "sent" : "no_subscription",
        sentCount: pushRes.sent,
      });
    } catch (err: any) {
      console.error(`Failed to send push reminder to ${staff.name}:`, err);
      processed.push({
        staff: staff.name,
        status: "failed",
        error: err.message,
      });
    }
  }

  return {
    type: isTomorrow ? "tomorrow" : "today",
    date: targetDateStr,
    processed,
  };
}
