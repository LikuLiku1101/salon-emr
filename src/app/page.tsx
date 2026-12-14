import { createClient, createAdminClient } from "@/utils/supabase/server";
import { headers } from "next/headers";
import { VERIFIED_USER_EMAIL_HEADER } from "@/utils/supabase/middleware";
import { format } from "date-fns";
import { ja } from "date-fns/locale";
import {
  Calendar,
  Users,
  Plus,
  UserPlus,
  FilePlus,
  Sparkles,
  ChevronRight,
  Bell,
  MessageCircle,
  Link2,
  Heart,
  FileText,
  Clock,
  Building2,
} from "lucide-react";
import Link from "next/link";
import { LoadingLink } from "@/components/loading-link";
import { LineJoinDialog } from "@/components/line-join-dialog-wrapper";
import {
  getRecentDashboardNotices,
  type DashboardNotice,
  type NoticeKind,
} from "@/lib/dashboard-notices";
import { getRecentStaffActivityLogs } from "@/lib/activity-log";
import { StaffActivityPanel } from "@/components/staff-activity-panel";

const COURSE_NAMES = ["全身脱毛", "フェイスセット", "VIOセット", "腰から下セット", "首から下セット"];

function formatNoticeTimeJst(iso: string, todayStr: string, yesterdayStr: string): string {
  const d = new Date(iso);
  const jst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  const yyyy = jst.getUTCFullYear();
  const mm = String(jst.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(jst.getUTCDate()).padStart(2, "0");
  const hh = String(jst.getUTCHours()).padStart(2, "0");
  const min = String(jst.getUTCMinutes()).padStart(2, "0");
  const dateKey = `${yyyy}-${mm}-${dd}`;

  if (dateKey === todayStr) return `今日 ${hh}:${min}`;
  if (dateKey === yesterdayStr) return `昨日 ${hh}:${min}`;
  return `${parseInt(mm, 10)}/${parseInt(dd, 10)} ${hh}:${min}`;
}

function getNoticeBadgeStyle(kind: NoticeKind): {
  bg: string;
  text: string;
  label: string;
  Icon: typeof Bell;
} {
  switch (kind) {
    case "line_linked":
      return {
        bg: "bg-emerald-50 border-emerald-200",
        text: "text-emerald-700",
        label: "LINE連携",
        Icon: Link2,
      };
    case "line_incoming":
      return {
        bg: "bg-[#06C755]/10 border-[#06C755]/30",
        text: "text-[#059642]",
        label: "LINE受信",
        Icon: MessageCircle,
      };
    case "line_thanks":
      return {
        bg: "bg-pink-50 border-pink-200",
        text: "text-pink-700",
        label: "お礼LINE",
        Icon: Heart,
      };
    case "line_followup":
      return {
        bg: "bg-amber-50 border-amber-200",
        text: "text-amber-700",
        label: "フォロー",
        Icon: Sparkles,
      };
    case "line_reminder":
      return {
        bg: "bg-sky-50 border-sky-200",
        text: "text-sky-700",
        label: "リマインド",
        Icon: Clock,
      };
    case "line_receipt":
      return {
        bg: "bg-teal-50 border-teal-200",
        text: "text-teal-700",
        label: "領収証",
        Icon: FileText,
      };
    case "line_booking":
    case "booking_created":
      return {
        bg: "bg-purple-50 border-purple-200",
        text: "text-[var(--salon-purple)]",
        label: "予約",
        Icon: Calendar,
      };
    case "treatment_updated":
      return {
        bg: "bg-indigo-50 border-indigo-200",
        text: "text-indigo-700",
        label: "カルテ",
        Icon: FileText,
      };
    case "customer_created":
      return {
        bg: "bg-teal-50 border-teal-200",
        text: "text-teal-700",
        label: "新規顧客",
        Icon: UserPlus,
      };
    default:
      return {
        bg: "bg-slate-50 border-slate-200",
        text: "text-slate-600",
        label: "LINE送信",
        Icon: MessageCircle,
      };
  }
}

export default async function Dashboard() {
  const supabase = await createClient();

  // ログイン中ユーザーがオーナー（守屋）かどうかをサーバー側で厳格判定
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

  // 今日・昨日の日付を取得 (JST固定)
  const todayJst = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Tokyo" }));
  const today = format(todayJst, "yyyy-MM-dd");
  const yesterdayJst = new Date(todayJst.getTime() - 24 * 60 * 60 * 1000);
  const yesterday = format(yesterdayJst, "yyyy-MM-dd");

  // 本日の予約情報・箱貸し・直近7日以内の新着お知らせ（＋オーナーのみスタッフ操作履歴）を並列取得
  const [{ data: todayTreatments }, todayRentalsRes, recentNotices, staffActivity] = await Promise.all([
    supabase
      .from("treatments")
      .select(
        `
        id, customer_id, visit_time, visit_count, next_reservation_date, line_notified, notes, reserved_content,
        customers ( name, line_user_id ),
        staff ( name ),
        treatment_details ( body_part )
      `
      )
      .eq("visit_date", today)
      .order("visit_time", { ascending: true }),
    createAdminClient()
      .from("room_rentals")
      .select("id, rental_date, start_time, end_time")
      .eq("rental_date", today)
      .order("start_time", { ascending: true }),
    getRecentDashboardNotices(10).catch((err) => {
      console.error("[Dashboard] Failed to load notices:", err);
      return [] as DashboardNotice[];
    }),
    isOwner
      ? getRecentStaffActivityLogs(20).catch((err) => {
          console.error("[Dashboard] Failed to load staff activity:", err);
          return { items: [], tableMissing: false };
        })
      : Promise.resolve(null),
  ]);

  const todayRentals = todayRentalsRes.error ? [] : (todayRentalsRes.data || []);
  const todaySchedule = [
    ...(todayTreatments || []).map((t: any) => ({
      kind: "treatment" as const,
      sortTime: t.visit_time || "99:99:99",
      data: t,
    })),
    ...todayRentals.map((r: any) => ({
      kind: "room_rental" as const,
      sortTime: r.start_time || "99:99:99",
      data: r,
    })),
  ].sort((a, b) => a.sortTime.localeCompare(b.sortTime));

  return (
    <div className="p-4 sm:p-8 max-w-7xl mx-auto space-y-8">
      <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b pb-6">
        <div>
          <h1 className="text-3xl font-black tracking-tight text-gray-900">ダッシュボード</h1>
          <p className="text-muted-foreground mt-1 text-sm font-bold" suppressHydrationWarning>
            今日（{format(todayJst, "yyyy年MM月dd日(E)", { locale: ja })}）の営業状況
          </p>
        </div>
      </header>

      {/* クイックアクションボタン */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <LoadingLink href="/treatments/new-sheet" className="group">
          <div className="h-24 sm:h-32 bg-[var(--salon-purple)] text-white rounded-2xl p-4 sm:p-6 flex flex-col justify-between shadow-lg shadow-purple-200 hover:shadow-purple-300 hover:-translate-y-1 transition-all active:scale-95 relative overflow-hidden">
            <Sparkles className="absolute -right-2 -top-2 w-16 h-16 opacity-10 group-hover:scale-110 transition-transform" />
            <FilePlus className="w-6 h-6 sm:w-8 sm:h-8" />
            <span className="text-base sm:text-lg font-black leading-tight">施術シート<br className="sm:hidden" />登録</span>
          </div>
        </LoadingLink>

        <LoadingLink href="/treatments/new" className="group">
          <div className="h-24 sm:h-32 bg-white border-2 border-[var(--salon-purple)] text-[var(--salon-purple)] rounded-2xl p-4 sm:p-6 flex flex-col justify-between shadow-md hover:shadow-lg hover:bg-purple-50 hover:-translate-y-1 transition-all active:scale-95 relative overflow-hidden">
            <Plus className="w-6 h-6 sm:w-8 sm:h-8" />
            <span className="text-base sm:text-lg font-black leading-tight">新規予約<br className="sm:hidden" />登録</span>
          </div>
        </LoadingLink>

        <Link href="/customers/new" className="group">
          <div className="h-24 sm:h-32 bg-[var(--salon-teal)] text-white rounded-2xl p-4 sm:p-6 flex flex-col justify-between shadow-lg shadow-teal-100 hover:shadow-teal-200 hover:-translate-y-1 transition-all active:scale-95 relative overflow-hidden">
            <UserPlus className="w-6 h-6 sm:w-8 sm:h-8" />
            <span className="text-base sm:text-lg font-black leading-tight">新規顧客<br className="sm:hidden" />登録</span>
          </div>
        </Link>
        <LineJoinDialog />
      </div>

      {/* メインエリア：PCは2カラム（左: 本日の予約 / 右: 新着のお知らせ）、スマホは縦並び */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* 今日のスケジュール */}
        <section className="lg:col-span-7 space-y-4">
          <h2 className="text-xl font-bold flex items-center gap-2">
            <Calendar className="h-5 w-5 text-[var(--salon-purple)]" />
            本日の予約スケジュール
          </h2>

          {todaySchedule.length > 0 ? (
            <div className="grid gap-3">
              {todaySchedule.map((item) => {
                if (item.kind === "room_rental") {
                  const r = item.data;
                  const startHm = r.start_time?.substring(0, 5) || "--:--";
                  const endHm = r.end_time?.substring(0, 5) || "--:--";
                  return (
                    <div
                      key={`rental-${r.id}`}
                      className="bg-purple-50/70 rounded-xl border border-purple-200 shadow-sm overflow-hidden"
                    >
                      <div className="flex items-stretch">
                        <div className="w-20 sm:w-24 bg-purple-100/80 flex flex-col items-center justify-center border-r border-purple-200 py-3.5 px-1">
                          <span className="text-base sm:text-lg font-black text-purple-800 font-mono leading-tight">
                            {startHm}
                          </span>
                          <span className="text-[11px] font-bold text-purple-600 font-mono leading-tight">
                            〜{endHm}
                          </span>
                        </div>
                        <div className="flex-1 px-4 py-3 flex items-center justify-between min-w-0">
                          <div className="flex flex-col gap-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <Building2 className="w-4 h-4 text-purple-600 shrink-0" />
                              <h3 className="text-base sm:text-lg font-black text-purple-900 truncate">
                                箱貸し
                              </h3>
                            </div>
                            <span className="text-xs font-bold font-mono text-purple-700">
                              {startHm}〜{endHm}
                            </span>
                          </div>
                          <LoadingLink
                            href="/treatments"
                            className="shrink-0 ml-4 inline-flex items-center justify-center bg-white hover:bg-purple-100 text-purple-700 border border-purple-300 px-3 py-2 rounded-lg font-black text-xs shadow-xs transition-all"
                          >
                            予定表へ
                            <ChevronRight className="w-3.5 h-3.5 ml-0.5" />
                          </LoadingLink>
                        </div>
                      </div>
                    </div>
                  );
                }

                const t = item.data;
                return (
                <div
                  key={t.id}
                  className="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-shadow overflow-hidden group"
                >
                  <div className="flex items-stretch">
                    {/* 時間帯（左側のアクセント） */}
                    <div className="w-20 sm:w-24 bg-gray-50 flex flex-col items-center justify-center border-r border-gray-100 py-4">
                      <span className="text-lg sm:text-xl font-black text-gray-800">
                        {t.visit_time?.substring(0, 5) || "--:--"}
                      </span>
                      <span className="text-[10px] font-bold text-gray-400 uppercase tracking-tighter">TIME</span>
                    </div>

                    {/* コンテンツエリア */}
                    <div className="flex-1 px-4 py-3 flex items-center justify-between min-w-0">
                      <div className="flex flex-col gap-1.5 min-w-0">
                        {/* 上段: 名前（個人カルテリンク）と来店回数 */}
                        <div className="flex items-center flex-wrap gap-1.5 overflow-hidden">
                          {t.customer_id ? (
                            <LoadingLink
                              href={`/customers/${t.customer_id}`}
                              className="text-base sm:text-lg font-black text-gray-900 hover:text-[var(--salon-purple)] hover:underline truncate transition-colors"
                            >
                              {t.customers?.name || "登録なし"} 様
                            </LoadingLink>
                          ) : (
                            <h3 className="text-base sm:text-lg font-black text-gray-900 truncate">
                              {t.customers?.name || "登録なし"} 様
                            </h3>
                          )}
                          <span className="shrink-0 bg-[var(--salon-teal)]/10 text-[var(--salon-teal-dark)] text-[10px] font-bold px-1.5 py-0.5 rounded-sm">
                            {t.visit_count}回目
                          </span>
                          {!t.customers?.line_user_id && (
                            <span className="shrink-0 bg-red-600 text-white text-[10px] font-black px-2 py-0.5 rounded-full shadow-xs">
                              LINE未連携
                            </span>
                          )}
                        </div>

                        {/* 下段: 担当とメニュー */}
                        <div className="flex items-center gap-3 text-[11px] sm:text-xs text-gray-500 font-bold whitespace-nowrap overflow-hidden">
                          <div className="flex items-center gap-1 shrink-0">
                            <Users className="w-3.5 h-3.5 text-gray-400" />
                            <span>担当: {t.staff?.name || "未定"}</span>
                          </div>
                          {(t.treatment_details?.length > 0 || t.reserved_content) && (
                            <div className="px-1.5 py-0.5 bg-gray-50 rounded border border-gray-100 text-gray-500 truncate">
                              {COURSE_NAMES.includes(t.reserved_content)
                                ? t.reserved_content
                                : t.treatment_details?.length > 0
                                ? t.treatment_details.map((d: any) => d.body_part).join("、")
                                : t.reserved_content}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="shrink-0 ml-4">
                        <LoadingLink
                          href={`/treatments/${t.id}`}
                          className="inline-flex items-center justify-center bg-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/90 text-white w-24 sm:w-28 py-2.5 rounded-lg font-black text-xs sm:text-sm shadow-md active:scale-95 transition-all gap-1"
                        >
                          カルテ入力
                          <ChevronRight className="w-4 h-4" />
                        </LoadingLink>
                      </div>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          ) : (
            <div className="bg-gray-50 rounded-2xl border-2 border-dashed border-gray-200 p-12 text-center">
              <div className="flex flex-col items-center gap-3">
                <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center shadow-sm border border-gray-100">
                  <Calendar className="h-8 w-8 text-gray-300" />
                </div>
                <div className="space-y-1">
                  <p className="text-lg font-bold text-gray-400">本日の予約はありません</p>
                  <p className="text-sm text-gray-400">登録された予約がここに表示されます</p>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* 新着のお知らせ（直近7日以内・最大10件） */}
        <section className="lg:col-span-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xl font-bold flex items-center gap-2">
              <Bell className="h-5 w-5 text-[var(--salon-purple)]" />
              新着のお知らせ
            </h2>
            <span className="text-[11px] font-bold text-gray-400">
              直近7日以内（最大10件）
            </span>
          </div>

          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-hidden">
            {recentNotices.length > 0 ? (
              <ul className="divide-y divide-gray-100">
                {recentNotices.map((notice) => {
                  const style = getNoticeBadgeStyle(notice.kind);
                  const Icon = style.Icon;
                  const timeLabel = formatNoticeTimeJst(notice.createdAt, today, yesterday);

                  return (
                    <li
                      key={notice.id}
                      className="px-4 py-3 hover:bg-slate-50/80 transition-colors"
                    >
                      <div className="flex items-start gap-2.5">
                        <span
                          className={`mt-0.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-black shrink-0 ${style.bg} ${style.text}`}
                        >
                          <Icon className="w-3 h-3" />
                          {style.label}
                        </span>

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <p className="text-xs sm:text-[13px] text-gray-800 leading-snug font-medium">
                            <LoadingLink
                              href={notice.href}
                              className="font-black text-[var(--salon-purple)] hover:underline underline-offset-2"
                            >
                              {notice.customerName}
                              {notice.customerName.includes("未連携") ? "" : "様"}
                            </LoadingLink>
                            {notice.messageSuffix}
                          </p>
                          {notice.subText && (
                            <p className="text-[11px] text-gray-500 truncate">
                              {notice.subText}
                            </p>
                          )}
                        </div>

                        <span className="text-[10px] font-bold text-gray-400 shrink-0 tabular-nums mt-0.5">
                          {timeLabel}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="p-8 text-center space-y-1.5">
                <Bell className="w-8 h-8 text-gray-200 mx-auto" />
                <p className="text-sm font-bold text-gray-400">
                  直近7日以内の新着お知らせはありません
                </p>
                <p className="text-[11px] text-gray-400">
                  LINE連携・自動LINE送信・新規予約などがあるとここに表示されます
                </p>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* オーナー（守屋）アカウント限定：スタッフ操作履歴 */}
      {isOwner && staffActivity && (
        <StaffActivityPanel
          items={staffActivity.items}
          todayStr={today}
          yesterdayStr={yesterday}
          tableMissing={staffActivity.tableMissing}
        />
      )}
    </div>
  );
}
