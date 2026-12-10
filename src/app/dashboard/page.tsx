import { createClient, createAdminClient } from "@/utils/supabase/server";
import { headers } from "next/headers";
import { VERIFIED_USER_EMAIL_HEADER } from "@/utils/supabase/middleware";
import { ArrowLeft, TrendingUp, CalendarCheck, DollarSign, Wallet, Swords } from "lucide-react";
import Link from "next/link";
import { SyncButton } from "./sync-button";
import { MonthSelector } from "./month-selector";
import { StaffReportCard } from "./staff-report-card";
import { StoreProfitCard } from "./store-profit-card";
import {
  VsComparisonPanel,
  type MonthlySummaryMetrics,
} from "./vs-comparison-panel";
import {
  MonthlyTreatmentsAccordion,
  type MonthlyTreatmentRow,
} from "./monthly-treatments-accordion";
import { getRecentStaffActivityLogs } from "@/lib/activity-log";
import { StaffActivityPanel } from "@/components/staff-activity-panel";

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

function formatDateWithWeekday(dateStr: string) {
  if (!dateStr) return "";
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return `${m}月${d}日 ${WEEKDAYS[dt.getDay()]}`;
}

const COURSE_PRICES: Record<string, number> = {
  "全身脱毛": 30000,
  "フェイスセット": 11500,
  "VIOセット": 20000,
  "腰から下セット": 25000,
  "首から下セット": 28000,
};

const PART_PRICES: Record<string, number> = {
  "おでこ": 2980, "ほほ": 2980, "口周り": 2980, "あご": 2980, "くび": 2980,
  "肩回り": 3300, "脇": 3300, "乳首": 3300, "ひざ": 3300, "足首から先": 3300,
  "胸": 4980, "お腹": 4980, "もも": 4980, "すね": 4980, "背中": 4980, "お尻": 4980,
  "Vライン": 5500, "Iライン": 5500, "Oライン": 5500, "睾丸": 5500, "陰茎": 5500,
  "ピンセット脱毛(20分)": 6000,
  "ピンセット脱毛(40分)": 12000,
};

