import { NextResponse } from "next/server";
import { sendStaffBookingReminders } from "@/lib/staff-reminders";
import { checkAndSendUnansweredLineReminders } from "@/lib/unanswered-line-reminders";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const isTomorrow = searchParams.get("type") === "tomorrow";

    const result = await sendStaffBookingReminders(isTomorrow);

    // フェイルセーフ：未返信LINEチェックも併せて実行
    let unansweredLine: any = null;
    try {
      unansweredLine = await checkAndSendUnansweredLineReminders();
    } catch (unansweredErr: any) {
      console.error("Unanswered LINE reminder error:", unansweredErr);
      unansweredLine = { error: unansweredErr?.message };
    }

    return NextResponse.json({
      success: true,
      ...result,
      unansweredLine,
    });
  } catch (error: any) {
    console.error("Staff Cron Error:", error);
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
