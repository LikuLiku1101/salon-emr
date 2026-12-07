import { NextResponse } from "next/server";
import { sendStaffBookingReminders } from "@/lib/staff-reminders";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const isTomorrow = searchParams.get("type") === "tomorrow";

    const result = await sendStaffBookingReminders(isTomorrow);

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    console.error("Staff Cron Error:", error);
    return NextResponse.json(
      { success: false, error: error.message },
      { status: 500 }
    );
  }
}