function calculateEstimatedPrice(reservedContent: string | null, gender: string | undefined): number {
  if (!reservedContent) return 0;
  
  let lightPrice = 0;
  let pinsetPrice = 0;
  if (COURSE_PRICES[reservedContent]) {
    lightPrice = COURSE_PRICES[reservedContent];
  } else {
    const parts = reservedContent.split('、');
    for (const part of parts) {
      if (part === "ピンセット脱毛(20分)" || part === "ピンセット脱毛") {
        pinsetPrice += 6000;
      } else if (part === "ピンセット脱毛(40分)") {
        pinsetPrice += 12000;
      } else if (COURSE_PRICES[part]) {
        lightPrice += COURSE_PRICES[part];
      } else if (PART_PRICES[part]) {
        lightPrice += PART_PRICES[part];
      }
    }
  }

  if (gender === '女性' && lightPrice > 0) {
    lightPrice = Math.floor(lightPrice * 0.9);
  }

  return lightPrice + pinsetPrice;
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const supabase = await createClient();
  const resolvedParams = await searchParams;
  
  // JST基準で今日・昨日の日付を取得
  const nowJst = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Tokyo" }));
  const today = `${nowJst.getFullYear()}-${String(nowJst.getMonth() + 1).padStart(2, '0')}-${String(nowJst.getDate()).padStart(2, '0')}`;
  const yesterdayJst = new Date(nowJst.getTime() - 24 * 60 * 60 * 1000);
  const yesterday = `${yesterdayJst.getFullYear()}-${String(yesterdayJst.getMonth() + 1).padStart(2, '0')}-${String(yesterdayJst.getDate()).padStart(2, '0')}`;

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

  const currentYear = resolvedParams.year ? parseInt(resolvedParams.year as string) : nowJst.getFullYear();
  const currentMonth = resolvedParams.month ? parseInt(resolvedParams.month as string) : nowJst.getMonth() + 1;
  const isVsMode = resolvedParams.vs === '1';

  // 先月の年月を計算
  const prevYear = currentMonth === 1 ? currentYear - 1 : currentYear;
  const prevMonth = currentMonth === 1 ? 12 : currentMonth - 1;
  const prevMm = String(prevMonth).padStart(2, '0');
  const prevFirstDay = `${prevYear}-${prevMm}-01`;
  const prevLastDayNum = new Date(prevYear, prevMonth, 0).getDate();
  const prevLastDay = `${prevYear}-${prevMm}-${String(prevLastDayNum).padStart(2, '0')}`;
  
  // yyyy-mm-dd 形式で初日と末日を計算（タイムゾーンの影響を避けるため手動でパディング）
  const mm = String(currentMonth).padStart(2, '0');
  const firstDay = `${currentYear}-${mm}-01`;
  const lastDayNum = new Date(currentYear, currentMonth, 0).getDate();
  const lastDay = `${currentYear}-${mm}-${String(lastDayNum).padStart(2, '0')}`;

  // 1. 今月の全カルテ・全契約情報・スタッフ一覧・当月の請求書ステータス・当月の広告費（＋VSモード時は先月データ）を並列取得
  const [
    { data: allTreatments },
    { data: allContracts },
    { data: staffRows },
    monthInvoices,
    monthAdExpenses,
    prevTreatmentsRes,
    prevAdExpensesRes,
    staffActivity,
  ] = await Promise.all([
    supabase
      .from("treatments")
      .select("id, customer_id, contract_id, visit_count, payment_amount, payment_status, payment_method, status, cancellation_fee, visit_date, reserved_content, staff(id, name, line_user_id), customers(name, gender), contracts(total_amount, installments, course_name), treatment_details(body_part)")
      .gte("visit_date", firstDay)
      .lte("visit_date", lastDay)
      .order("visit_date", { ascending: true }),
    supabase
      .from("contracts")
      .select("id, customer_id, total_amount, installments, course_name, created_at")
      .order("created_at", { ascending: false }),
    supabase
      .from("staff")
      .select("id, name, line_user_id"),
    supabase
      .from("staff_invoices")
      .select("id, staff_id, staff_name, invoice_number, status, adjustment_amount, adjustment_memo, grand_total, staff_comment, pdf_url, image_url, requested_at, approved_at, paid_at")
      .eq("year", currentYear)
      .eq("month", currentMonth),
    supabase
      .from("expenses")
      .select("id, amount")
      .eq("category", "広告費")
      .gte("expense_date", firstDay)
      .lte("expense_date", lastDay),
    isVsMode
      ? supabase
          .from("treatments")
          .select("id, customer_id, contract_id, visit_count, payment_amount, payment_status, payment_method, status, cancellation_fee, visit_date, reserved_content, staff(id, name), customers(name, gender), contracts(total_amount, installments, course_name), treatment_details(body_part)")
          .gte("visit_date", prevFirstDay)
          .lte("visit_date", prevLastDay)
          .order("visit_date", { ascending: true })
      : Promise.resolve({ data: null as any[] | null }),
    isVsMode
      ? supabase
          .from("expenses")
          .select("id, amount")
          .eq("category", "広告費")
          .gte("expense_date", prevFirstDay)
          .lte("expense_date", prevLastDay)
      : Promise.resolve({ data: null as any[] | null }),
    isOwner
      ? getRecentStaffActivityLogs(30).catch(() => ({ items: [], tableMissing: false }))
      : Promise.resolve(null),
  ]).then(([t, c, s, inv, ad, pt, pad, act]) => [t, c, s, inv.data, ad.data, pt, pad, act] as const);

  const monthlyAdExpense = (monthAdExpenses || []).reduce(
    (sum: number, row: any) => sum + (Number(row.amount) || 0),
    0
  );
  const prevMonthlyAdExpense = (prevAdExpensesRes?.data || []).reduce(
    (sum: number, row: any) => sum + (Number(row.amount) || 0),
    0
  );

  const staffLineIdByName: Record<string, string | null> = {};
  const staffIdByName: Record<string, string> = {};
  staffRows?.forEach((s: any) => {
    if (s.name) {
      staffLineIdByName[s.name] = s.line_user_id || null;
      staffIdByName[s.name] = s.id;
    }
  });

  const invoiceByStaffId: Record<string, any> = {};
  const invoiceByStaffName: Record<string, any> = {};
  monthInvoices?.forEach((inv: any) => {
    if (inv.staff_id) invoiceByStaffId[inv.staff_id] = inv;
    if (inv.staff_name) invoiceByStaffName[inv.staff_name] = inv;
  });

  // 顧客ごとの最新契約マップを作成（フォールバック用）
  const latestContractByCustomer: Record<string, any> = {};
  allContracts?.forEach(c => {
    if (!latestContractByCustomer[c.customer_id]) {
      latestContractByCustomer[c.customer_id] = c;
    }
  });

  const staffSales: Record<string, number> = {};
  const staffWorkDays: Record<string, Set<string>> = {};
  let totalSales = 0;
  let cashTotalSales = 0;

  allTreatments?.forEach(t => {
    // 紐付いている契約、またはその顧客の契約を取得
    const linkedContract = Array.isArray(t.contracts) ? t.contracts[0] : (t.contracts as any);
    const activeContract = linkedContract || latestContractByCustomer[t.customer_id];
    if (!t.contracts && activeContract) {
      (t as any).contracts = activeContract;
    }

    const contractTotal = activeContract?.total_amount || 0;
    const contractInstallments = activeContract?.installments || 1;
    const isCancelled = t.status === 'キャンセル';
    const isPastOrToday = !!t.visit_date && t.visit_date <= today;
    const hasTreatmentRecord = Array.isArray(t.treatment_details) && t.treatment_details.length > 0;
    const hasPaymentInput = !!t.payment_status || (t.payment_amount != null && t.payment_amount > 0);

    // 確定売上の判定：
    // - キャンセル料が発生しているキャンセル
    // - または、施術日が今日以前（visit_date <= today）かつ 決済・施術記録がある通常施術
    // ※未来の予約（visit_date > today）は、一括契約や金額が先に登録されていても確定売上に含めない
    const isActual = isCancelled
      ? ((t as any).cancellation_fee || 0) > 0
      : isPastOrToday && (hasPaymentInput || hasTreatmentRecord);

    // 1. 通常（消化ベース）：一括コースは1回あたり単価（契約総額÷回数）で計上
    let amount = 0;
    // 2. 実入金（キャッシュベース）：本日一括は総額を計上、一括支払い済み(2回目以降)は0円
    let cashAmount = 0;

    if (isActual) {
      if (isCancelled) {
        amount = (t as any).cancellation_fee || 0;
        cashAmount = amount;
      } else {
        if (contractTotal > 0 && contractInstallments > 1 && (t.payment_status || '').includes('一括')) {
          amount = Math.floor(contractTotal / contractInstallments);
        } else {
          amount = t.payment_amount || 0;
        }

        if (t.payment_status === '本日一括支払い') {
          cashAmount = t.payment_amount || contractTotal || 0;
        } else if (t.payment_status === '一括支払い済み') {
          cashAmount = 0;
        } else {
          cashAmount = t.payment_amount || 0;
        }
      }
    }

    const staffName = Array.isArray(t.staff) 
      ? t.staff[0]?.name 
      : (t.staff as any)?.name || "担当不明";
      
    if (!staffSales[staffName]) {
      staffSales[staffName] = 0;
      staffWorkDays[staffName] = new Set();
    }
    
    if (amount > 0) {
      totalSales += amount;
      staffSales[staffName] += amount;
    }
    if (cashAmount > 0) {
      cashTotalSales += cashAmount;
    }
    
    // 出勤日数は「キャンセル以外」かつ「今日以前の実績あり」のみカウントする
    if (isActual && !isCancelled && t.visit_date) {
      staffWorkDays[staffName].add(t.visit_date);
    }

    (t as any).isActual = isActual;
    (t as any).actualAmount = amount;
    (t as any).cashActualAmount = cashAmount;
  });

  // 経費定数
  const FIXED_COSTS = { rent: 94480, machine: 16800 };

  // スタッフ設定
  const STAFF_CONFIG: Record<string, { commissionRate: number, transportFee: number }> = {
    "大谷": { commissionRate: 0.4, transportFee: 1000 },
    "須原": { commissionRate: 0.3, transportFee: 334 }
  };

  // 2. 今月の見込み売上・データ計算
  let estimatedSales = 0;
  let cashEstimatedSales = 0;
  let reservationCount = 0;
  let projectedTotalSales = totalSales;
  let cashProjectedTotalSales = cashTotalSales;
  const projectedStaffSales = { ...staffSales };
  const projectedStaffWorkDays: Record<string, Set<string>> = {};
  
  // Set的コピー
  for (const [staff, days] of Object.entries(staffWorkDays)) {
    projectedStaffWorkDays[staff] = new Set(days);
  }

  // 全ての予約に projectedAmount / projectedCashAmount を計算して付与し、未確定の今日以降の予約を見込み売上として集計
  if (allTreatments) {
    for (const res of (allTreatments as any[])) {
      const isCancelled = res.status === 'キャンセル';
      const gender = Array.isArray(res.customers) ? res.customers[0]?.gender : (res.customers as any)?.gender;
      const activeContract = Array.isArray(res.contracts) ? res.contracts[0] : res.contracts;
      const hasMultiInstallmentContract = activeContract?.total_amount > 0 && activeContract?.installments > 1;

      if (hasMultiInstallmentContract) {
        res.projectedAmount = Math.floor(activeContract.total_amount / activeContract.installments);
      } else if (res.payment_amount && res.payment_amount > 0) {
        res.projectedAmount = res.payment_amount;
      } else {
        res.projectedAmount = calculateEstimatedPrice(res.reserved_content, gender);
      }

      // 実入金ベースの見込み：既契約の一括コース消化予定は0円、都度予約のみ見込み計上
      if (
        res.payment_status === '一括支払い済み' ||
        (hasMultiInstallmentContract && res.payment_status !== '本日一括支払い')
      ) {
        res.projectedCashAmount = 0;
      } else if (res.payment_amount && res.payment_amount > 0) {
        res.projectedCashAmount = res.payment_amount;
      } else {
        res.projectedCashAmount = calculateEstimatedPrice(res.reserved_content, gender);
      }

      if (!res.isActual && !isCancelled && res.visit_date && res.visit_date >= today) {
        reservationCount += 1;
        const staffName = Array.isArray(res.staff) ? res.staff[0]?.name : (res.staff as any)?.name || "担当不明";
        const price = res.projectedAmount;
        const cashPrice = res.projectedCashAmount;
        
        estimatedSales += price;
        projectedTotalSales += price;
        cashEstimatedSales += cashPrice;
        cashProjectedTotalSales += cashPrice;
        
        if (!projectedStaffSales[staffName]) projectedStaffSales[staffName] = 0;
        projectedStaffSales[staffName] += price;
        
        if (!projectedStaffWorkDays[staffName]) projectedStaffWorkDays[staffName] = new Set();
        projectedStaffWorkDays[staffName].add(res.visit_date);
      }
    }
  }

  // タブ & 売上計上ベース（通常: accrual / 実入金: cash）の判定
  const activeTab = resolvedParams.tab === 'projected' ? 'projected' : 'actual';
  const activeBasis = resolvedParams.basis === 'cash' ? 'cash' : 'accrual';
  const isCashBasis = activeBasis === 'cash';

  // KPIカード表示用の売上
  const cardConfirmedSales = isCashBasis ? cashTotalSales : totalSales;
  const cardEstimatedSales = isCashBasis ? cashEstimatedSales : estimatedSales;

  // 選択されたタブ・計上ベースに応じたデータを決定
  const displayTotalSales =
    activeTab === 'projected'
      ? isCashBasis
        ? cashProjectedTotalSales
        : projectedTotalSales
      : isCashBasis
      ? cashTotalSales
      : totalSales;
  // スタッフへの給与・交通費は実支払額（常に通常＝消化ベース）で計算
  const displayStaffSales = activeTab === 'projected' ? projectedStaffSales : staffSales;
  const displayStaffWorkDays = activeTab === 'projected' ? projectedStaffWorkDays : staffWorkDays;

  let displayTotalPayroll = 0;
  let displayTotalTransport = 0;

  const displayStaffDetails = Object.keys(displayStaffSales)
    .filter(name => name !== '担当不明' && !name.includes('守屋') && displayStaffSales[name] !== undefined)
    .map(staffName => {
      const sales = displayStaffSales[staffName];
      const days = displayStaffWorkDays[staffName]?.size || 0;
      const config = STAFF_CONFIG[staffName] || { commissionRate: 0, transportFee: 0 };
      
      const payroll = Math.floor(sales * config.commissionRate);
      const transport = days * config.transportFee;
      
      displayTotalPayroll += payroll;
      displayTotalTransport += transport;
      
      const staffId = staffIdByName[staffName] || null;
      const invoice = (staffId ? invoiceByStaffId[staffId] : null) || invoiceByStaffName[staffName] || null;

      return {
        id: staffId,
        name: staffName,
        sales,
        days,
        payroll,
        transport,
        commissionRate: config.commissionRate,
        transportFeePerDay: config.transportFee,
        lineUserId: staffLineIdByName[staffName] || null,
        invoice,
      };
    })
    .sort((a, b) => b.sales - a.sales);

  const displayGrossProfit = displayTotalSales - displayTotalPayroll - displayTotalTransport;

  // 経営分析・収支レポート用の月間施術リストと客単価を算出
  const displayTreatmentRows: MonthlyTreatmentRow[] = (allTreatments || [])
    .filter((t: any) => {
      if (activeTab === "actual") {
        return Boolean(t.isActual);
      }
      return Boolean(t.isActual) || (t.status !== "キャンセル" && !!t.visit_date && t.visit_date >= today);
    })
    .map((t: any) => {
      const isCancelled = t.status === "キャンセル";
      const isActual = Boolean(t.isActual);
      const isBulk = (t.payment_status || "").includes("一括");
      const activeContract = Array.isArray(t.contracts) ? t.contracts[0] : t.contracts;
      const installments = activeContract?.installments || 1;
      const staffName = Array.isArray(t.staff)
        ? t.staff[0]?.name
        : t.staff?.name || "担当不明";
      const customerName = Array.isArray(t.customers)
        ? t.customers[0]?.name
        : t.customers?.name || "未登録";

      let content = "";
      if (activeContract?.course_name) content = activeContract.course_name;
      else if (t.reserved_content) content = t.reserved_content;
      else if (t.treatment_details?.length > 0)
        content = t.treatment_details.map((d: any) => d.body_part).join("、");
      else content = "未定";
      if (isCancelled) content = `【キャンセル】${content}`;

      let salesAmount = 0;
      let paymentAmount = 0;
      if (isActual) {
        salesAmount = isCashBasis ? (t.cashActualAmount ?? 0) : (t.actualAmount ?? 0);
        if (isCancelled) {
          paymentAmount = t.cancellation_fee || 0;
        } else if (isBulk && activeContract?.total_amount > 0 && installments > 1) {
          paymentAmount = activeContract.total_amount;
        } else {
          paymentAmount = t.payment_amount || salesAmount;
        }
      } else {
        salesAmount = isCashBasis ? (t.projectedCashAmount ?? 0) : (t.projectedAmount || 0);
        paymentAmount =
          activeContract?.total_amount > 0 && installments > 1
            ? activeContract.total_amount
            : salesAmount;
      }

      const paymentTypeLabel = isCancelled
        ? "キャンセル"
        : !isActual
        ? "予定"
        : t.payment_status === "本日一括支払い"
        ? "本日一括"
        : t.payment_status === "一括支払い済み"
        ? "一括済"
        : isBulk
        ? "一括"
        : "都度";

      return {
        id: t.id,
        visitDate: t.visit_date || "",
        dateLabel: formatDateWithWeekday(t.visit_date || ""),
        customerName,
        content,
        paymentType: paymentTypeLabel,
        paymentMethod: isActual ? (t.payment_method || "") : "",
        visitCount: t.visit_count || "",
        paymentAmount,
        salesAmount,
        staffName,
        isActual,
        isCancelled,
      };
    })
    .filter((r) => !(r.isCancelled && r.salesAmount === 0));

  const displayVisitCount = displayTreatmentRows.filter((r) => !r.isCancelled).length;
  const displayAverageSpend =
    displayVisitCount > 0 ? Math.round(displayTotalSales / displayVisitCount) : 0;

  // VSモード用：当月・先月のサマリー指標を構築
  const currentOperatingProfit =
    displayGrossProfit - FIXED_COSTS.rent - FIXED_COSTS.machine - monthlyAdExpense;
  const currentProfitMargin =
    displayTotalSales > 0 ? (currentOperatingProfit / displayTotalSales) * 100 : 0;

  const currentVsMetrics: MonthlySummaryMetrics = {
    year: currentYear,
    month: currentMonth,
    totalSales: displayTotalSales,
    visitCount: displayVisitCount,
    averageSpend: displayAverageSpend,
    totalPayroll: displayTotalPayroll,
    totalTransport: displayTotalTransport,
    grossProfit: displayGrossProfit,
    rentCost: FIXED_COSTS.rent,
    machineCost: FIXED_COSTS.machine,
    adExpense: monthlyAdExpense,
    operatingProfit: currentOperatingProfit,
    profitMargin: currentProfitMargin,
    staffBreakdown: displayStaffDetails.map((s) => ({
      name: s.name,
      sales: s.sales,
      days: s.days,
    })),
  };

  let previousVsMetrics: MonthlySummaryMetrics | null = null;
  if (isVsMode) {
    const prevTreatments = prevTreatmentsRes?.data || [];
    const pStaffSales: Record<string, number> = {};
    const pStaffDays: Record<string, Set<string>> = {};
    let pActualSales = 0;
    let pActualCashSales = 0;
    let pProjectedSales = 0;
    let pProjectedCashSales = 0;
    let pActualVisitCount = 0;
    let pProjectedVisitCount = 0;
    const pProjStaffSales: Record<string, number> = {};
    const pProjStaffDays: Record<string, Set<string>> = {};

    for (const t of prevTreatments as any[]) {
      const linkedContract = Array.isArray(t.contracts) ? t.contracts[0] : t.contracts;
      const activeContract = linkedContract || latestContractByCustomer[t.customer_id];
      const contractTotal = activeContract?.total_amount || 0;
      const contractInstallments = activeContract?.installments || 1;
      const hasMulti = contractTotal > 0 && contractInstallments > 1;
      const isCancelled = t.status === "キャンセル";
      const isPastOrToday = !!t.visit_date && t.visit_date <= today;
      const hasRecord = Array.isArray(t.treatment_details) && t.treatment_details.length > 0;
      const hasPay = !!t.payment_status || (t.payment_amount != null && t.payment_amount > 0);
      const isActual = isCancelled
        ? (t.cancellation_fee || 0) > 0
        : isPastOrToday && (hasPay || hasRecord);

      const staffName = Array.isArray(t.staff)
        ? t.staff[0]?.name
        : t.staff?.name || "担当不明";
      const gender = Array.isArray(t.customers)
        ? t.customers[0]?.gender
        : t.customers?.gender;

      if (!pStaffSales[staffName]) {
        pStaffSales[staffName] = 0;
        pStaffDays[staffName] = new Set();
        pProjStaffSales[staffName] = 0;
        pProjStaffDays[staffName] = new Set();
      }

      if (isActual) {
        let amt = 0;
        let cashAmt = 0;
        if (isCancelled) {
          amt = t.cancellation_fee || 0;
          cashAmt = amt;
        } else {
          pActualVisitCount += 1;
          pProjectedVisitCount += 1;
          if (hasMulti && (t.payment_status || "").includes("一括")) {
            amt = Math.floor(contractTotal / contractInstallments);
          } else {
            amt = t.payment_amount || 0;
          }
          if (t.payment_status === "本日一括支払い") {
            cashAmt = t.payment_amount || contractTotal || 0;
          } else if (t.payment_status === "一括支払い済み") {
            cashAmt = 0;
          } else {
            cashAmt = t.payment_amount || 0;
          }
        }
        pActualSales += amt;
        pActualCashSales += cashAmt;
        pProjectedSales += amt;
        pProjectedCashSales += cashAmt;
        pStaffSales[staffName] += amt;
        pProjStaffSales[staffName] += amt;
        if (!isCancelled && t.visit_date) {
          pStaffDays[staffName].add(t.visit_date);
          pProjStaffDays[staffName].add(t.visit_date);
        }
      } else if (!isCancelled && t.visit_date && t.visit_date >= today) {
        pProjectedVisitCount += 1;
        let projAmt = 0;
        if (hasMulti) {
          projAmt = Math.floor(contractTotal / contractInstallments);
        } else if (t.payment_amount && t.payment_amount > 0) {
          projAmt = t.payment_amount;
        } else {
          projAmt = calculateEstimatedPrice(t.reserved_content, gender);
        }
        let projCash = 0;
        if (
          t.payment_status === "一括支払い済み" ||
          (hasMulti && t.payment_status !== "本日一括支払い")
        ) {
          projCash = 0;
        } else if (t.payment_amount && t.payment_amount > 0) {
          projCash = t.payment_amount;
        } else {
          projCash = calculateEstimatedPrice(t.reserved_content, gender);
        }
        pProjectedSales += projAmt;
        pProjectedCashSales += projCash;
        pProjStaffSales[staffName] += projAmt;
        pProjStaffDays[staffName].add(t.visit_date);
      }
    }

    const pTotalSales =
      activeTab === "projected"
        ? isCashBasis
          ? pProjectedCashSales
          : pProjectedSales
        : isCashBasis
        ? pActualCashSales
        : pActualSales;
    const pVisitCount =
      activeTab === "projected" ? pProjectedVisitCount : pActualVisitCount;
    const pAvgSpend = pVisitCount > 0 ? Math.round(pTotalSales / pVisitCount) : 0;
    const pUseStaffSales = activeTab === "projected" ? pProjStaffSales : pStaffSales;
    const pUseStaffDays = activeTab === "projected" ? pProjStaffDays : pStaffDays;

    let pPayroll = 0;
    let pTransport = 0;
    const pStaffBreakdown = Object.keys(pUseStaffSales)
      .filter((n) => n !== "担当不明" && !n.includes("守屋"))
      .map((name) => {
        const sales = pUseStaffSales[name] || 0;
        const days = pUseStaffDays[name]?.size || 0;
        const cfg = STAFF_CONFIG[name] || { commissionRate: 0, transportFee: 0 };
        pPayroll += Math.floor(sales * cfg.commissionRate);
        pTransport += days * cfg.transportFee;
        return { name, sales, days };
      })
      .sort((a, b) => b.sales - a.sales);

    const pGross = pTotalSales - pPayroll - pTransport;
    const pOperating = pGross - FIXED_COSTS.rent - FIXED_COSTS.machine - prevMonthlyAdExpense;
    const pMargin = pTotalSales > 0 ? (pOperating / pTotalSales) * 100 : 0;

    previousVsMetrics = {
      year: prevYear,
      month: prevMonth,
      totalSales: pTotalSales,
      visitCount: pVisitCount,
      averageSpend: pAvgSpend,
      totalPayroll: pPayroll,
      totalTransport: pTransport,
      grossProfit: pGross,
      rentCost: FIXED_COSTS.rent,
      machineCost: FIXED_COSTS.machine,
      adExpense: prevMonthlyAdExpense,
      operatingProfit: pOperating,
      profitMargin: pMargin,
      staffBreakdown: pStaffBreakdown,
    };
  }

  const buildUrl = (
    tab: 'actual' | 'projected',
    basis: 'accrual' | 'cash',
    vs: boolean = isVsMode
  ) =>
    `?year=${currentYear}&month=${currentMonth}&tab=${tab}${basis === 'cash' ? '&basis=cash' : ''}${vs ? '&vs=1' : ''}`;

  return (
    <div className="min-h-screen bg-slate-50 p-4 sm:p-6">
      <div className="max-w-5xl mx-auto space-y-5">
        {/* ヘッダー */}
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <Link href="/" className="inline-flex items-center text-xs font-bold text-gray-400 hover:text-[var(--salon-purple)] transition-colors mb-1">
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              メインメニューへ戻る
            </Link>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-gray-900">経営者ダッシュボード</h1>
              <MonthSelector currentYear={currentYear} currentMonth={currentMonth} />
            </div>
            <p className="text-xs font-bold text-gray-400 mt-0.5">{currentYear}年{currentMonth}月の実績と見込み</p>
          </div>
          <SyncButton />
        </header>
        
        {/* 売上計上モード切替バー（通常：コース分割 vs 実入金：キャッシュ）＋ 先月VS比較ボタン */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 bg-white border border-gray-200 rounded-xl px-3.5 py-2.5 shadow-2xs">
          <div className="flex flex-wrap items-center gap-2">
            <Wallet className={`w-4 h-4 shrink-0 ${isCashBasis ? 'text-emerald-600' : 'text-gray-400'}`} />
            <div className="flex bg-gray-100 p-0.5 rounded-lg">
              <Link
                href={buildUrl(activeTab, 'accrual')}
                className={`px-3 py-1.5 text-xs font-black rounded-md transition-all ${
                  !isCashBasis
                    ? 'bg-white text-[var(--salon-purple)] shadow-xs'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                通常（コース分割）
              </Link>
              <Link
                href={buildUrl(activeTab, 'cash')}
                className={`px-3 py-1.5 text-xs font-black rounded-md transition-all ${
                  isCashBasis
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-gray-500 hover:text-gray-700'
                }`}
              >
                実入金（キャッシュ）
              </Link>
            </div>
            <span className="hidden md:inline text-[11px] font-bold text-gray-500 ml-1">
              {isCashBasis
                ? "※本日一括は総額計上・2回目以降は¥0"
                : "※一括コースは1回あたり単価で按分計上"}
            </span>
          </div>

          <Link
            href={buildUrl(activeTab, activeBasis, !isVsMode)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-black transition-all active:scale-95 shadow-2xs ${
              isVsMode
                ? 'bg-slate-900 text-amber-300 border border-slate-900 hover:bg-slate-800'
                : 'bg-amber-50 text-amber-800 border border-amber-300 hover:bg-amber-100'
            }`}
          >
            <Swords className="w-3.5 h-3.5" />
            {isVsMode ? `VSモード ON（${currentMonth}月 vs ${prevMonth}月）` : `先月（${prevMonth}月）とVS比較`}
          </Link>
        </div>

        {/* VSモード比較パネル */}
        {isVsMode && previousVsMetrics && (
          <VsComparisonPanel
            current={currentVsMetrics}
            previous={previousVsMetrics}
            isCashBasis={isCashBasis}
            activeTab={activeTab}
            closeHref={buildUrl(activeTab, activeBasis, false)}
          />
        )}

        {/* KPIカード群（コンパクト表示） */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
           {/* 売上カード */}
           <div className={`relative overflow-hidden rounded-2xl px-5 py-4 text-white shadow-md group hover:shadow-lg transition-all ${
             isCashBasis
               ? 'bg-gradient-to-br from-emerald-800 to-teal-900 shadow-emerald-900/15'
               : 'bg-gradient-to-br from-indigo-900 to-purple-900 shadow-purple-900/15'
           }`}>
             <div className="absolute -top-4 -right-4 opacity-10 group-hover:scale-110 transition-transform duration-500">
               <DollarSign className="w-24 h-24" />
             </div>
             <div className="relative z-10 space-y-2">
               <div className="flex items-center justify-between gap-2">
                 <h2 className="text-xs font-bold uppercase tracking-wider text-white/80">
                   {isCashBasis ? "月間確定実入金（キャッシュ）" : "月間確定売上"}
                 </h2>
                 <div className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-white/15 rounded-full text-[11px] font-bold backdrop-blur-md">
                   <TrendingUp className="w-3 h-3" />
                   {isCashBasis ? "実入金ベース" : "当月の決済完了分"}
                 </div>
               </div>
               <div className="flex items-baseline gap-2">
                 <span className="text-3xl sm:text-4xl font-black tracking-tighter tabular-nums">¥{cardConfirmedSales.toLocaleString()}</span>
               </div>
             </div>
           </div>

           {/* 見込み売上カード */}
           <div className="relative overflow-hidden bg-white border border-gray-200 rounded-2xl px-5 py-4 text-gray-900 shadow-sm group hover:shadow-md transition-all">
             <div className="absolute -top-4 -right-4 opacity-5 group-hover:scale-110 transition-transform duration-500">
               <CalendarCheck className="w-24 h-24" />
             </div>
             <div className="relative z-10 space-y-2">
               <div className="flex items-center justify-between gap-2">
                 <h2 className="text-xs font-bold uppercase tracking-wider text-gray-400">
                   {isCashBasis ? "見込み実入金（未決済の都度予約分）" : "見込み売上 (未決済の予約分)"}
                 </h2>
                 <div className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                   isCashBasis ? 'bg-emerald-50 text-emerald-700' : 'bg-purple-50 text-[var(--salon-purple)]'
                 }`}>
                   <CalendarCheck className="w-3 h-3" />
                   残りの予約: {reservationCount}件
                 </div>
               </div>
               <div className="flex items-baseline justify-between gap-2 flex-wrap">
                 <span className={`text-3xl sm:text-4xl font-black tracking-tighter tabular-nums ${
                   isCashBasis ? 'text-emerald-700' : 'text-[var(--salon-purple)]'
                 }`}>¥{cardEstimatedSales.toLocaleString()}</span>
                 <span className="text-[10px] text-gray-400 font-bold">
                   {isCashBasis ? "※既契約のコース消化予約は¥0" : "※料金表ベース（女性10%オフ適用）"}
                 </span>
               </div>
             </div>
           </div>
        </div>

        {/* 経営分析・収支レポート */}
        <div className="bg-white border border-gray-200 rounded-2xl p-5 sm:p-6 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h3 className="text-xl font-black text-gray-900 flex items-center gap-2">
              <TrendingUp className="w-6 h-6 text-[var(--salon-purple)]" />
              経営分析・収支レポート
              {isCashBasis && (
                <span className="text-xs font-black px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  実入金モード
                </span>
              )}
            </h3>
            
            {/* タブ切り替え */}
            <div className="flex bg-gray-100 p-1 rounded-xl">
              <Link 
                href={buildUrl('actual', activeBasis)}
                className={`px-4 py-2 text-sm font-bold rounded-lg transition-all ${activeTab === 'actual' ? 'bg-white text-[var(--salon-purple)] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
              >
                確定分のみ
              </Link>
              <Link 
                href={buildUrl('projected', activeBasis)}
                className={`px-4 py-2 text-sm font-bold rounded-lg transition-all ${activeTab === 'projected' ? 'bg-white text-[var(--salon-purple)] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}
              >
                見込み込み (未来の予約含む)
              </Link>
            </div>
          </div>
          
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            {/* スタッフ給与・交通費詳細 */}
            <div className="space-y-4">
              <h4 className="text-sm font-bold text-gray-400 border-b pb-2">スタッフ別 報酬内訳</h4>
              <div className="space-y-3">
                {displayStaffDetails.map(staff => (
                  <StaffReportCard 
                    key={staff.name} 
                    staff={staff} 
                    reservations={allTreatments || []}
                    activeTab={activeTab}
                    year={currentYear}
                    month={currentMonth}
                    today={today}
                  />
                ))}
                {displayStaffDetails.length === 0 && (
                  <p className="text-sm text-gray-400 font-bold text-center py-8 bg-gray-50 rounded-xl border border-dashed">
                    この月の稼働データはありません
                  </p>
                )}
              </div>
            </div>

            {/* 利益計算テーブル */}
            <div className="space-y-4">
              <h4 className="text-sm font-bold text-gray-400 border-b pb-2">店舗利益計算</h4>
              <StoreProfitCard
                year={currentYear}
                month={currentMonth}
                isCashBasis={isCashBasis}
                totalSales={displayTotalSales}
                visitCount={displayVisitCount}
                averageSpend={displayAverageSpend}
                totalPayroll={displayTotalPayroll}
                totalTransport={displayTotalTransport}
                grossProfit={displayGrossProfit}
                rentCost={FIXED_COSTS.rent}
                machineCost={FIXED_COSTS.machine}
                initialAdExpense={monthlyAdExpense}
              />
            </div>
          </div>

          {/* 月間施術リスト（アコーディオン） */}
          <MonthlyTreatmentsAccordion
            year={currentYear}
            month={currentMonth}
            rows={displayTreatmentRows}
            totalSales={displayTotalSales}
            averageSpend={displayAverageSpend}
            activeTab={activeTab}
            isCashBasis={isCashBasis}
          />
        </div>

        {/* オーナー（守屋）専用：スタッフ操作履歴（最新30件） */}
        {isOwner && staffActivity && (
          <StaffActivityPanel
            items={staffActivity.items}
            todayStr={today}
            yesterdayStr={yesterday}
            tableMissing={staffActivity.tableMissing}
            title="スタッフ操作履歴（直近14日・最大30件）"
          />
        )}

      </div>
    </div>
  );
}
