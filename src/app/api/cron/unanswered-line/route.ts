import { NextResponse } from "next/server";
import { checkAndSendUnansweredLineReminders } from "@/lib/unanswered-line-reminders";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const force = searchParams.get("force") === "1";

    const result = await checkAndSendUnansweredLineReminders({ force });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error("[Cron /api/cron/unanswered-line] Error:", error);
    return NextResponse.json(
      { success: false, error: error?.message || "未返信リマインド処理に失敗しました" },
      { status: 500 }
    );
  }
}
