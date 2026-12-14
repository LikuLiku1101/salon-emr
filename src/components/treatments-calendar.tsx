"use client";

import { useState, useMemo, useEffect, useTransition } from "react";
import { Calendar, dateFnsLocalizer, View, Views } from "react-big-calendar";
import { format, parse, startOfWeek, getDay } from "date-fns";
import { ja } from "date-fns/locale";
import "react-big-calendar/lib/css/react-big-calendar.css";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LoadingLink } from "@/components/loading-link";
import { useRouter, usePathname } from "next/navigation";
import * as JapaneseHolidays from "japanese-holidays";
import { cn } from "@/lib/utils";
import { LoadingSpinner } from "@/components/loading-spinner";
import {
  Clock,
  User,
  CalendarDays,
  Plus,
  FilePlus,
  Building2,
  Pencil,
  Trash2,
  Loader2,
  AlertTriangle,
} from "lucide-react";
import { toast } from "sonner";
import {
  createRoomRental,
  updateRoomRental,
  deleteRoomRental,
  type RoomRentalRecord,
} from "@/app/treatments/room-rental-actions";

// 日本語のローカライズ設定
const locales = {
  ja: ja,
};
const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek: () => startOfWeek(new Date(), { weekStartsOn: 0 }),
  getDay,
  locales,
});

function formatHm(timeStr: string | null | undefined): string {
  if (!timeStr) return "--:--";
  return timeStr.substring(0, 5);
}

function formatRentalTimeRange(startTime: string, endTime: string): string {
  return `${formatHm(startTime)}〜${formatHm(endTime)}`;
}

