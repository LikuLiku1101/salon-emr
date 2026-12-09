"use client";

import { useState, useEffect } from "react";
import { Loader2, Check, Save } from "lucide-react";
import { toast } from "sonner";
import { saveMonthlyAdExpense } from "./actions";

interface StoreProfitCardProps {
  year: number;
  month: number;
  isCashBasis: boolean;
  totalSales: number;
  visitCount: number;
  averageSpend: number;
  totalPayroll: number;
  totalTransport: number;
  grossProfit: number;
  rentCost: number;
  machineCost: number;
  initialAdExpense: number;
}

export function StoreProfitCard({
  year,
  month,
  isCashBasis,
  totalSales,
  visitCount,
  averageSpend,
  totalPayroll,
  totalTransport,
  grossProfit,
  rentCost,
  machineCost,
  initialAdExpense,
}: StoreProfitCardProps) {
  const [adExpenseText, setAdExpenseText] = useState<string>(String(initialAdExpense || 0));
  const [savedAdExpense, setSavedAdExpense] = useState<number>(initialAdExpense || 0);
  const [isSaving, setIsSaving] = useState(false);

  // 月が変わったら入力欄をその月の保存値に同期
  useEffect(() => {
    setAdExpenseText(String(initialAdExpense || 0));
    setSavedAdExpense(initialAdExpense || 0);
  }, [year, month, initialAdExpense]);

  const parsedAdExpense = Math.max(
    0,
    parseInt(adExpenseText.replace(/[^\d]/g, ""), 10) || 0
  );
  const isDirty = parsedAdExpense !== savedAdExpense;

  const operatingProfit = grossProfit - rentCost - machineCost - parsedAdExpense;
  const profitMargin = totalSales > 0 ? (operatingProfit / totalSales) * 100 : 0;

  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const res = await saveMonthlyAdExpense(year, month, parsedAdExpense);
      if (res.success) {
        setSavedAdExpense(parsedAdExpense);
        setAdExpenseText(String(parsedAdExpense));
        toast.success(`${year}年${month}月の広告費（¥${parsedAdExpense.toLocaleString()}）を保存しました`);
      } else {
        toast.error(res.error || "広告費の保存に失敗しました");
      }
    } catch (err) {
      console.error(err);
      toast.error("広告費の保存中にエラーが発生しました");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="bg-slate-900 text-white rounded-xl p-5 sm:p-6 space-y-4 shadow-lg shadow-slate-900/10">
      <div className="space-y-1.5">
        <div className="flex justify-between items-center">
          <span className="text-gray-300 font-bold">
            {isCashBasis ? "総実入金（キャッシュ）" : "総売上"}
          </span>
          <span className="font-bold text-lg tabular-nums">
            ¥{totalSales.toLocaleString()}
          </span>
        </div>
        <div className="flex justify-between items-center text-xs text-slate-300">
          <span>施術件数 / 客単価</span>
          <span className="font-bold tabular-nums">
            {visitCount}件 ／{" "}
            <span
              className={
                isCashBasis
                  ? "text-emerald-300 text-sm font-black"
                  : "text-purple-300 text-sm font-black"
              }
            >
              ¥{averageSpend.toLocaleString()}
            </span>
          </span>
        </div>
      </div>

      <div className="pt-2 border-t border-slate-700 space-y-2">
        <div className="flex justify-between items-center text-sm">
          <span className="text-red-300">給与合計</span>
          <span className="tabular-nums">- ¥{totalPayroll.toLocaleString()}</span>
        </div>
        <div className="flex justify-between items-center text-sm">
          <span className="text-red-300">交通費合計</span>
          <span className="tabular-nums">- ¥{totalTransport.toLocaleString()}</span>
        </div>
        <div className="flex justify-between items-center font-bold text-green-400 pt-3 border-t border-slate-700/50 mt-2">
          <span>店粗利</span>
          <span className="text-lg tabular-nums">¥{grossProfit.toLocaleString()}</span>
        </div>
      </div>

      <div className="pt-3 border-t border-slate-700 space-y-2.5">
        <div className="flex justify-between items-center text-sm">
          <span className="text-red-300">家賃</span>
          <span className="tabular-nums">- ¥{rentCost.toLocaleString()}</span>
        </div>
        <div className="flex justify-between items-center text-sm">
          <span className="text-red-300">マシンリース</span>
          <span className="tabular-nums">- ¥{machineCost.toLocaleString()}</span>
        </div>

        {/* 広告費入力行 */}
        <div className="flex items-center justify-between gap-2 text-sm pt-0.5">
          <label htmlFor="ad-expense-input" className="text-red-300 shrink-0">
            広告費
          </label>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-300 text-xs font-bold">- ¥</span>
            <input
              id="ad-expense-input"
              type="text"
              inputMode="numeric"
              value={adExpenseText}
              onChange={(e) => setAdExpenseText(e.target.value.replace(/[^\d]/g, ""))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSave();
                }
              }}
              placeholder="0"
              className="w-24 sm:w-28 h-8 px-2.5 rounded-lg bg-slate-800 border border-slate-600 focus:border-purple-400 focus:outline-none text-right text-sm font-bold text-white tabular-nums"
            />
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || !isDirty}
              className={`h-8 px-2.5 rounded-lg text-xs font-black inline-flex items-center gap-1 transition-all shrink-0 ${
                isDirty
                  ? "bg-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/90 text-white shadow-xs active:scale-95"
                  : "bg-slate-800 text-slate-400 border border-slate-700 cursor-default"
              }`}
              title={isDirty ? "広告費を保存" : "保存済み"}
            >
              {isSaving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : isDirty ? (
                <>
                  <Save className="w-3.5 h-3.5" />
                  保存
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  済
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <div className="pt-4 border-t border-slate-600">
        <div className="flex justify-between items-end">
          <div>
            <div className="text-xs text-gray-400 mb-1 font-bold">最終営業利益</div>
            <div
              className={`text-3xl font-black tracking-tighter tabular-nums ${
                operatingProfit < 0 ? "text-red-400" : "text-white"
              }`}
            >
              ¥{operatingProfit.toLocaleString()}
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-gray-400 mb-1 font-bold">利益率</div>
            <div
              className={`text-xl font-bold tabular-nums ${
                profitMargin < 0 ? "text-red-400" : "text-white"
              }`}
            >
              {profitMargin.toFixed(1)}%
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
