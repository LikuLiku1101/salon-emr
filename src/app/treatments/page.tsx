import { headers } from "next/headers";
import { createClient, createAdminClient } from "@/utils/supabase/server";
import { VERIFIED_USER_EMAIL_HEADER } from "@/utils/supabase/middleware";
import TreatmentsCalendar from "@/components/treatments-calendar";
import type { RoomRentalRecord } from "@/app/treatments/room-rental-actions";

export default async function TreatmentsPage() {
  const supabase = await createClient();

  // オーナー判定（守屋アカウント限定機能用）
  const headerList = await headers();
  const verifiedEmail = headerList.get(VERIFIED_USER_EMAIL_HEADER);
  let isOwner = false;
  if (verifiedEmail) {
    const admin = createAdminClient();
    const { data: me } = await admin
      .from("staff")
      .select("name")
      .eq("email", verifiedEmail)
      .maybeSingle();
    isOwner = Boolean(me?.name?.includes("守屋"));
  }

  // 予約（カルテ）一覧と箱貸し一覧を並列取得
  const [treatmentsRes, rentalsRes] = await Promise.all([
    supabase
      .from("treatments")
      .select(
        `
        id, visit_date, visit_time, visit_count, next_reservation_date, reserved_content, status, payment_status,
        customers ( name, name_kana ),
        staff ( id, name ),
        contracts ( course_name ),
        treatment_details ( body_part )
      `
      )
      .order("visit_date", { ascending: false }),
    createAdminClient()
      .from("room_rentals")
      .select("id, rental_date, start_time, end_time, created_at")
      .order("rental_date", { ascending: false })
      .order("start_time", { ascending: true }),
  ]);

  const treatments = treatmentsRes.data || [];
  const roomRentalsTableMissing = Boolean(rentalsRes.error);
  const roomRentals: RoomRentalRecord[] = rentalsRes.error
    ? []
    : (rentalsRes.data || []);

  return (
    <div className="p-2 sm:p-4 w-full max-w-[1920px] mx-auto min-h-[calc(100vh-80px)] lg:h-[calc(100vh-80px)] flex flex-col pb-12 lg:pb-4">
      <TreatmentsCalendar
        treatments={treatments}
        roomRentals={roomRentals}
        isOwner={isOwner}
        roomRentalsTableMissing={roomRentalsTableMissing}
      />
    </div>
  );
}
