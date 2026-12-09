"use client";

import Link from "next/link";
import { Swords, TrendingUp, TrendingDown, Minus, X, Users } from "lucide-react";

export interface MonthlySummaryMetrics {
  year: number;
  month: number;
  totalSales: number;
  visitCount: number;
  averageSpend: number;
  totalPayroll: number;
  totalTransport: number;
  grossProfit: number;
  rentCost: number;
  machineCost: number;
  adExpense: number;
  operatingProfit: number;
  profitMargin: number;
  staffBreakdown: Array<{
    name: string;
    sales: number;
    days: number;
  }>;
}

interface VsComparisonPanelProps {
  current: MonthlySummaryMetrics;
  previous: MonthlySummaryMetrics;
  isCashBasis: boolean;
  activeTab: "actual" | "projected";
  closeHref: string;
}

function formatDiffYen(diff: number) {
  if (diff === 0) return "±¥0";
  return `${diff > 0 ? "+" : "-"}¥${Math.abs(diff).toLocaleString()}`;
}

function formatDiffPercent(curr: number, prev: number): string | null {
  if (prev === 0) {
    if (curr === 0) return "0.0%";
    return null;
  }
  const pct = ((curr - prev) / Math.abs(prev)) * 100;
  return `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`;
}

function DiffPill({
  diff,
  pctText,
  unit = "yen",
  invertGood = false,
}: {
  diff: number;
  pctText?: string | null;
  unit?: "yen" | "count" | "pt";
  /** コスト系など「減った方が良い」項目は true */
  invertGood?: boolean;
}) {
  const isZero = Math.abs(diff) < 0.05;
  const isGood = invertGood ? diff < 0 : diff > 0;

  let text = "";
  if (unit === "yen") {
    text = formatDiffYen(diff);
  } else if (unit === "count") {
    text = diff === 0 ? "±0件" : `${diff > 0 ? "+" : ""}${diff}件`;
  } else {
    text = isZero ? "±0.0pt" : `${diff > 0 ? "+" : ""}${diff.toFixed(1)}pt`;
  }

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black tabular-nums ${
        isZero
          ? "bg-slate-100 text-slate-500"
          : isGood
          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
          : "bg-rose-50 text-rose-700 border border-rose-200"
      }`}
    >
      {isZero ? (
        <Minus className="w-3 h-3" />
      ) : diff > 0 ? (
        <TrendingUp className="w-3 h-3" />
      ) : (
        <TrendingDown className="w-3 h-3" />
      )}
      <span>{text}</span>
      {pctText && <span className="opacity-80">({pctText})</span>}
    </span>
  );
}

function VsMetricCard({
  label,
  currentVal,
  prevVal,
  currentLabel,
  prevLabel,
  unit = "yen",
  accentClass = "bg-[var(--salon-purple)]",
}: {
  label: string;
  currentVal: number;
  prevVal: number;
  currentLabel: string;
  prevLabel: string;
  unit?: "yen" | "count";
  accentClass?: string;
}) {
  const diff = currentVal - prevVal;
  const pct = formatDiffPercent(currentVal, prevVal);
  const maxAbs = Math.max(Math.abs(currentVal), Math.abs(prevVal), 1);
  const currWidth = Math.max(6, Math.round((Math.max(0, currentVal) / maxAbs) * 100));
  const prevWidth = Math.max(6, Math.round((Math.max(0, prevVal) / maxAbs) * 100));

  const formatVal = (v: number) =>
    unit === "yen" ? `¥${v.toLocaleString()}` : `${v.toLocaleString()}件`;

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3 shadow-2xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-black text-slate-500">{label}</span>
        <DiffPill diff={diff} pctText={pct} unit={unit} />
      </div>

      <div>
        <div
          className={`text-2xl font-black tracking-tight tabular-nums ${
            currentVal < 0 ? "text-rose-600" : "text-slate-900"
          }`}
        >
          {formatVal(currentVal)}
        </div>
        <div className="text-[11px] font-bold text-slate-400 tabular-nums mt-0.5">
          {prevLabel}: {formatVal(prevVal)}
        </div>
      </div>

      {/* 2本の横比較バー */}
      <div className="space-y-1.5 pt-1">
        <div className="flex items-center gap-2 text-[10px] font-bold">
          <span className="w-9 text-slate-700 shrink-0">{currentLabel}</span>
          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${
                currentVal < 0 ? "bg-rose-400" : accentClass
              }`}
              style={{ width: `${currWidth}%` }}
            />
          </div>
        </div>
        <div className="flex items-center gap-2 text-[10px] font-bold">
          <span className="w-9 text-slate-400 shrink-0">{prevLabel}</span>
          <div className="flex-1 h-2 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full rounded-full bg-slate-300 transition-all"
              style={{ width: `${prevWidth}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export function VsComparisonPanel({
  current,
  previous,
  isCashBasis,
  activeTab,
  closeHref,
}: VsComparisonPanelProps) {
  const currShort = `${current.month}月`;
  const prevShort = `${previous.month}月`;

  // スタッフ一覧を両月マージ
  const staffNames = Array.from(
    new Set([
      ...current.staffBreakdown.map((s) => s.name),
      ...previous.staffBreakdown.map((s) => s.name),
    ])
  );

  const staffRows = staffNames.map((name) => {
    const c = current.staffBreakdown.find((s) => s.name === name) || {
      name,
      sales: 0,
      days: 0,
    };
    const p = previous.staffBreakdown.find((s) => s.name === name) || {
      name,
      sales: 0,
      days: 0,
    };
    return { name, current: c, previous: p, diff: c.sales - p.sales };
  });

  const pnlRows = [
    {
      label: "店粗利",
      curr: current.grossProfit,
      prev: previous.grossProfit,
      invertGood: false,
      unit: "yen" as const,
    },
    {
      label: "給与合計",
      curr: current.totalPayroll,
      prev: previous.totalPayroll,
      invertGood: true,
      unit: "yen" as const,
    },
    {
      label: "交通費合計",
      curr: current.totalTransport,
      prev: previous.totalTransport,
      invertGood: true,
      unit: "yen" as const,
    },
    {
      label: "広告費",
      curr: current.adExpense,
      prev: previous.adExpense,
      invertGood: true,
      unit: "yen" as const,
    },
    {
      label: "営業利益率",
      curr: current.profitMargin,
      prev: previous.profitMargin,
      invertGood: false,
      unit: "pt" as const,
    },
  ];

  return (
    <section className="bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 rounded-2xl p-4 sm:p-6 shadow-xl border border-slate-800 space-y-5">
      {/* ヘッダー */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-amber-400/15 border border-amber-400/30 text-amber-300 flex items-center justify-center shrink-0">
            <Swords className="w-5 h-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                <span>
                  {current.year}年{current.month}月
                </span>
                <span className="px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 text-xs font-black">
                  VS
                </span>
                <span className="text-slate-300">
                  {previous.year}年{previous.month}月
                </span>
              </h2>
              <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-white/10 text-slate-200">
                {isCashBasis ? "実入金モード" : "通常（コース分割）"} ／{" "}
                {activeTab === "projected" ? "見込み込み" : "確定分のみ"}
              </span>
            </div>
            <p className="text-[11px] font-bold text-slate-400 mt-0.5">
              先月との売上・件数・客単価・広告費・最終営業利益の比較
            </p>
          </div>
        </div>

        <Link
          href={closeHref}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-xs font-bold transition-colors"
        >
          <X className="w-3.5 h-3.5" />
          VSモード終了
        </Link>
      </div>

      {/* メイン4指標のVSカード */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <VsMetricCard
          label={isCashBasis ? "総実入金（キャッシュ）" : "総売上"}
          currentVal={current.totalSales}
          prevVal={previous.totalSales}
          currentLabel={currShort}
          prevLabel={prevShort}
          accentClass={isCashBasis ? "bg-emerald-500" : "bg-[var(--salon-purple)]"}
        />
        <VsMetricCard
          label="最終営業利益"
          currentVal={current.operatingProfit}
          prevVal={previous.operatingProfit}
          currentLabel={currShort}
          prevLabel={prevShort}
          accentClass="bg-indigo-500"
        />
        <VsMetricCard
          label="施術件数"
          currentVal={current.visitCount}
          prevVal={previous.visitCount}
          currentLabel={currShort}
          prevLabel={prevShort}
          unit="count"
          accentClass="bg-sky-500"
        />
        <VsMetricCard
          label="客単価"
          currentVal={current.averageSpend}
          prevVal={previous.averageSpend}
          currentLabel={currShort}
          prevLabel={prevShort}
          accentClass="bg-amber-500"
        />
      </div>

      {/* 下段：収支内訳＆スタッフ別売上VS比較 */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 収支内訳比較 */}
        <div className="bg-white rounded-xl p-4 space-y-2.5">
          <h3 className="text-xs font-black text-slate-500 border-b pb-2">
            収支・経費の前月比較
          </h3>
          <div className="divide-y divide-slate-100">
            {pnlRows.map((r) => {
              const diff = r.curr - r.prev;
              return (
                <div
                  key={r.label}
                  className="py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-black text-slate-700 w-24 shrink-0">
                    {r.label}
                  </span>
                  <div className="flex items-center gap-2 sm:gap-3 tabular-nums flex-1 justify-end">
                    <span className="font-black text-slate-900">
                      {r.unit === "pt"
                        ? `${r.curr.toFixed(1)}%`
                        : `¥${r.curr.toLocaleString()}`}
                    </span>
                    <span className="text-slate-400 font-bold text-[11px]">
                      vs{" "}
                      {r.unit === "pt"
                        ? `${r.prev.toFixed(1)}%`
                        : `¥${r.prev.toLocaleString()}`}
                    </span>
                    <DiffPill
                      diff={diff}
                      unit={r.unit}
                      invertGood={r.invertGood}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* スタッフ別売上比較 */}
        <div className="bg-white rounded-xl p-4 space-y-2.5">
          <h3 className="text-xs font-black text-slate-500 border-b pb-2 flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-[var(--salon-purple)]" />
            スタッフ別 売上の前月比較
          </h3>
          {staffRows.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {staffRows.map((s) => (
                <div
                  key={s.name}
                  className="py-2.5 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-black text-slate-900">{s.name}</div>
                    <div className="text-[10px] font-bold text-slate-400">
                      出勤: {s.current.days}日（先月 {s.previous.days}日）
                    </div>
                  </div>
                  <div className="flex items-center gap-2 sm:gap-3 tabular-nums shrink-0">
                    <div className="text-right">
                      <div className="font-black text-slate-900">
                        ¥{s.current.sales.toLocaleString()}
                      </div>
                      <div className="text-[10px] font-bold text-slate-400">
                        先月 ¥{s.previous.sales.toLocaleString()}
                      </div>
                    </div>
                    <DiffPill
                      diff={s.diff}
                      pctText={formatDiffPercent(s.current.sales, s.previous.sales)}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs font-bold text-slate-400 text-center py-6">
              比較するスタッフ実績データがありません
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
