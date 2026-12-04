"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { ChevronDown, ListOrdered, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";

export interface MonthlyTreatmentRow {
  id: string;
  visitDate: string;
  dateLabel: string;
  customerName: string;
  content: string;
  paymentType: string;
  paymentMethod: string;
  visitCount: number | string;
  paymentAmount: number;
  salesAmount: number;
  staffName: string;
  isActual: boolean;
  isCancelled: boolean;
}

export function MonthlyTreatmentsAccordion({
  year,
  month,
  rows,
  totalSales,
  averageSpend,
  activeTab,
  isCashBasis = false,
}: {
  year: number;
  month: number;
  rows: MonthlyTreatmentRow[];
  totalSales: number;
  averageSpend: number;
  activeTab: "actual" | "projected";
  isCashBasis?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [staffFilter, setStaffFilter] = useState<string>("ALL");

  const staffNames = useMemo(() => {
    const set = new Set<string>();
    rows.forEach((r) => {
      if (r.staffName) set.add(r.staffName);
    });
    return Array.from(set);
  }, [rows]);

  const filteredRows = useMemo(() => {
    if (staffFilter === "ALL") return rows;
    return rows.filter((r) => r.staffName === staffFilter);
  }, [rows, staffFilter]);

  const filteredTotalSales = useMemo(
    () => filteredRows.reduce((sum, r) => sum + r.salesAmount, 0),
    [filteredRows]
  );

  const filteredAvg = useMemo(() => {
    const validCount = filteredRows.filter((r) => !r.isCancelled).length;
    return validCount > 0 ? Math.round(filteredTotalSales / validCount) : 0;
  }, [filteredRows, filteredTotalSales]);

  const getStaffBadgeStyle = (name: string) => {
    if (name.includes("大谷")) return "bg-emerald-50 text-emerald-700 border-emerald-200";
    if (name.includes("須原")) return "bg-purple-50 text-purple-700 border-purple-200";
    if (name.includes("守屋")) return "bg-slate-100 text-slate-700 border-slate-200";
    return "bg-gray-50 text-gray-600 border-gray-200";
  };

  return (
    <div className="border-t border-gray-100 pt-4">
      <button
        type="button"
        onClick={() => setIsOpen((v) => !v)}
        className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-xl bg-slate-50 hover:bg-slate-100/80 border border-gray-200/80 transition-colors text-left"
      >
        <div className="flex flex-wrap items-center gap-2.5">
          <ListOrdered className="w-4 h-4 text-[var(--salon-purple)] shrink-0" />
          <span className="text-sm font-black text-gray-900">
            {year}年{month}月の施術リスト
          </span>
          <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-600">
            {rows.length}件{activeTab === "projected" ? "（見込み含む）" : ""}
          </span>
          <span className="text-[11px] font-black px-2.5 py-0.5 rounded-full bg-purple-50 text-[var(--salon-purple)] border border-purple-100 tabular-nums">
            客単価 ¥{averageSpend.toLocaleString()}
          </span>
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <span className="text-xs font-black text-gray-600 tabular-nums">
            合計 ¥{totalSales.toLocaleString()}
          </span>
          <ChevronDown
            className={cn(
              "w-4 h-4 text-gray-500 transition-transform duration-200",
              isOpen && "rotate-180"
            )}
          />
        </div>
      </button>

      {isOpen && (
        <div className="mt-3 space-y-3">
          {/* 担当者フィルタ */}
          {staffNames.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setStaffFilter("ALL")}
                  className={cn(
                    "px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors",
                    staffFilter === "ALL"
                      ? "bg-slate-900 text-white border-slate-900"
                      : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
                  )}
                >
                  全員 ({rows.length})
                </button>
                {staffNames.map((name) => {
                  const cnt = rows.filter((r) => r.staffName === name).length;
                  return (
                    <button
                      key={name}
                      type="button"
                      onClick={() => setStaffFilter(name)}
                      className={cn(
                        "px-2.5 py-1 rounded-lg text-xs font-bold border transition-colors",
                        staffFilter === name
                          ? "bg-slate-900 text-white border-slate-900"
                          : "bg-white text-gray-600 border-gray-200 hover:bg-gray-50"
                      )}
                    >
                      {name} ({cnt})
                    </button>
                  );
                })}
              </div>
              {staffFilter !== "ALL" && (
                <div className="text-xs font-bold text-gray-500 tabular-nums">
                  {staffFilter}: 売上 ¥{filteredTotalSales.toLocaleString()} ／ 客単価 ¥{filteredAvg.toLocaleString()}
                </div>
              )}
            </div>
          )}

          {/* 施術一覧テーブル */}
          <div className="overflow-x-auto border border-gray-200 rounded-xl bg-white">
            <table className="w-full text-xs border-collapse whitespace-nowrap">
              <thead>
                <tr className="bg-slate-50 border-b border-gray-200 text-gray-600 font-black">
                  <th className="py-2 px-2.5 text-center border-r border-gray-200/70">日付</th>
                  <th className="py-2 px-2.5 text-left border-r border-gray-200/70">氏名</th>
                  <th className="py-2 px-2.5 text-left border-r border-gray-200/70">内容</th>
                  <th className="py-2 px-2 text-center border-r border-gray-200/70">支払形式</th>
                  <th className="py-2 px-2 text-center border-r border-gray-200/70">支払方法</th>
                  <th className="py-2 px-2 text-center border-r border-gray-200/70">回数</th>
                  <th className="py-2 px-2.5 text-right border-r border-gray-200/70">
                    {isCashBasis ? "実入金額" : "売上/回"}
                  </th>
                  <th className="py-2 px-2.5 text-right border-r border-gray-200/70">契約/支払額</th>
                  <th className="py-2 px-2.5 text-center">担当</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200/70">
                {filteredRows.map((r) => (
                  <tr
                    key={r.id}
                    className={cn(
                      "hover:bg-slate-50 transition-colors",
                      r.staffName.includes("大谷") && "bg-emerald-50/25",
                      !r.isActual && "opacity-75"
                    )}
                  >
                    <td className="py-2 px-2.5 text-center font-bold text-gray-700 border-r border-gray-100">
                      {r.dateLabel}
                    </td>
                    <td className="py-2 px-2.5 font-bold text-gray-900 border-r border-gray-100">
                      <Link
                        href={`/treatments/${r.id}`}
                        className="inline-flex items-center gap-1 hover:text-[var(--salon-purple)] hover:underline"
                      >
                        {r.customerName}
                        <ExternalLink className="w-3 h-3 opacity-40" />
                      </Link>
                    </td>
                    <td className="py-2 px-2.5 text-gray-700 max-w-[180px] truncate border-r border-gray-100">
                      {r.content}
                    </td>
                    <td className="py-2 px-2 text-center border-r border-gray-100">
                      <span
                        className={cn(
                          "inline-block px-1.5 py-0.5 rounded text-[10px] font-bold",
                          r.paymentType === "予定"
                            ? "bg-amber-50 text-amber-700"
                            : r.paymentType === "本日一括"
                            ? "bg-emerald-100 text-emerald-800"
                            : r.paymentType === "一括済" || r.paymentType === "一括"
                            ? "bg-indigo-50 text-indigo-700"
                            : r.paymentType === "キャンセル"
                            ? "bg-red-50 text-red-700"
                            : "bg-gray-100 text-gray-700"
                        )}
                      >
                        {r.paymentType}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-center text-gray-600 border-r border-gray-100">
                      {r.paymentMethod || "-"}
                    </td>
                    <td className="py-2 px-2 text-center tabular-nums text-gray-600 border-r border-gray-100">
                      {r.visitCount || "-"}
                    </td>
                    <td className="py-2 px-2.5 text-right font-black tabular-nums text-gray-900 border-r border-gray-100">
                      ¥{r.salesAmount.toLocaleString()}
                    </td>
                    <td className="py-2 px-2.5 text-right tabular-nums text-gray-500 border-r border-gray-100">
                      ¥{r.paymentAmount.toLocaleString()}
                    </td>
                    <td className="py-2 px-2.5 text-center">
                      <span
                        className={cn(
                          "inline-block px-2 py-0.5 rounded-full border text-[10px] font-bold",
                          getStaffBadgeStyle(r.staffName)
                        )}
                      >
                        {r.staffName}
                      </span>
                    </td>
                  </tr>
                ))}
                {filteredRows.length === 0 && (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-gray-400 font-bold">
                      対象の施術データはありません
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