export default function TreatmentsCalendar({
  treatments,
  roomRentals = [],
  isOwner = false,
  roomRentalsTableMissing = false,
}: {
  treatments: any[];
  roomRentals?: RoomRentalRecord[];
  isOwner?: boolean;
  roomRentalsTableMissing?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [isLoading, setIsLoading] = useState(false);
  const [view, setView] = useState<View>(Views.MONTH);
  const [date, setDate] = useState(new Date());

  // 箱貸し一覧のクライアント状態（登録・編集・削除を即座に反映）
  const [rentalList, setRentalList] = useState<RoomRentalRecord[]>(roomRentals);
  useEffect(() => {
    setRentalList(roomRentals);
  }, [roomRentals]);

  // 同日の複数予約を表示するための状態
  const [selectedDayEvents, setSelectedDayEvents] = useState<any[] | null>(null);
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);

  // 箱貸し登録・編集モーダル（オーナーのみ）
  const [rentalModalOpen, setRentalModalOpen] = useState(false);
  const [editingRental, setEditingRental] = useState<RoomRentalRecord | null>(null);
  const [rentalDate, setRentalDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [rentalStartTime, setRentalStartTime] = useState("10:00");
  const [rentalEndTime, setRentalEndTime] = useState("12:00");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [isSavingRental, startSavingRental] = useTransition();

  // スタッフ向け箱貸し閲覧ダイアログ
  const [viewingRental, setViewingRental] = useState<RoomRentalRecord | null>(null);

  // Reset loading state when the page changes
  useEffect(() => {
    setIsLoading(false);
  }, [pathname]);

  const openCreateRentalModal = (targetDate?: Date) => {
    if (!isOwner) return;
    setEditingRental(null);
    setRentalDate(format(targetDate || new Date(), "yyyy-MM-dd"));
    setRentalStartTime("10:00");
    setRentalEndTime("12:00");
    setConfirmDelete(false);
    setRentalModalOpen(true);
  };

  const openEditRentalModal = (rental: RoomRentalRecord) => {
    if (!isOwner) {
      setViewingRental(rental);
      return;
    }
    setEditingRental(rental);
    setRentalDate(rental.rental_date);
    setRentalStartTime(formatHm(rental.start_time));
    setRentalEndTime(formatHm(rental.end_time));
    setConfirmDelete(false);
    setRentalModalOpen(true);
  };

  const handleSaveRental = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    if (!rentalDate || !rentalStartTime || !rentalEndTime) {
      toast.error("日付・開始時刻・終了時刻を入力してください");
      return;
    }
    if (rentalEndTime <= rentalStartTime) {
      toast.error("終了時刻は開始時刻より後にしてください");
      return;
    }

    startSavingRental(async () => {
      if (editingRental) {
        const res = await updateRoomRental({
          id: editingRental.id,
          rentalDate,
          startTime: rentalStartTime,
          endTime: rentalEndTime,
        });
        if (!res.success || !res.data) {
          toast.error(!res.success ? res.error : "更新に失敗しました");
          return;
        }
        setRentalList((prev) =>
          prev.map((item) => (item.id === editingRental.id ? res.data! : item))
        );
        toast.success("箱貸し予定を更新しました");
      } else {
        const res = await createRoomRental({
          rentalDate,
          startTime: rentalStartTime,
          endTime: rentalEndTime,
        });
        if (!res.success || !res.data) {
          toast.error(!res.success ? res.error : "登録に失敗しました");
          return;
        }
        setRentalList((prev) => [res.data!, ...prev]);
        toast.success("箱貸し予定を登録しました");
      }

      setRentalModalOpen(false);
      setSelectedDayEvents(null);
      router.refresh();
    });
  };

  const handleDeleteRental = () => {
    if (!isOwner || !editingRental) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }

    startSavingRental(async () => {
      const res = await deleteRoomRental({ id: editingRental.id });
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      setRentalList((prev) => prev.filter((item) => item.id !== editingRental.id));
      toast.success("箱貸し予定を削除しました");
      setRentalModalOpen(false);
      setSelectedDayEvents(null);
      router.refresh();
    });
  };

  // Supabaseのデータをカレンダー用のイベント形式（開始・終了時間など）に変換
  const events = useMemo(() => {
    const now = new Date();
    const todayStr = format(now, "yyyy-MM-dd");

    const treatmentEvents = (treatments || []).map((t) => {
      const visitDateStr = t.visit_date;
      const visitTimeStr = t.visit_time || "10:00:00"; // 時間未定の場合は仮に10時とする

      const start = new Date(`${visitDateStr}T${visitTimeStr}`);
      // カルテなので一旦1時間の枠として表示
      const end = new Date(start.getTime() + 60 * 60 * 1000);

      // 施術内容の構築
      let displayContent = "";
      const isPast = start < now;
      const isToday = visitDateStr === todayStr;
      // 消化判定: カルテの入力（施術詳細または支払い状況）が完了しているか、過去の日時であるか
      const hasInput =
        (t.treatment_details && t.treatment_details.length > 0) ||
        !!t.payment_status;
      const isCompleted =
        t.status !== "キャンセル" && (hasInput || (isPast && !isToday));
      const courseName = t.contracts?.course_name;
      const reserved = t.reserved_content;

      if (courseName) {
        displayContent = courseName;
      } else if (reserved) {
        displayContent = reserved;
      } else if (isPast) {
        if (t.treatment_details && t.treatment_details.length > 0) {
          const parts = t.treatment_details.map((d: any) => d.body_part);
          const fullContent = parts.join("、");
          displayContent =
            fullContent.length > 8
              ? fullContent.substring(0, 8) + "..."
              : fullContent;
        } else {
          displayContent = `(${t.visit_count}回目)`;
        }
      } else {
        displayContent = `(${t.visit_count}回目)`;
      }

      // 未入力判定
      const isUnfinished =
        isPast &&
        t.status !== "キャンセル" &&
        (!t.treatment_details || t.treatment_details.length === 0) &&
        !t.payment_status;

      let titleStr = `${t.customers?.name || "登録なし"}\n[${displayContent}]`;
      if (isUnfinished) {
        titleStr = `【未入力】${t.customers?.name || "登録なし"}\n[${displayContent}]`;
      }

      return {
        id: t.id,
        title: titleStr,
        start,
        end,
        resource: {
          ...t,
          kind: "treatment" as const,
          isPast,
          isToday,
          isCompleted,
          isUnfinished,
          status: t.status,
        },
        allDay: !t.visit_time,
      };
    });

    const rentalEvents = (rentalList || []).map((r) => {
      const start = new Date(`${r.rental_date}T${r.start_time}`);
      const end = new Date(`${r.rental_date}T${r.end_time}`);
      const isPast = end < now;
      const isToday = r.rental_date === todayStr;
      const isCompleted = isPast;
      const timeRange = formatRentalTimeRange(r.start_time, r.end_time);

      return {
        id: `rental:${r.id}`,
        title: `${timeRange}\n箱貸し`,
        start,
        end,
        resource: {
          kind: "room_rental" as const,
          rental: r,
          timeRange,
          isPast,
          isToday,
          isCompleted,
          isUnfinished: false,
          status: null,
        },
        allDay: false,
      };
    });

    return [...treatmentEvents, ...rentalEvents];
  }, [treatments, rentalList]);

  const [filterType, setFilterType] = useState<string | null>(null);

  const filteredEvents = useMemo(() => {
    if (!filterType) return events;
    return events.filter((e) => {
      if (e.resource?.kind === "room_rental") {
        return filterType === "room_rental";
      }

      const staffId = e.resource?.staff?.id || "default";
      const isCancelled = e.resource?.status === "キャンセル";

      if (filterType === "room_rental") return false;
      if (filterType === "cancel") return isCancelled;
      if (filterType === "default") return !isCancelled && staffId === "default";
      if (filterType === staffId) return !isCancelled;

      return false;
    });
  }, [events, filterType]);

  // 表示中の年月の予約リスト（これからの予約を上に、消化済み・過去・キャンセルを最下部へ）
  const { upcomingMonthEvents, doneMonthEvents, currentMonthEvents } = useMemo(() => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const all = filteredEvents
      .filter((e) => e.start.getFullYear() === year && e.start.getMonth() === month)
      .sort((a, b) => a.start.getTime() - b.start.getTime());

    const isDone = (e: any) =>
      e.resource?.status === "キャンセル" ||
      Boolean(e.resource?.isCompleted) ||
      Boolean(e.resource?.isPast);

    const upcoming = all.filter((e) => !isDone(e));
    const done = all.filter((e) => isDone(e));

    return {
      upcomingMonthEvents: upcoming,
      doneMonthEvents: done,
      currentMonthEvents: [...upcoming, ...done],
    };
  }, [filteredEvents, date]);

  // カレンダーのイベントをクリックしたときの処理
  const handleSelectEvent = (event: any) => {
    if (event.resource?.kind === "room_rental") {
      openEditRentalModal(event.resource.rental);
      return;
    }
    setIsLoading(true);
    router.push(`/treatments/${event.id}`);
  };

  // スタッフごとのカラー設定（プレミアムな配色）
  const STAFF_COLORS: Record<string, { bg: string; text: string; border: string }> = {
    // 大谷: Blue
    "280b61fe-3b23-44ab-91d0-08916f07c88f": {
      bg: "#e0f2fe", // sky-100
      text: "#0369a1", // sky-700
      border: "#0ea5e9", // sky-500
    },
    // 須原: Teal
    "377e02bb-7aea-4eb7-9328-ee9d57ec85e1": {
      bg: "#f0fdf4", // green-50
      text: "#15803d", // green-700
      border: "#22c55e", // green-500
    },
    // その他: Purple
    default: {
      bg: "#f5f3ff", // purple-50
      text: "#7e22ce", // purple-700
      border: "#a855f7", // purple-500
    },
  };

  // カレンダーのイベントを見た目のカスタマイズ（週・日ビュー）
  const eventStyleGetter = (event: any) => {
    if (event.resource?.kind === "room_rental") {
      const isPast = event.resource?.isPast;
      return {
        style: {
          backgroundColor: "#f3e8ff", // purple-100
          color: "#6b21a8", // purple-800
          borderRadius: "6px",
          opacity: isPast ? 0.65 : 1,
          border: "1px solid #d8b4fe",
          borderLeft: "3px solid #9333ea",
          display: "block",
          fontSize: "0.68rem",
          fontWeight: "900",
          boxShadow: "0 1px 2px rgba(147, 51, 234, 0.12)",
          overflow: "hidden",
        },
      };
    }

    const staffId = event.resource?.staff?.id || "default";
    const colors = STAFF_COLORS[staffId] || STAFF_COLORS.default;
    const isPast = event.resource?.isPast;
    const isCancelled = event.resource?.status === "キャンセル";

    // キャンセル時の赤色設定
    const cancelStyles = {
      bg: "#fef2f2", // red-50
      text: "#b91c1c", // red-700
      border: "#ef4444", // red-500
    };

    const finalColors = isCancelled ? cancelStyles : colors;

    return {
      style: {
        backgroundColor: finalColors.bg,
        color: finalColors.text,
        borderRadius: "6px",
        opacity: isPast ? 0.7 : 1,
        border: "none",
        display: "block",
        fontSize: "0.65rem",
        fontWeight: "900",
        boxShadow: "0 1px 2px rgba(0,0,0,0.03)",
        overflow: "hidden",
      },
    };
  };

  // 1. 土日・祝日の色分け
  const dayPropGetter = (date: Date) => {
    const day = date.getDay();
    const holiday = JapaneseHolidays.isHoliday(date);

    if (holiday || day === 0) return { className: "bg-red-50/40" }; // 祝日または日曜日
    if (day === 6) return { className: "bg-blue-50/40" }; // 土曜日
    return {};
  };

  // カスタム日付ヘッダー（日付の数字部分 + イベント表示をすべてここで担う！）
  const CustomDateHeader = ({ label, date }: { label: string; date: Date }) => {
    const holiday = JapaneseHolidays.isHoliday(date);
    const day = date.getDay();
    const isRedDay = !!holiday || day === 0;
    const isBlueDay = day === 6;

    // この日のイベントを取得
    const dayEvents = filteredEvents.filter(
      (e) =>
        e.start.getDate() === date.getDate() &&
        e.start.getMonth() === date.getMonth() &&
        e.start.getFullYear() === date.getFullYear()
    );

    // イベントを時間順にソート
    dayEvents.sort((a, b) => a.start.getTime() - b.start.getTime());

    return (
      <div className="flex flex-col h-full pb-1">
        <div className="flex flex-col items-end pr-1 pt-1 mb-1">
          <button
            type="button"
            className={cn(
              "text-[11px] font-bold hover:underline",
              isRedDay ? "text-red-500" : isBlueDay ? "text-blue-500" : "text-gray-500"
            )}
            onClick={(e) => {
              e.stopPropagation();
              if (dayEvents.length >= 1) {
                setSelectedDay(date);
                setSelectedDayEvents(dayEvents);
              }
            }}
          >
            {label}
          </button>
          {holiday && (
            <span className="text-[8px] text-red-400 font-bold leading-none mt-0.5 scale-90 origin-right truncate max-w-full">
              {holiday}
            </span>
          )}
        </div>

        {/* TimeTreeスタイルのイベントリスト */}
        <div className="flex flex-col gap-[2px] px-0.5 w-full">
          {dayEvents.map((event) => {
            if (event.resource?.kind === "room_rental") {
              return (
                <div
                  key={event.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedDay(date);
                    setSelectedDayEvents(dayEvents);
                  }}
                  className={cn(
                    "flex items-start gap-1 rounded px-1 py-[3px] cursor-pointer hover:bg-purple-100/90 transition-colors w-full text-left border",
                    event.resource.isCompleted
                      ? "opacity-40 bg-purple-50/50 border-purple-200/70"
                      : event.resource.isToday
                        ? "bg-purple-100 border-purple-400 ring-1 ring-purple-300 shadow-sm"
                        : "bg-purple-50 border-purple-200 shadow-xs"
                  )}
                >
                  <div className="w-1.5 h-1.5 shrink-0 rounded-full bg-purple-600 mt-[3px]" />
                  <div className="min-w-0 flex-1 flex flex-col leading-tight">
                    <span className="text-[9px] font-bold font-mono text-purple-600 truncate">
                      {event.resource.timeRange}
                    </span>
                    <span className="text-[10.5px] font-black text-purple-800 truncate">
                      箱貸し
                    </span>
                  </div>
                </div>
              );
            }

            const staffId = event.resource?.staff?.id || "default";
            const isCancelled = event.resource?.status === "キャンセル";

            // ドットのカラー決定
            let dotColor = "bg-purple-500";
            if (isCancelled) dotColor = "bg-red-500";
            else if (staffId === "280b61fe-3b23-44ab-91d0-08916f07c88f")
              dotColor = "bg-sky-500";
            else if (staffId === "377e02bb-7aea-4eb7-9328-ee9d57ec85e1")
              dotColor = "bg-green-500";

            // 名前の取得
            const title = event.title || "";
            const [name] = title.split("\n");
            const lastName = name.split(/[ 　]/)[0];

            return (
              <div
                key={event.id}
                onClick={(e) => {
                  e.stopPropagation();
                  if (dayEvents.length >= 1) {
                    setSelectedDay(date);
                    setSelectedDayEvents(dayEvents);
                  }
                }}
                className={cn(
                  "flex items-center gap-1 rounded px-1 py-[3px] cursor-pointer hover:bg-black/5 transition-colors w-full text-left",
                  isCancelled ? "opacity-30 line-through" : "",
                  event.resource?.isCompleted
                    ? "opacity-35 bg-gray-50/40"
                    : event.resource?.isToday
                      ? "bg-[var(--salon-purple)]/10 ring-1 ring-[var(--salon-purple)]/40 shadow-sm"
                      : event.resource?.isPast
                        ? "opacity-40 bg-gray-50/40"
                        : "bg-white shadow-sm border border-gray-100"
                )}
              >
                <div className={`w-1.5 h-1.5 shrink-0 rounded-full ${dotColor}`} />
                <span className="text-[10.5px] font-bold text-gray-700 truncate flex-1 leading-tight">
                  {lastName}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // 週・日ビュー用のカスタムイベントコンポーネント
  const CustomEvent = ({ event }: { event: any }) => {
    if (event.resource?.kind === "room_rental") {
      return (
        <div className="flex flex-col h-full overflow-hidden leading-tight p-0.5">
          <div className="font-mono font-bold text-[10px] truncate text-purple-700">
            {event.resource.timeRange}
          </div>
          <div className="font-black text-[11px] truncate text-purple-900">
            箱貸し
          </div>
        </div>
      );
    }

    const title = event.title || "";
    const [name, content] = title.split("\n");
    const lastName = name.split(/[ 　]/)[0];

    return (
      <div className="flex flex-col h-full overflow-hidden leading-tight p-0.5">
        <div className="font-bold text-[11px] truncate">{lastName}</div>
        {content && <div className="text-[9px] opacity-80 truncate">{content}</div>}
      </div>
    );
  };

  // 2. カスタムツールバー（横並び + 凡例）
  const CustomToolbar = (toolbar: any) => {
    const goToBack = () => toolbar.onNavigate("PREV");
    const goToNext = () => toolbar.onNavigate("NEXT");
    const goToToday = () => toolbar.onNavigate("TODAY");

    return (
      <div className="flex flex-col gap-3 mb-4 px-1">
        {/* メインアクション行 */}
        <div className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar pb-1">
          {/* ナビゲーション */}
          <div className="flex bg-gray-100 p-0.5 rounded-lg border shrink-0">
            <button
              onClick={goToBack}
              className="px-3 py-1 text-xs font-bold hover:bg-white rounded-md transition-all active:scale-95"
            >
              前
            </button>
            <button
              onClick={goToToday}
              className="px-3 py-1 text-xs font-bold hover:bg-white rounded-md transition-all active:scale-95 border-x"
            >
              今日
            </button>
            <button
              onClick={goToNext}
              className="px-3 py-1 text-xs font-bold hover:bg-white rounded-md transition-all active:scale-95"
            >
              次
            </button>
          </div>

          {/* 日付表示 */}
          <div className="text-sm font-black text-gray-800 tracking-tight whitespace-nowrap">
            {toolbar.label}
          </div>

          {/* ビュー切り替え */}
          <div className="flex bg-gray-100 p-0.5 rounded-lg border shrink-0">
            <button
              onClick={() => toolbar.onView("month")}
              className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${toolbar.view === "month" ? "bg-[var(--salon-purple)] text-white shadow-sm" : "hover:bg-white text-gray-600"}`}
            >
              月
            </button>
            <button
              onClick={() => toolbar.onView("week")}
              className={`px-2 py-1 text-xs font-bold rounded-md transition-all border-x ${toolbar.view === "week" ? "bg-[var(--salon-purple)] text-white shadow-sm" : "hover:bg-white text-gray-600"}`}
            >
              週
            </button>
            <button
              onClick={() => toolbar.onView("day")}
              className={`px-3 py-1 text-xs font-bold rounded-md transition-all ${toolbar.view === "day" ? "bg-[var(--salon-purple)] text-white shadow-sm" : "hover:bg-white text-gray-600"}`}
            >
              日
            </button>
          </div>
        </div>

        {/* 凡例 (Legend) */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-1">
          <div
            className={cn(
              "flex items-center gap-1.5 cursor-pointer px-2 py-1 rounded-md transition-all hover:bg-gray-100",
              !filterType ? "bg-gray-100 ring-1 ring-gray-200" : "opacity-40"
            )}
            onClick={() => setFilterType(null)}
          >
            <span className="text-[10px] font-black text-gray-700">全部</span>
          </div>
          <div
            className={cn(
              "flex items-center gap-1.5 cursor-pointer px-2 py-1 rounded-md transition-all hover:bg-green-50",
              filterType === "377e02bb-7aea-4eb7-9328-ee9d57ec85e1"
                ? "bg-green-50 ring-1 ring-green-200"
                : filterType
                  ? "opacity-40"
                  : ""
            )}
            onClick={() =>
              setFilterType((prev) =>
                prev === "377e02bb-7aea-4eb7-9328-ee9d57ec85e1"
                  ? null
                  : "377e02bb-7aea-4eb7-9328-ee9d57ec85e1"
              )
            }
          >
            <div className="w-3 h-3 rounded-full bg-green-500 border-2 border-green-200"></div>
            <span className="text-[10px] font-black text-gray-500">須原</span>
          </div>
          <div
            className={cn(
              "flex items-center gap-1.5 cursor-pointer px-2 py-1 rounded-md transition-all hover:bg-sky-50",
              filterType === "280b61fe-3b23-44ab-91d0-08916f07c88f"
                ? "bg-sky-50 ring-1 ring-sky-200"
                : filterType
                  ? "opacity-40"
                  : ""
            )}
            onClick={() =>
              setFilterType((prev) =>
                prev === "280b61fe-3b23-44ab-91d0-08916f07c88f"
                  ? null
                  : "280b61fe-3b23-44ab-91d0-08916f07c88f"
              )
            }
          >
            <div className="w-3 h-3 rounded-full bg-sky-500 border-2 border-sky-200"></div>
            <span className="text-[10px] font-black text-gray-500">大谷</span>
          </div>
          <div
            className={cn(
              "flex items-center gap-1.5 cursor-pointer px-2 py-1 rounded-md transition-all hover:bg-purple-50",
              filterType === "room_rental"
                ? "bg-purple-50 ring-1 ring-purple-300"
                : filterType
                  ? "opacity-40"
                  : ""
            )}
            onClick={() =>
              setFilterType((prev) => (prev === "room_rental" ? null : "room_rental"))
            }
          >
            <div className="w-3 h-3 rounded-full bg-purple-600 border-2 border-purple-200"></div>
            <span className="text-[10px] font-black text-purple-700">箱貸し</span>
          </div>
          <div
            className={cn(
              "flex items-center gap-1.5 cursor-pointer px-2 py-1 rounded-md transition-all hover:bg-red-50",
              filterType === "cancel"
                ? "bg-red-50 ring-1 ring-red-200"
                : filterType
                  ? "opacity-40"
                  : ""
            )}
            onClick={() =>
              setFilterType((prev) => (prev === "cancel" ? null : "cancel"))
            }
          >
            <div className="w-3 h-3 rounded-full bg-red-500 border-2 border-red-200"></div>
            <span className="text-[10px] font-black text-gray-500">キャンセル</span>
          </div>
          <div
            className={cn(
              "flex items-center gap-1.5 cursor-pointer px-2 py-1 rounded-md transition-all hover:bg-purple-50",
              filterType === "default"
                ? "bg-purple-50 ring-1 ring-purple-200"
                : filterType
                  ? "opacity-40"
                  : ""
            )}
            onClick={() =>
              setFilterType((prev) => (prev === "default" ? null : "default"))
            }
          >
            <div className="w-3 h-3 rounded-full bg-purple-400 border-2 border-purple-200"></div>
            <span className="text-[10px] font-black text-gray-500">その他</span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* 上部アクションボタン行 */}
      <div className="flex flex-wrap justify-end items-center gap-2 mb-2 pr-2 shrink-0">
        {isOwner && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => openCreateRentalModal()}
            className="border-purple-500 bg-purple-50/70 text-purple-700 hover:bg-purple-100 font-black h-9 px-3.5 rounded-lg shadow-sm"
          >
            <Building2 className="h-4 w-4 mr-1.5" />
            箱貸し登録
          </Button>
        )}
        <LoadingLink href="/treatments/new-sheet">
          <Button
            size="sm"
            variant="outline"
            className="border-[var(--salon-purple)] text-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/5 font-black h-9 px-4 rounded-lg shadow-sm"
          >
            <FilePlus className="h-4 w-4 mr-1.5" />
            施術シート登録
          </Button>
        </LoadingLink>
        <LoadingLink href="/treatments/new">
          <Button
            size="sm"
            className="bg-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/90 text-white font-black h-9 px-4 rounded-lg shadow-md border-none"
          >
            <Plus className="h-4 w-4 mr-1.5" />
            新規予約登録
          </Button>
        </LoadingLink>
      </div>

      {/* オーナー向け：DBテーブル未作成時の案内 */}
      {isOwner && roomRentalsTableMissing && (
        <div className="mb-2 mx-1 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-2 shrink-0">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
          <span>
            箱貸し機能を有効にするには、Supabase の SQL Editor で{" "}
            <code className="bg-amber-100 px-1 py-0.5 rounded">add_room_rentals.sql</code>{" "}
            を実行してください。
          </span>
        </div>
      )}

      <div className="flex-1 w-full flex flex-col lg:flex-row gap-3 relative lg:overflow-hidden min-h-0">
        {isLoading && <LoadingSpinner />}
        <style jsx global>{`
          /* TimeTree風カスタム設定 */
          .rbc-month-view .rbc-event {
            display: none !important;
          }
          .rbc-month-view .rbc-show-more {
            display: none !important;
          }

          .rbc-month-view {
            border-color: var(--color-zinc-100);
            border-radius: 8px;
            border: none !important;
          }

          .rbc-month-row {
            border-top: 1px solid #f1f1f1 !important;
            overflow: hidden !important;
          }
          .rbc-day-bg {
            border-left: 1px solid #f1f1f1 !important;
          }
          .rbc-header {
            padding: 4px;
            font-weight: 800;
            font-size: 0.7rem;
            border-bottom: 1px solid #f1f1f1 !important;
            border-left: 1px solid #f1f1f1 !important;
          }
          .rbc-header:first-child {
            border-left: none !important;
          }

          /* 土日のヘッダー色 */
          .rbc-header:nth-child(1) {
            color: #ef4444;
          } /* 日 */
          .rbc-header:nth-child(7) {
            color: #3b82f6;
          } /* 土 */

          .rbc-off-range-bg {
            background-color: #fafafa !important;
          }
          .rbc-today {
            background-color: rgba(149, 21, 179, 0.03) !important;
          }

          /* セル内部をスクロール可能にするための安全なCSS */
          .rbc-month-view .rbc-row-content {
            height: 100%;
            display: flex;
            flex-direction: column;
            z-index: 1;
            pointer-events: none; /* 下の背景クリックを透過させるため */
          }
          .rbc-month-view .rbc-row-content > .rbc-row:first-child {
            flex: 1;
            height: 100%;
          }
          .rbc-month-view .rbc-date-cell {
            padding: 0 !important;
            pointer-events: auto; /* イベントクリックを有効化 */
            height: 100%;
            overflow-y: auto;
            scrollbar-width: none; /* Firefox */
          }
          .rbc-month-view .rbc-date-cell::-webkit-scrollbar {
            display: none;
          } /* Chrome, Safari */

          .rbc-toolbar {
            display: none;
          } /* デフォルトのツールバーを隠す */

          .no-scrollbar::-webkit-scrollbar {
            display: none;
          }
          .no-scrollbar {
            -ms-overflow-style: none;
            scrollbar-width: none;
          }
        `}</style>

        {/* 左側：カレンダーエリア */}
        <div className="w-full lg:flex-1 bg-white dark:bg-zinc-950 p-1 sm:p-2 rounded-xl border shadow-sm flex flex-col overflow-hidden h-[540px] sm:h-[620px] lg:h-full shrink-0">
          <Calendar
            localizer={localizer}
            events={filteredEvents}
            startAccessor="start"
            endAccessor="end"
            style={{ flex: 1, minHeight: "480px" }}
            views={["month", "week", "day"]}
            view={view}
            date={date}
            onView={(v) => setView(v)}
            onNavigate={(d) => setDate(d)}
            onSelectEvent={handleSelectEvent}
            eventPropGetter={eventStyleGetter}
            dayPropGetter={dayPropGetter}
            components={{
              toolbar: CustomToolbar,
              event: CustomEvent,
              month: {
                dateHeader: CustomDateHeader,
              },
            }}
            culture="ja"
            messages={{
              next: "次",
              previous: "前",
              today: "今日",
              month: "月",
              week: "週",
              day: "日",
              agenda: "一覧",
              noEventsInRange: "なし",
              showMore: (count) => `+${count}`,
            }}
            onSelectSlot={({ start, action }) => {
              if (action === "click") {
                const dayEvents = filteredEvents.filter(
                  (e) =>
                    e.start.getDate() === start.getDate() &&
                    e.start.getMonth() === start.getMonth() &&
                    e.start.getFullYear() === start.getFullYear()
                );

                // イベントを時間順にソート
                dayEvents.sort((a, b) => a.start.getTime() - b.start.getTime());

                if (dayEvents.length >= 1) {
                  setSelectedDay(start);
                  setSelectedDayEvents(dayEvents);
                }
              }
            }}
            selectable={true}
          />
        </div>

        {/* 右側（スマホでは下側）：当月の予約リスト */}
        <div className="w-full lg:w-[320px] xl:w-[360px] bg-white dark:bg-zinc-950 rounded-xl border shadow-sm flex flex-col lg:overflow-hidden shrink-0">
          <div className="px-4 py-3 border-b bg-gray-50/80 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-2">
              <CalendarDays className="w-4 h-4 text-[var(--salon-purple)]" />
              <h3 className="text-sm font-black text-gray-800">
                {format(date, "yyyy年M月", { locale: ja })}の予約一覧
              </h3>
            </div>
            <Badge variant="secondary" className="font-bold text-xs bg-white border">
              {currentMonthEvents.length}件
            </Badge>
          </div>

          <div className="lg:flex-1 lg:overflow-y-auto divide-y divide-gray-100">
            {currentMonthEvents.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-gray-400">
                <p className="text-xs font-bold">この月の予約はありません</p>
              </div>
            ) : (
              (() => {
                const renderEventRow = (event: any) => {
                  const t = event.resource;
                  const isToday = t.isToday;
                  const isCompleted = t.isCompleted;

                  const dayOfWeek = event.start.getDay();
                  const isHoliday = !!JapaneseHolidays.isHoliday(event.start);
                  const dateColor =
                    isHoliday || dayOfWeek === 0
                      ? "text-red-500"
                      : dayOfWeek === 6
                        ? "text-blue-500"
                        : "text-gray-700";

                  // 箱貸し行の表示
                  if (t.kind === "room_rental") {
                    return (
                      <div
                        key={event.id}
                        onClick={() => handleSelectEvent(event)}
                        className={cn(
                          "flex items-center justify-between px-3.5 py-2.5 transition-colors cursor-pointer",
                          isToday && !isCompleted
                            ? "bg-purple-100/70 border-l-4 border-l-purple-600 pl-2.5 shadow-sm hover:bg-purple-100"
                            : isToday && isCompleted
                              ? "bg-purple-50/40 border-l-4 border-l-purple-300 pl-2.5 opacity-45 hover:opacity-70"
                              : isCompleted || t.isPast
                                ? "opacity-35 bg-purple-50/30 hover:opacity-65"
                                : "bg-purple-50/50 hover:bg-purple-50"
                        )}
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="shrink-0 w-[68px]">
                            <span
                              className={cn(
                                "text-xs font-black",
                                isToday && !isCompleted ? "text-purple-700" : dateColor
                              )}
                            >
                              {format(event.start, "M/d(E)", { locale: ja })}
                            </span>
                          </div>

                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="w-2 h-2 rounded-full shrink-0 bg-purple-600" />
                            <div className="flex flex-col min-w-0 leading-tight">
                              <span className="text-[11px] font-bold font-mono text-purple-700 truncate">
                                {t.timeRange}
                              </span>
                              <span className="text-xs font-black text-purple-900 truncate">
                                箱貸し
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 ml-1">
                          {isToday && !isCompleted && (
                            <span className="text-[10px] font-black text-white bg-purple-600 px-2 py-0.5 rounded-full shadow-sm">
                              本日
                            </span>
                          )}
                          {isToday && isCompleted && (
                            <span className="text-[10px] font-bold text-gray-500 bg-gray-200 px-1.5 py-0.5 rounded">
                              本日済
                            </span>
                          )}
                          {isOwner && (
                            <Pencil className="w-3.5 h-3.5 text-purple-400" />
                          )}
                        </div>
                      </div>
                    );
                  }

                  const staffId = t.staff?.id || "default";
                  const isCancelled = t.status === "キャンセル";

                  let dotColor = "bg-purple-400";
                  if (isCancelled) dotColor = "bg-red-500";
                  else if (staffId === "280b61fe-3b23-44ab-91d0-08916f07c88f")
                    dotColor = "bg-sky-500";
                  else if (staffId === "377e02bb-7aea-4eb7-9328-ee9d57ec85e1")
                    dotColor = "bg-green-500";

                  return (
                    <div
                      key={event.id}
                      onClick={() => handleSelectEvent(event)}
                      className={cn(
                        "flex items-center justify-between px-3.5 py-2.5 transition-colors cursor-pointer",
                        isCancelled
                          ? "opacity-30 bg-red-50/20 hover:opacity-50"
                          : isToday && !isCompleted
                            ? "bg-[var(--salon-purple)]/[0.08] border-l-4 border-l-[var(--salon-purple)] pl-2.5 shadow-sm hover:bg-[var(--salon-purple)]/[0.12]"
                            : isToday && isCompleted
                              ? "bg-[var(--salon-purple)]/[0.03] border-l-4 border-l-[var(--salon-purple)]/40 pl-2.5 opacity-45 hover:opacity-70"
                              : isCompleted || t.isPast
                                ? "opacity-30 bg-gray-50/40 hover:opacity-60"
                                : "hover:bg-gray-50"
                      )}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        {/* 日時 */}
                        <div className="flex items-baseline gap-1.5 shrink-0 w-[108px]">
                          <span
                            className={cn(
                              "text-xs font-black",
                              isToday && !isCompleted
                                ? "text-[var(--salon-purple)]"
                                : dateColor
                            )}
                          >
                            {format(event.start, "M/d(E)", { locale: ja })}
                          </span>
                          <span
                            className={cn(
                              "text-xs font-bold font-mono",
                              isToday && !isCompleted
                                ? "text-[var(--salon-purple)] font-black"
                                : "text-gray-500"
                            )}
                          >
                            {t.visit_time ? t.visit_time.substring(0, 5) : "--:--"}
                          </span>
                        </div>

                        {/* スタッフ色ドット + お客様名 */}
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <span
                            className={cn("w-2 h-2 rounded-full shrink-0", dotColor)}
                          />
                          <span
                            className={cn(
                              "text-xs font-black truncate",
                              t.isUnfinished
                                ? "text-orange-600"
                                : isToday && !isCompleted
                                  ? "text-[var(--salon-purple)] text-[13px]"
                                  : "text-gray-800",
                              isCancelled ? "line-through text-gray-400" : ""
                            )}
                          >
                            {t.customers?.name || "未登録"} 様
                          </span>
                        </div>
                      </div>

                      {/* ステータスバッジ（今日・未入力・キャンセル時） */}
                      {isToday && !isCancelled && !isCompleted && (
                        <span className="text-[10px] font-black text-white bg-[var(--salon-purple)] px-2 py-0.5 rounded-full shrink-0 ml-1 shadow-sm">
                          本日
                        </span>
                      )}
                      {isToday && !isCancelled && isCompleted && (
                        <span className="text-[10px] font-bold text-gray-500 bg-gray-200 px-1.5 py-0.5 rounded shrink-0 ml-1">
                          本日済
                        </span>
                      )}
                      {t.isUnfinished && (
                        <span className="text-[10px] font-bold text-orange-600 bg-orange-50 border border-orange-200 px-1.5 py-0.5 rounded shrink-0 ml-1">
                          未入力
                        </span>
                      )}
                      {isCancelled && (
                        <span className="text-[10px] font-bold text-red-600 bg-red-50 px-1.5 py-0.5 rounded shrink-0 ml-1">
                          キャン
                        </span>
                      )}
                    </div>
                  );
                };

                return (
                  <>
                    {upcomingMonthEvents.map(renderEventRow)}
                    {upcomingMonthEvents.length > 0 && doneMonthEvents.length > 0 && (
                      <div className="px-3.5 py-1.5 bg-gray-100/80 text-[10px] font-black text-gray-400 flex items-center justify-between">
                        <span>消化済み・過去の予約</span>
                        <span>{doneMonthEvents.length}件</span>
                      </div>
                    )}
                    {doneMonthEvents.map(renderEventRow)}
                  </>
                );
              })()
            )}
          </div>
        </div>

        {/* 同日複数予約の一覧ダイアログ */}
        <Dialog
          open={!!selectedDayEvents}
          onOpenChange={(open) => {
            if (!open) setSelectedDayEvents(null);
          }}
        >
          <DialogContent className="sm:max-w-[400px] p-0 overflow-hidden">
            <DialogHeader className="bg-gray-50 p-4 border-b border-gray-100">
              <DialogTitle className="flex items-center gap-2 text-lg font-black text-gray-800">
                {selectedDay
                  ? format(selectedDay, "yyyy年M月d日 (E)", { locale: ja })
                  : ""}
                <span className="text-sm font-bold text-gray-400">の予定一覧</span>
              </DialogTitle>
            </DialogHeader>
            <div className="p-4 max-h-[60vh] overflow-y-auto space-y-3 bg-white">
              {selectedDayEvents?.map((event) => {
                const t = event.resource;

                // 箱貸しカード
                if (t.kind === "room_rental") {
                  return (
                    <div
                      key={event.id}
                      onClick={() => {
                        if (isOwner) {
                          setSelectedDayEvents(null);
                          openEditRentalModal(t.rental);
                        }
                      }}
                      className={cn(
                        "flex flex-col p-4 rounded-xl border border-purple-200 bg-purple-50/70 transition-all",
                        isOwner
                          ? "cursor-pointer hover:border-purple-400 hover:shadow-md active:scale-[0.98]"
                          : "cursor-default",
                        t.isPast ? "opacity-75" : ""
                      )}
                    >
                      <div className="flex items-center justify-between mb-2">
                        <div className="bg-purple-600 text-white px-2.5 py-1 rounded-md text-sm font-black font-mono flex items-center gap-1.5 shadow-xs">
                          <Clock className="w-3.5 h-3.5" />
                          {t.timeRange}
                        </div>
                        {isOwner && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-700 bg-white px-2 py-0.5 rounded-md border border-purple-200">
                            <Pencil className="w-3 h-3" />
                            編集
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <Building2 className="w-4 h-4 text-purple-600" />
                        <span className="text-base font-black text-purple-900">
                          箱貸し
                        </span>
                      </div>
                    </div>
                  );
                }

                const isCancelled = t.status === "キャンセル";

                // 施術内容の構築
                let displayContent = "";
                const courseName = t.contracts?.course_name;
                const reserved = t.reserved_content;
                if (courseName) {
                  displayContent = courseName;
                } else if (reserved) {
                  displayContent = reserved;
                } else if (t.treatment_details && t.treatment_details.length > 0) {
                  const parts = t.treatment_details.map((d: any) => d.body_part);
                  displayContent = parts.join("、");
                } else {
                  displayContent = `(${t.visit_count}回目)`;
                }

                return (
                  <div
                    key={event.id}
                    onClick={() => {
                      setSelectedDayEvents(null);
                      handleSelectEvent(event);
                    }}
                    className={cn(
                      "flex flex-col p-4 rounded-xl border transition-all cursor-pointer active:scale-[0.98]",
                      isCancelled
                        ? "bg-red-50/50 border-red-100 hover:border-red-200"
                        : t.isPast
                          ? "bg-gray-50 border-gray-200 hover:border-gray-300"
                          : "bg-white shadow-sm border-gray-200 hover:border-[var(--salon-purple)]/50 hover:shadow-md"
                    )}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <div className="bg-[var(--salon-purple)]/10 text-[var(--salon-purple)] px-2 py-1 rounded-md text-sm font-black flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5" />
                          {t.visit_time ? t.visit_time.substring(0, 5) : "時間未定"}
                        </div>
                        {t.staff?.name && (
                          <span className="text-xs font-bold text-gray-600 bg-gray-100 px-2 py-1 rounded-md border border-gray-200">
                            担当: {t.staff.name}
                          </span>
                        )}
                        {isCancelled && (
                          <span className="text-[10px] font-bold text-red-600 bg-red-100 px-1.5 py-0.5 rounded">
                            キャンセル
                          </span>
                        )}
                        {t.isUnfinished && (
                          <span className="text-[10px] font-bold text-orange-600 bg-orange-100 border border-orange-200 px-1.5 py-0.5 rounded">
                            未入力
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 mb-1">
                      <User
                        className={cn(
                          "w-4 h-4",
                          t.isUnfinished ? "text-orange-500" : "text-gray-400"
                        )}
                      />
                      <span
                        className={cn(
                          "text-base font-black",
                          t.isUnfinished ? "text-orange-600" : "text-gray-800"
                        )}
                      >
                        {t.isUnfinished && "【未入力】"}{" "}
                        {t.customers?.name || "お名前未登録"} 様
                      </span>
                    </div>

                    <div className="text-sm font-bold text-gray-500 pl-6 line-clamp-2 leading-snug">
                      {displayContent}
                    </div>
                  </div>
                );
              })}

              {isOwner && selectedDay && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const target = selectedDay;
                    setSelectedDayEvents(null);
                    openCreateRentalModal(target);
                  }}
                  className="w-full border-dashed border-purple-300 text-purple-700 hover:bg-purple-50 font-black h-10"
                >
                  <Plus className="w-4 h-4 mr-1.5" />
                  この日に箱貸しを登録
                </Button>
              )}
            </div>
          </DialogContent>
        </Dialog>

        {/* オーナー専用：箱貸し登録・編集モーダル */}
        {isOwner && (
          <Dialog
            open={rentalModalOpen}
            onOpenChange={(open) => {
              if (!isSavingRental) {
                setRentalModalOpen(open);
                if (!open) setConfirmDelete(false);
              }
            }}
          >
            <DialogContent className="sm:max-w-[380px] p-0 overflow-hidden">
              <DialogHeader className="bg-purple-50 p-4 border-b border-purple-100">
                <DialogTitle className="flex items-center gap-2 text-base font-black text-purple-900">
                  <Building2 className="w-4 h-4 text-purple-600" />
                  {editingRental ? "箱貸し予定の編集" : "箱貸し予定の登録"}
                </DialogTitle>
              </DialogHeader>

              <form onSubmit={handleSaveRental} className="p-4 space-y-4 bg-white">
                <div className="space-y-1.5">
                  <Label className="text-xs font-black text-gray-700">日付</Label>
                  <Input
                    type="date"
                    value={rentalDate}
                    onChange={(e) => setRentalDate(e.target.value)}
                    required
                    className="h-11 bg-white rounded-lg font-bold"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label className="text-xs font-black text-gray-700">開始時刻</Label>
                    <Input
                      type="time"
                      value={rentalStartTime}
                      onChange={(e) => setRentalStartTime(e.target.value)}
                      required
                      className="h-11 bg-white rounded-lg font-bold font-mono"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-xs font-black text-gray-700">終了時刻</Label>
                    <Input
                      type="time"
                      value={rentalEndTime}
                      onChange={(e) => setRentalEndTime(e.target.value)}
                      required
                      className="h-11 bg-white rounded-lg font-bold font-mono"
                    />
                  </div>
                </div>

                {/* 表示プレビュー */}
                <div className="rounded-lg border border-purple-200 bg-purple-50/70 px-3 py-2.5 flex items-center gap-2.5">
                  <div className="w-2.5 h-2.5 rounded-full bg-purple-600 shrink-0" />
                  <div className="flex flex-col leading-tight">
                    <span className="text-xs font-bold font-mono text-purple-700">
                      {rentalStartTime || "--:--"}〜{rentalEndTime || "--:--"}
                    </span>
                    <span className="text-sm font-black text-purple-900">箱貸し</span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-100">
                  {editingRental ? (
                    <Button
                      type="button"
                      variant={confirmDelete ? "destructive" : "outline"}
                      size="sm"
                      disabled={isSavingRental}
                      onClick={handleDeleteRental}
                      className={cn(
                        "font-black",
                        !confirmDelete &&
                          "border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                      )}
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1" />
                      {confirmDelete ? "本当に削除する" : "削除"}
                    </Button>
                  ) : (
                    <div />
                  )}

                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={isSavingRental}
                      onClick={() => setRentalModalOpen(false)}
                      className="font-bold text-gray-500"
                    >
                      キャンセル
                    </Button>
                    <Button
                      type="submit"
                      size="sm"
                      disabled={isSavingRental}
                      className="bg-purple-600 hover:bg-purple-700 text-white font-black px-5"
                    >
                      {isSavingRental ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : editingRental ? (
                        "更新する"
                      ) : (
                        "登録する"
                      )}
                    </Button>
                  </div>
                </div>
              </form>
            </DialogContent>
          </Dialog>
        )}

        {/* スタッフ向け：箱貸し予定の閲覧専用モーダル */}
        {!isOwner && (
          <Dialog
            open={!!viewingRental}
            onOpenChange={(open) => {
              if (!open) setViewingRental(null);
            }}
          >
            <DialogContent className="sm:max-w-[340px] p-0 overflow-hidden">
              <DialogHeader className="bg-purple-50 p-4 border-b border-purple-100">
                <DialogTitle className="flex items-center gap-2 text-base font-black text-purple-900">
                  <Building2 className="w-4 h-4 text-purple-600" />
                  箱貸し予定
                </DialogTitle>
              </DialogHeader>
              {viewingRental && (
                <div className="p-5 bg-white space-y-3">
                  <div className="text-xs font-bold text-gray-500">
                    {format(
                      new Date(`${viewingRental.rental_date}T00:00:00`),
                      "yyyy年M月d日 (E)",
                      { locale: ja }
                    )}
                  </div>
                  <div className="rounded-xl border border-purple-200 bg-purple-50/70 p-4 space-y-1">
                    <div className="text-sm font-black font-mono text-purple-700 flex items-center gap-1.5">
                      <Clock className="w-4 h-4" />
                      {formatRentalTimeRange(
                        viewingRental.start_time,
                        viewingRental.end_time
                      )}
                    </div>
                    <div className="text-lg font-black text-purple-900 pl-5">
                      箱貸し
                    </div>
                  </div>
                  <p className="text-[11px] text-gray-400 font-bold">
                    ※ 登録・変更・削除はオーナーのみ可能です
                  </p>
                </div>
              )}
            </DialogContent>
          </Dialog>
        )}
      </div>
    </>
  );
}
