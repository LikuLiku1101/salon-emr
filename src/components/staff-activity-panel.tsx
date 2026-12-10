"use client";

import { useState, useMemo } from "react";
import {
  Shield,
  FileEdit,
  MessageCircle,
  Calendar,
  UserPlus,
  Trash2,
  FileText,
  CheckCircle2,
  AlertTriangle,
  History,
} from "lucide-react";
import { LoadingLink } from "@/components/loading-link";
import type { StaffActivityItem } from "@/lib/activity-log";
import { cn } from "@/lib/utils";

interface StaffActivityPanelProps {
  items: StaffActivityItem[];
  todayStr: string;
  yesterdayStr: string;
  tableMissing?: boolean;
  title?: string;
}

function formatActivityTimeJst(iso: string, todayStr: string, yesterdayStr: string): string {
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

function getActorColor(name: string): string {
  if (name.includes("大谷")) return "bg-sky-50 text-sky-700 border-sky-200";
  if (name.includes("須原")) return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (name.includes("守屋")) return "bg-purple-50 text-[var(--salon-purple)] border-purple-200";
  return "bg-slate-100 text-slate-700 border-slate-200";
}

function getActionIcon(actionType: string) {
  switch (actionType) {
    case "line_send":
      return <MessageCircle className="w-3.5 h-3.5 text-[#06C755] shrink-0" />;
    case "booking_create":
      return <Calendar className="w-3.5 h-3.5 text-[var(--salon-purple)] shrink-0" />;
    case "customer_create":
    case "customer_update":
      return <UserPlus className="w-3.5 h-3.5 text-teal-600 shrink-0" />;
    case "treatment_delete":
    case "customer_delete":
    case "line_delete":
      return <Trash2 className="w-3.5 h-3.5 text-red-500 shrink-0" />;
    case "receipt_send":
      return <FileText className="w-3.5 h-3.5 text-[#144257] shrink-0" />;
    case "invoice_approve":
      return <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />;
    case "invoice_revision":
      return <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />;
    default:
      return <FileEdit className="w-3.5 h-3.5 text-indigo-600 shrink-0" />;
  }
}

export function StaffActivityPanel({
  items,
  todayStr,
  yesterdayStr,
  tableMissing = false,
  title = "スタッフ操作履歴",
}: StaffActivityPanelProps) {
  const [selectedStaff, setSelectedStaff] = useState<string>("all");

  const staffNames = useMemo(() => {
    const set = new Set<string>();
    items.forEach((i) => {
      if (i.actorName) set.add(i.actorName);
    });
    return Array.from(set);
  }, [items]);

  const filteredItems = useMemo(() => {
    if (selectedStaff === "all") return items;
    return items.filter((i) => i.actorName === selectedStaff);
  }, [items, selectedStaff]);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History className="h-5 w-5 text-slate-700" />
          <h2 className="text-lg sm:text-xl font-black text-gray-900">{title}</h2>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-900 text-amber-300 text-[10px] font-black">
            <Shield className="w-3 h-3" />
            オーナー専用
          </span>
        </div>

        {/* スタッフ絞り込みピル */}
        {staffNames.length > 1 && (
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setSelectedStaff("all")}
              className={cn(
                "px-2.5 py-1 rounded-full text-[11px] font-black border transition-colors",
                selectedStaff === "all"
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
              )}
            >
              全員
            </button>
            {staffNames.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setSelectedStaff(name)}
                className={cn(
                  "px-2.5 py-1 rounded-full text-[11px] font-black border transition-colors",
                  selectedStaff === name
                    ? "bg-slate-900 text-white border-slate-900"
                    : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50"
                )}
              >
                {name}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {tableMissing && (
          <div className="px-4 py-2 bg-amber-50 border-b border-amber-200 text-[11px] font-bold text-amber-900">
            ※現在は既存データから簡易表示中です。Supabaseで <code>add_staff_activity_logs.sql</code> を実行すると全スタッフ操作が100%正確に記録されます。
          </div>
        )}

        {filteredItems.length > 0 ? (
          <ul className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
            {filteredItems.map((item) => {
              const timeLabel = formatActivityTimeJst(item.createdAt, todayStr, yesterdayStr);
              const customerHref = item.targetCustomerId
                ? `/customers/${item.targetCustomerId}`
                : item.targetUrl;

              const particle =
                item.actionType === "line_send" || item.actionType === "receipt_send"
                  ? " に "
                  : item.actionType === "customer_create"
                  ? " を "
                  : " の ";

              return (
                <li
                  key={item.id}
                  className="px-4 py-2.5 hover:bg-slate-50/80 transition-colors"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="mt-1">{getActionIcon(item.actionType)}</div>

                    <div className="min-w-0 flex-1 text-xs sm:text-[13px] text-gray-800 leading-snug">
                      <span
                        className={cn(
                          "inline-block px-1.5 py-0.5 rounded border text-[10px] font-black mr-1.5 align-middle",
                          getActorColor(item.actorName)
                        )}
                      >
                        {item.actorName}
                      </span>
                      <span className="font-bold text-gray-600">さんが </span>
                      {item.targetCustomerName && customerHref ? (
                        <>
                          <LoadingLink
                            href={customerHref}
                            className="font-black text-[var(--salon-purple)] hover:underline underline-offset-2"
                          >
                            {item.targetCustomerName}
                            {item.targetCustomerName === "お客様" ||
                            item.targetCustomerName.includes("未連携")
                              ? ""
                              : "様"}
                          </LoadingLink>
                          <span className="font-medium">{particle}</span>
                        </>
                      ) : item.targetCustomerName ? (
                        <>
                          <span className="font-black text-gray-900">
                            {item.targetCustomerName}
                            {item.targetCustomerName === "お客様" ||
                            item.targetCustomerName.includes("未連携")
                              ? ""
                              : "様"}
                          </span>
                          <span className="font-medium">{particle}</span>
                        </>
                      ) : null}

                      {item.targetUrl && item.targetUrl !== customerHref ? (
                        <LoadingLink
                          href={item.targetUrl}
                          className="font-medium text-gray-800 hover:text-[var(--salon-purple)] hover:underline"
                        >
                          {item.summary}
                        </LoadingLink>
                      ) : (
                        <span className="font-medium text-gray-800">{item.summary}</span>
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
          <div className="p-8 text-center space-y-1">
            <History className="w-7 h-7 text-slate-200 mx-auto" />
            <p className="text-xs font-bold text-slate-400">
              直近のスタッフ操作履歴はまだありません
            </p>
          </div>
        )}
      </div>
    </section>
  );
}
