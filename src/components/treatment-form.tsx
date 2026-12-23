"use client";

import { LoadingSpinner } from "@/components/loading-spinner";
import { CustomerLineAlert } from "@/components/customer-line-alert";
import { LineChatPanel } from "@/components/line-chat-panel";
import { ReceiptIssueDialog } from "@/components/receipt-issue-dialog";
import { useState, useEffect } from "react";
import { format } from "date-fns";
import { ja } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { saveTreatmentDetails, sendTreatmentLineMessage } from "@/app/treatments/[id]/actions";
import { deleteTreatment } from "@/app/customers/[id]/actions";
import { cn } from "@/lib/utils";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { 
  ArrowLeft, 
  Save, 
  MessageCircle, 
  Plus, 
  Minus, 
  Zap, 
  Edit3, 
  CheckCircle2, 
  CreditCard,
  User,
  Activity,
  Camera,
  UploadCloud,
  X,
  ImageIcon,
  Trash2,
  ChevronRight,
  ChevronLeft,
  Calendar,
  Clock,
  Sparkles,
  Loader2,
  History,
  Copy,
  ExternalLink,
} from "lucide-react";
import { createClient } from "@/utils/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";

// タイプ定義
type TreatmentDetail = {
  id?: string;
  body_part: string;
  machine_type: 'IPL' | 'SHR';
  power_level: string;
};

type VisitInfo = {
  totalVisitsCount: number;
  contractVisitCount: number | null;
  contractName: string | undefined;
  contractInstallments: number | undefined;
  contractTotalAmount?: number | undefined;
  lastVisitDate: string | null;
  lastVisitId: string | null;
};

type PreviousTreatmentSummary = {
  id: string;
  visit_date: string;
  visit_time?: string | null;
  visit_count?: number | null;
  reserved_content?: string | null;
  payment_status?: string | null;
  payment_method?: string | null;
  payment_amount?: number | null;
  handpiece_ipl_count?: number | null;
  handpiece_shr_count?: number | null;
  notes?: string | null;
  image_paths?: string[] | null;
  staff?: { name?: string | null } | { name?: string | null }[] | null;
  contracts?: { course_name?: string | null } | { course_name?: string | null }[] | null;
  treatment_details?: TreatmentDetail[] | null;
};

// テーブル・ポイント表示用のグループ分け（3段）
const TABLE_GROUPS = [
  ["おでこ", "ほほ", "口周り", "あご", "くび"],
  ["肩回り", "脇", "乳首", "ひざ", "足首から先", "胸", "お腹", "もも", "すね", "背中", "お尻"],
  ["Vライン", "Iライン", "Oライン", "睾丸", "陰茎"]
];

// 全部位の定義をテーブルグループから平坦化して生成
const GRID_PARTS = TABLE_GROUPS.flat();

// コース定義
const COURSES: Record<string, string[]> = {
  "フェイスセット": ["おでこ", "ほほ", "口周り", "あご", "くび"],
  "VIOセット": ["Vライン", "Iライン", "Oライン", "睾丸", "陰茎"],
  "腰から下セット": ["お尻", "もも", "ひざ", "すね", "足首から先"],
  "首から下セット": [
    "肩回り", "脇", "乳首", "ひざ", "足首から先",
    "胸", "お腹", "もも", "すね", "背中",
    "お尻", "Vライン", "Iライン", "Oライン", "睾丸", "陰茎"
  ],
  "全身脱毛": GRID_PARTS
};

// 1から50までのパワー配列作成
const POWERS = Array.from({ length: 50 }, (_, i) => (i + 1).toString());

// ----- キャンペーン定義 -----
const PINSET_MONITOR_CAMPAIGN = "ピンセットモニター / 20分4,000円";
const CAMPAIGNS: Record<string, number> = {
  "周年キャンペーン / 全身15,000円": 15000,
  "スポットキャンペーン / 全身19,800円": 19800,
  "髭脱毛キャンペーン / フェイスセット9,800円": 9800,
  "全身モニター / 全身15,000円": 15000,
  [PINSET_MONITOR_CAMPAIGN]: 4000
};

// ----- 料金定義 -----

// 部位別料金
const PARTS_PRICING = {
  S_FACE: 2980,
  S_BODY: 3300,
  L_BODY: 4980,
  DELICATE: 5500
};

// どの部位がどの料金区分に該当するか
const PART_CATEGORIES: Record<string, number> = {
  // Sパーツ(顔)
  "おでこ": PARTS_PRICING.S_FACE, "ほほ": PARTS_PRICING.S_FACE, "口周り": PARTS_PRICING.S_FACE, "あご": PARTS_PRICING.S_FACE, "くび": PARTS_PRICING.S_FACE,
  // Sパーツ(身体)
  "肩回り": PARTS_PRICING.S_BODY, "脇": PARTS_PRICING.S_BODY, "乳首": PARTS_PRICING.S_BODY, "ひざ": PARTS_PRICING.S_BODY, "足首から先": PARTS_PRICING.S_BODY,
  // Lパーツ
  "胸": PARTS_PRICING.L_BODY, "お腹": PARTS_PRICING.L_BODY, "もも": PARTS_PRICING.L_BODY, "すね": PARTS_PRICING.L_BODY, "背中": PARTS_PRICING.L_BODY, "お尻": PARTS_PRICING.L_BODY,
  // デリケートゾーン
  "Vライン": PARTS_PRICING.DELICATE, "Iライン": PARTS_PRICING.DELICATE, "Oライン": PARTS_PRICING.DELICATE, "睾丸": PARTS_PRICING.DELICATE, "陰茎": PARTS_PRICING.DELICATE
};

// セット料金定義
const SET_PRICING: Record<string, Record<string, number>> = {
  "フェイスセット": { "1": 11500, "3": 32500, "6": 60000, "12": 115000 },
  "VIOセット": { "1": 20000, "3": 58000, "6": 110000, "12": 200000 },
  "腰から下セット": { "1": 25000, "3": 72000, "6": 140000, "12": 250000 },
  "首から下セット": { "1": 28000, "3": 80000, "6": 158000, "12": 280000 },
  "全身脱毛": { "1": 30000, "3": 85000, "6": 169000, "12": 300000 }
};

const extractCampaign = (notes: string | null) => {
  if (!notes) return "";
  const match = notes.match(/\[キャンペーン:\s*(.*?)\]/);
  return match ? match[1] : "";
};

const extractOptions = (notes: string | null) => {
  if (!notes) return { shaving: false, anesthesia: false };
  return {
    shaving: notes.includes('[オプション: 剃毛]'),
    anesthesia: notes.includes('[オプション: 麻酔]')
  };
};

const extractPinset = (notes: string | null, reservedContent: string | null): "" | "20" | "40" => {
  if (notes) {
    if (notes.includes('[ピンセット脱毛: 40分]') || notes.includes('ピンセット脱毛(40分)')) return "40";
    if (notes.includes('[ピンセット脱毛: 20分]') || notes.includes('ピンセット脱毛(20分)')) return "20";
  }
  if (reservedContent) {
    if (reservedContent.includes('ピンセット脱毛(40分)') || reservedContent.includes('ピンセット40分')) return "40";
    if (reservedContent.includes('ピンセット脱毛(20分)') || reservedContent.includes('ピンセット20分') || reservedContent.includes('ピンセット脱毛')) return "20";
  }
  return "";
};

const stripMeta = (notes: string | null) => {
  if (!notes) return "";
  return notes
    .replace(/\[キャンペーン:\s*(.*?)\]\n?/g, "")
    .replace(/\[オプション:\s*剃毛\]\n?/g, "")
    .replace(/\[オプション:\s*麻酔\]\n?/g, "")
    .replace(/\[ピンセット脱毛:\s*(20|40)分\]\n?/g, "")
    .replace(/\[キャンセル処理:\s*一回分消費\]\n?/g, "")
    .trim();
};

export default function TreatmentForm({ 
  treatment, 
  treatmentDetails,
  staffList,
  visitInfo,
  previousTreatment = null,
  pagination
}: { 
  treatment: any, 
  treatmentDetails: TreatmentDetail[],
  staffList: { id: string, name: string }[],
  visitInfo: VisitInfo,
  previousTreatment?: PreviousTreatmentSummary | null,
  pagination?: { prevId: string | null; nextId: string | null; }
}) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPreviousModal, setShowPreviousModal] = useState(false);
  
  // キャンペーン・オプション・ピンセット脱毛の状態
  const [selectedCampaign, setSelectedCampaign] = useState<string>(extractCampaign(treatment.notes));
  const initialOptions = extractOptions(treatment.notes);
  const [hasShaving, setHasShaving] = useState(initialOptions.shaving);
  const [hasAnesthesia, setHasAnesthesia] = useState(initialOptions.anesthesia);
  const [pinsetMinutes, setPinsetMinutes] = useState<"" | "20" | "40">(
    extractPinset(treatment.notes, treatment.reserved_content)
  );

  // 予約時の内容（reserved_content）から、部位リストを復元（ピンセット表記は除外）
  const rawReservedItems = treatment.reserved_content
    ? treatment.reserved_content
        .split("、")
        .filter((item: string) => item && !item.startsWith("ピンセット"))
    : [];
  const initialCourseItem = rawReservedItems.find((item: string) => COURSES[item]) || null;
  const initialPointItems = rawReservedItems.filter((item: string) => !COURSES[item] && GRID_PARTS.includes(item));

  const predictedParts: string[] = [];
  if (initialCourseItem) {
    predictedParts.push(...COURSES[initialCourseItem]);
  }
  predictedParts.push(...initialPointItems);

  const [selectedParts, setSelectedParts] = useState<string[]>(
    treatmentDetails.length > 0 
      ? treatmentDetails.map(d => d.body_part) 
      : predictedParts
  );
  const [bulkMachineType, setBulkMachineType] = useState<'IPL' | 'SHR' | ''>('');
  const [bulkPower, setBulkPower] = useState<string>('');
  const [staffId, setStaffId] = useState<string>(treatment.staff_id || "");
  const [currentVisitDate, setCurrentVisitDate] = useState(treatment.visit_date);
  const [showDatePicker, setShowDatePicker] = useState(false);

  // 新規追加フィールドの状態
  const hasActiveContract = !!(visitInfo.contractTotalAmount && visitInfo.contractInstallments);
  const [paymentStatus, setPaymentStatus] = useState<string>(
    treatment.payment_status || (hasActiveContract ? "一括支払い済み" : "")
  );
  const [paymentMethod, setPaymentMethod] = useState<string>(treatment.payment_method ?? "");
  const [paymentAmount, setPaymentAmount] = useState<string>(treatment.payment_amount?.toString() ?? "");
  const [handpieceIpl, setHandpieceIpl] = useState<string>(treatment.handpiece_ipl_count?.toString() ?? "");
  const [handpieceShr, setHandpieceShr] = useState<string>(treatment.handpiece_shr_count?.toString() ?? "");
  const [status, setStatus] = useState<string>(treatment.status ?? "通常");
  const initialCancelType = (treatment.notes || "").includes("[キャンセル処理: 一回分消費]")
    ? "consume"
    : (treatment.cancellation_fee?.toString() ?? "0");
  const [cancellationFee, setCancellationFee] = useState<string>(initialCancelType);
  
  // 新規：本日一括支払い時のセット契約情報
  const [newSelectedSet, setNewSelectedSet] = useState<string>("");
  const [newSetInstallments, setNewSetInstallments] = useState<string>("3"); // 3, 6, 12

  // 次回予約・メモ・来店回数の状態（紙カルテAI読み取りでも反映できるようにControlled化）
  const [visitCount, setVisitCount] = useState<string>(
    (treatment.visit_count || visitInfo.totalVisitsCount || 1).toString()
  );
  const [nextReservationDate, setNextReservationDate] = useState<string>(treatment.next_reservation_date || "");
  const [nextReservationTime, setNextReservationTime] = useState<string>(treatment.next_reservation_time ? treatment.next_reservation_time.substring(0, 5) : "");
  const [notesText, setNotesText] = useState<string>(stripMeta(treatment.notes));
  const [isScanningSheet, setIsScanningSheet] = useState<boolean>(false);

  // 表示モードの切り替え
  const [isEditMode, setIsEditMode] = useState(
    treatmentDetails.length === 0 && (!treatment.payment_status || treatment.payment_status === "") && (!treatment.image_paths || treatment.image_paths.length === 0)
  );

  // 画像関連の状態
  const [imagePaths, setImagePaths] = useState<string[]>(treatment.image_paths ?? []);
  const [previewImageUrl, setPreviewImageUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const supabaseBrowser = createClient();
  const [isLineSending, setIsLineSending] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleDeleteTreatment = async () => {
    const dateLabel = currentVisitDate ? format(new Date(currentVisitDate), "yyyy年M月d日") : "";
    if (!window.confirm(`${dateLabel}（${treatment.customers?.name || "お客様"}様）のカルテを削除してもよろしいですか？\nこの操作は取り消せません。`)) {
      return;
    }

    setIsDeleting(true);
    try {
      const result = await deleteTreatment(treatment.id, treatment.customer_id);
      if (result.success) {
        toast.success("カルテを削除しました");
        window.location.href = "/treatments";
      } else {
        toast.error(result.error || "削除に失敗しました");
        setIsDeleting(false);
      }
    } catch (err) {
      console.error(err);
      toast.error("削除中にエラーが発生しました");
      setIsDeleting(false);
    }
  };

  const handleLineMessage = async () => {
    if (!treatment.customers?.line_user_id) {
       toast.error("LINE IDが登録されていません");
       return;
    }
    setIsLineSending(true);
    try {
      const result = await sendTreatmentLineMessage(treatment.id);
      if (result.success) toast.success("LINEでお礼メッセージを送信しました！");
      else toast.error(result.error);
    } catch (err) {
      toast.error("送信中にエラーが発生しました");
    } finally {
      setIsLineSending(false);
    }
  };

  // ----- 金額の自動計算ロジック -----
  const isFemale = treatment.customers?.gender === '女性';
  // 手動で金額が変更されたかどうかをトラッキング（自動計算を上書きさせないため）
  // ※「一括支払い済み」で過去に0円で保存されてしまっていた場合は、自動計算で「契約総額÷回数」を上書き表示できるように false とする
  const [isAmountManuallyEdited, setIsAmountManuallyEdited] = useState(
    treatment.payment_amount !== null &&
    treatment.payment_amount !== undefined &&
    !(treatment.payment_status === '一括支払い済み' && treatment.payment_amount === 0)
  );


  // 初期の部位ごとの出力データ
  // 形式: { "おでこ": { machine_type: 'IPL', power_level: '15' } }
  const initialDetailsState = treatmentDetails.reduce((acc, detail) => {
    // 既存データの部位名揺れ吸収（例: 口回り -> 口周り）
    let partName = detail.body_part;
    if (partName === '口回り') partName = '口周り';
    if (partName === '足首先') partName = '足首から先';

    acc[partName] = {
      machine_type: detail.machine_type,
      power_level: detail.power_level || ""
    };
    return acc;
  }, {} as Record<string, Omit<TreatmentDetail, 'body_part'>>);

  const [details, setDetails] = useState<Record<string, Omit<TreatmentDetail, 'body_part'>>>(initialDetailsState);

  const handleCopyPreviousDetails = () => {
    const prevList = previousTreatment?.treatment_details || [];
    if (prevList.length === 0) {
      toast.info("前回の出力データがありません");
      return;
    }
    const nextDetails: Record<string, Omit<TreatmentDetail, "body_part">> = {};
    const nextParts: string[] = [];
    for (const d of prevList) {
      let partName = d.body_part;
      if (partName === "口回り") partName = "口周り";
      if (partName === "足首先") partName = "足首から先";
      nextDetails[partName] = {
        machine_type: d.machine_type === "SHR" ? "SHR" : "IPL",
        power_level: d.power_level || "",
      };
      if (!nextParts.includes(partName)) nextParts.push(partName);
    }
    setDetails(nextDetails);
    setSelectedParts(nextParts);
    setShowPreviousModal(false);
    toast.success(`前回の出力表（${nextParts.length}部位）をコピーしました`);
  };

  // 予約時の内容から、コースまたは部位を初期化
  const [bookedCourse, setBookedCourse] = useState<string | null>(initialCourseItem);
  const [bookedPoints, setBookedPoints] = useState<string[]>(initialPointItems);

  useEffect(() => {
    let baseTotal = 0;
    const isPinsetMonitor = selectedCampaign === PINSET_MONITOR_CAMPAIGN;
    const isFixedLightCampaign = !!(selectedCampaign && !isPinsetMonitor && CAMPAIGNS[selectedCampaign]);

    // 1. 光脱毛（コース / ポイント / 出力表）の料金計算
    if (isFixedLightCampaign) {
      baseTotal = CAMPAIGNS[selectedCampaign];
    } else {
      // 「一括支払い済み」の場合、既に支払った契約総額÷回数の1回あたり金額（＋コース外の追加ポイントがあれば加算）
      if (paymentStatus === '一括支払い済み') {
        const contractTotal = visitInfo.contractTotalAmount ?? treatment.contracts?.total_amount ?? 0;
        const contractInst = visitInfo.contractInstallments ?? treatment.contracts?.installments ?? 1;
        let perVisitAmount = 0;

        if (contractTotal > 0 && contractInst > 0) {
          perVisitAmount = Math.floor(contractTotal / contractInst);
        } else if (bookedCourse && visitInfo.contractInstallments) {
          const fallbackTotal = SET_PRICING[bookedCourse]?.[String(visitInfo.contractInstallments)] || 0;
          perVisitAmount = Math.floor(fallbackTotal / visitInfo.contractInstallments);
        }

        const courseParts = bookedCourse ? (COURSES[bookedCourse] || []) : [];
        let extraPointsTotal = 0;
        bookedPoints.forEach(part => {
          if (!courseParts.includes(part)) {
            extraPointsTotal += PART_CATEGORIES[part] || 0;
          }
        });
        if (isFemale && extraPointsTotal > 0) {
          extraPointsTotal = Math.floor(extraPointsTotal * 0.9);
        }

        baseTotal = perVisitAmount + extraPointsTotal;
      }
      // 本日一括支払いの場合（セット料金を加算）
      else if (paymentStatus === '本日一括支払い') {
        const targetSet = newSelectedSet || bookedCourse || "";
        if (targetSet && newSetInstallments) {
          const setPrice = SET_PRICING[targetSet]?.[newSetInstallments] || 0;
          baseTotal += setPrice;
        }
      } 
      // 都度払い（または支払い状況が未選択）の場合：コース料金（1回分）＋コース外の追加ポイント料金（どちらも未選択なら出力表の入力部位から計算）
      else {
        const courseParts = bookedCourse ? (COURSES[bookedCourse] || []) : [];
        if (bookedCourse) {
          baseTotal += SET_PRICING[bookedCourse]?.["1"] || 0;
        }

        if (bookedPoints.length > 0) {
          bookedPoints.forEach(part => {
            if (!courseParts.includes(part)) {
              baseTotal += PART_CATEGORIES[part] || 0;
            }
          });
        } else if (!bookedCourse) {
          // コースもポイントも選ばれていない場合は、出力表に入力された部位から計算
          Object.keys(details).forEach(part => {
            const data = details[part];
            if (data && (data.power_level || "").trim() !== "") {
              baseTotal += PART_CATEGORIES[part] || 0;
            }
          });
        }
      }

      // 女性割引（10%オフ）※端数切り捨て（一括支払い済みの契約単価は既に割引後のため除外）
      if (isFemale && baseTotal > 0 && paymentStatus !== '一括支払い済み') {
        baseTotal = Math.floor(baseTotal * 0.9);
      }
    }

    // 2. ピンセット脱毛の料金加算（20分=6,000円 / 40分=12,000円、ピンセットモニター選択時は20分=4,000円 / 40分=8,000円）
    const effectivePinsetMinutes = pinsetMinutes || (isPinsetMonitor ? "20" : "");
    if (effectivePinsetMinutes) {
      const unitPrice = isPinsetMonitor ? 4000 : 6000;
      const units = effectivePinsetMinutes === "40" ? 2 : 1;
      baseTotal += unitPrice * units;
    }

    // 3. オプション加算
    if (hasShaving) baseTotal += 1500;
    if (hasAnesthesia) baseTotal += 2200;

    // 手動で金額欄を直接書き換えていない限り、常に最新の金額を反映
    if (!isAmountManuallyEdited) {
      setPaymentAmount(baseTotal.toString());
    }
  }, [paymentStatus, newSelectedSet, newSetInstallments, bookedCourse, bookedPoints, details, isFemale, isAmountManuallyEdited, selectedCampaign, hasShaving, hasAnesthesia, pinsetMinutes, visitInfo.contractTotalAmount, visitInfo.contractInstallments]);

  const [visitTime, setVisitTime] = useState(treatment.visit_time ? treatment.visit_time.substring(0, 5) : "");

  const visitDate = new Date(currentVisitDate);

  // 部位の選択切り替え（出力表の上部にあるボタン）
  const togglePart = (part: string) => {
    setSelectedParts(prev => 
      prev.includes(part) ? prev.filter(p => p !== part) : [...prev, part]
    );
  };

  // === 計算ロジック ===
  // コースとポイントで「予約された（施術予定の）すべての部位」を算出
  const bookedAllParts = new Set<string>();
  if (bookedCourse) {
    (COURSES[bookedCourse] || []).forEach(p => bookedAllParts.add(p));
  }
  bookedPoints.forEach(p => bookedAllParts.add(p));
  const bookedArray = Array.from(bookedAllParts);



  // コースの選択（トグル - 単一選択）＋出力表の選択部位も連動＋金額を再計算
  const selectCourse = (courseName: string) => {
    const nextCourse = bookedCourse === courseName ? null : courseName;
    setBookedCourse(nextCourse);
    if (nextCourse && paymentStatus === '本日一括支払い') {
      setNewSelectedSet(nextCourse);
    }
    setIsAmountManuallyEdited(false);

    // 出力表の選択ボタン（紫色）もコース＋ポイントに合わせて連動更新
    const nextSelected = new Set<string>(bookedPoints);
    if (nextCourse && COURSES[nextCourse]) {
      COURSES[nextCourse].forEach(p => nextSelected.add(p));
    }
    setSelectedParts(Array.from(nextSelected));
  };

  // ポイントの選択（複数選択）＋出力表の選択部位も連動＋金額を再計算
  const togglePoint = (part: string) => {
    const isRemoving = bookedPoints.includes(part);
    const nextPoints = isRemoving
      ? bookedPoints.filter(p => p !== part)
      : [...bookedPoints, part];
    setBookedPoints(nextPoints);
    setIsAmountManuallyEdited(false);

    setSelectedParts(prev => {
      if (isRemoving) {
        // コースに含まれている部位でなければ出力表の選択からも外す
        const courseParts = bookedCourse ? (COURSES[bookedCourse] || []) : [];
        if (!courseParts.includes(part)) {
          return prev.filter(p => p !== part);
        }
        return prev;
      } else {
        return prev.includes(part) ? prev : [...prev, part];
      }
    });
  };

  // 表へ反映ボタンを押した時の処理
  const applySettingsToTable = () => {
    if (selectedParts.length === 0) {
      toast.error("先に出力表の上から施術箇所を選択してください");
      return;
    }
    if (!bulkMachineType || !bulkPower) {
      toast.error("照射種類と強さを両方選択してください");
      return;
    }

    setDetails(prev => {
      const next = { ...prev };
      selectedParts.forEach(part => {
        next[part] = {
          ...(next[part] || {}),
          machine_type: bulkMachineType as 'IPL' | 'SHR',
          power_level: bulkPower
        };
      });
      return next;
    });

    // 反映したら選択状態を解除する
    setSelectedParts([]);
    toast.success("下の表に反映しました");
  };

  // 全クリア機能
  const clearAllDetails = () => {
    if (Object.keys(details).length === 0) return;
    setDetails({});
    toast.success("出力をすべてクリアしました");
  };

  // 個別クリア
  const clearPartDetail = (part: string) => {
    setDetails(prev => {
      const next = { ...prev };
      delete next[part];
      return next;
    });
  };

  // 画像アップロード処理（アップロード前に自動で軽量圧縮してから保存）
  const compressImageToBlob = (file: File, maxSize = 1280, quality = 0.82): Promise<Blob> => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new window.Image();
        img.onload = () => {
          let width = img.width;
          let height = img.height;
          if (width > height && width > maxSize) {
            height = Math.round((height * maxSize) / width);
            width = maxSize;
          } else if (height >= width && height > maxSize) {
            width = Math.round((width * maxSize) / height);
            height = maxSize;
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(file);
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          canvas.toBlob(
            (blob) => resolve(blob || file),
            "image/jpeg",
            quality
          );
        };
        img.onerror = () => resolve(file);
        img.src = event.target?.result as string;
      };
      reader.onerror = () => resolve(file);
      reader.readAsDataURL(file);
    });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    setIsUploading(true);
    const newPaths = [...imagePaths];

    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const compressedBlob = await compressImageToBlob(file, 1280, 0.82);
        const fileName = `${treatment.id}/${Date.now()}-${i}.jpg`;
        
        const { data, error } = await supabaseBrowser.storage
          .from('treatment-images')
          .upload(fileName, compressedBlob, { contentType: 'image/jpeg' });

        if (error) throw error;
        if (data) newPaths.push(data.path);
      }
      setImagePaths(newPaths);
      toast.success("画像をアップロードしました");
    } catch (error) {
      console.error("Upload error:", error);
      toast.error("画像のアップロードに失敗しました");
    } finally {
      setIsUploading(false);
    }
  };

  // スマホ写真を圧縮してBase64化するヘルパー（高速通信＆ペイロード上限対策）
  const compressImageToBase64 = (file: File): Promise<{ base64: string; mimeType: string }> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new window.Image();
        img.onload = () => {
          const MAX_SIZE = 1600;
          let width = img.width;
          let height = img.height;
          if (width > height && width > MAX_SIZE) {
            height = Math.round((height * MAX_SIZE) / width);
            width = MAX_SIZE;
          } else if (height >= width && height > MAX_SIZE) {
            width = Math.round((width * MAX_SIZE) / height);
            height = MAX_SIZE;
          }
          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            reject(new Error("Canvas context error"));
            return;
          }
          ctx.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
          const base64 = dataUrl.split(",")[1];
          resolve({ base64, mimeType: "image/jpeg" });
        };
        img.onerror = reject;
        img.src = event.target?.result as string;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  };

  // 紙の施術シート写真をAIで読み取って各項目へ自動反映＋施術写真にも添付
  const handlePaperSheetScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsScanningSheet(true);
    try {
      // 1. まず画像を圧縮してAI解析とStorage保存を並列実行
      const { base64, mimeType } = await compressImageToBase64(file);

      const fileExt = file.name.split(".").pop() || "jpg";
      const fileName = `${treatment.id}/sheet-${Date.now()}.${fileExt}`;

      const [ocrRes, uploadRes] = await Promise.all([
        fetch("/api/treatments/ocr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageBase64: base64, mimeType }),
        }).then((r) => r.json()),
        supabaseBrowser.storage.from("treatment-images").upload(fileName, file),
      ]);

      // 原本写真も施術写真リストに追加
      if (uploadRes.data?.path) {
        setImagePaths((prev) => [...prev, uploadRes.data.path]);
      }

      if (!ocrRes.success) {
        toast.error(ocrRes.error || "紙カルテの読み取りに失敗しました");
        return;
      }

      const d = ocrRes.data;

      // 2. コース・ポイントの反映
      if (d.booked_course && COURSES[d.booked_course]) {
        setBookedCourse(d.booked_course);
      }
      if (Array.isArray(d.booked_points) && d.booked_points.length > 0) {
        const validPoints = d.booked_points.filter((p: string) => GRID_PARTS.includes(p));
        if (validPoints.length > 0) {
          setBookedPoints(validPoints);
        }
      }

      // 3. 出力表（details）の反映
      if (Array.isArray(d.details) && d.details.length > 0) {
        setDetails((prev) => {
          const next = { ...prev };
          d.details.forEach((item: any) => {
            let part = item.body_part;
            if (part === "口回り" || part === "鼻下") part = "口周り";
            if (part === "わき") part = "脇";
            if (part === "おなか") part = "お腹";
            if (part === "足首先") part = "足首から先";

            if (GRID_PARTS.includes(part) && item.power_level) {
              next[part] = {
                machine_type: item.machine_type === "SHR" ? "SHR" : "IPL",
                power_level: String(item.power_level),
              };
            }
          });
          return next;
        });

        // もしコース・ポイントに丸が無く、出力表だけに数字が書かれていた場合はポイントを自動セット
        if (!d.booked_course && (!d.booked_points || d.booked_points.length === 0)) {
          const filledParts = d.details
            .map((item: any) => {
              let part = item.body_part;
              if (part === "口回り" || part === "鼻下") part = "口周り";
              if (part === "わき") part = "脇";
              if (part === "おなか") part = "お腹";
              if (part === "足首先") part = "足首から先";
              return part;
            })
            .filter((p: string) => GRID_PARTS.includes(p));
          if (filledParts.length > 0) {
            setBookedPoints(Array.from(new Set(filledParts)));
          }
        }
      }

      // 4. 支払い状況・方法・金額の反映
      if (d.payment_status) {
        setPaymentStatus(d.payment_status);
      }
      if (d.payment_method) {
        setPaymentMethod(d.payment_method);
      }
      if (d.payment_amount !== null && d.payment_amount !== undefined) {
        setPaymentAmount(String(d.payment_amount));
        setIsAmountManuallyEdited(true); // 紙に手書きされた金額を最優先で固定
      }

      // 5. 来店回数・ハンドピース数値の反映
      if (d.visit_count !== null && d.visit_count !== undefined) {
        setVisitCount(String(d.visit_count));
      }
      if (d.handpiece_ipl_count !== null && d.handpiece_ipl_count !== undefined) {
        setHandpieceIpl(String(d.handpiece_ipl_count));
      }
      if (d.handpiece_shr_count !== null && d.handpiece_shr_count !== undefined) {
        setHandpieceShr(String(d.handpiece_shr_count));
      }

      // 6. 施術メモの反映
      if (d.notes) {
        setNotesText((prev) => (prev ? `${prev}\n${d.notes}` : d.notes));
      }

      // 7. 次回予約日時（年をまたぐ12月→1月なども自動判定）の反映
      if (d.next_reservation_month && d.next_reservation_day) {
        const baseDate = currentVisitDate ? new Date(currentVisitDate) : new Date();
        let targetYear = baseDate.getFullYear();
        const baseMonth = baseDate.getMonth() + 1;
        if (d.next_reservation_month < baseMonth) {
          targetYear += 1;
        }
        const mm = String(d.next_reservation_month).padStart(2, "0");
        const dd = String(d.next_reservation_day).padStart(2, "0");
        setNextReservationDate(`${targetYear}-${mm}-${dd}`);
      }
      if (d.next_reservation_time) {
        setNextReservationTime(d.next_reservation_time);
      }

      toast.success("紙の施術シートから自動入力しました！内容をご確認ください✨");
    } catch (error) {
      console.error("Paper sheet scan error:", error);
      toast.error("画像の読み取り中にエラーが発生しました");
    } finally {
      setIsScanningSheet(false);
      e.target.value = "";
    }
  };

  const removeImage = (pathToRemove: string) => {
    setImagePaths(prev => prev.filter(p => p !== pathToRemove));
  };

  const getPublicUrl = (path: string) => {
    return supabaseBrowser.storage.from('treatment-images').getPublicUrl(path).data.publicUrl;
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting || isDeleting) return;

    const formElement = e.currentTarget;

    // === 保存前のチェック ===
    // 予約（コースやポイント）として選択されているが、出力が未入力の部位を探す
    const missingParts = bookedArray.filter(part => {
      const data = details[part];
      return !data || (data.power_level || "").trim() === '';
    });

    if (missingParts.length > 0) {
      const confirmMessage = `以下の施術予定部位の出力が入力されていません。\n\n${missingParts.join('、')}\n\nこのまま保存してよろしいでしょうか？`;
      if (!window.confirm(confirmMessage)) {
        return; // キャンセルされた場合は保存を中断
      }
    }

    const formData = new FormData(formElement);
    setIsSubmitting(true);
    try {
      const detailsArray = Object.entries(details)
        .filter((entry) => (entry[1].power_level || "").trim() !== '') 
        .map(([part, data]) => ({
          body_part: part,
          machine_type: data.machine_type,
          power_level: data.power_level || ""
        }));

      const result = await saveTreatmentDetails(treatment.id, formData, detailsArray);
      
      if (result.success) {
        toast.success("カルテを保存しました");
        // 成功時は遷移するまでローディングを出し続ける
        window.location.href = "/treatments";
      } else {
        toast.error(`保存に失敗しました: ${result.error}`);
        setIsSubmitting(false);
      }
    } catch (error: any) {
      if (error?.digest?.startsWith("NEXT_REDIRECT")) {
        throw error; // リダイレクトはエラーではない
      }
      console.error(error);
      toast.error("システムエラーが発生しました");
      setIsSubmitting(false);
    }
  };

  return (
    <div className="pb-24 max-w-4xl mx-auto bg-white min-h-screen relative text-slate-800"> 
      
      {/* 戻るボタンと前後の移動 */}
      <div className="p-4 flex items-center justify-between border-b">
        <Link href="/treatments" className="inline-flex items-center text-sm font-medium hover:underline text-[var(--salon-purple)] shrink-0 w-20">
          <ArrowLeft className="mr-1 h-4 w-4" />
          戻る
        </Link>
        
        <span className="font-semibold text-lg flex-1 text-center truncate">
          {isEditMode ? "施術シート入力" : "施術記録（来店履歴）"}
        </span>

        <div className="flex items-center justify-end gap-1 shrink-0 w-20">
          <Link 
            href={pagination?.prevId ? `/treatments/${pagination.prevId}` : '#'} 
            title="前の記録"
            className={cn(
              "p-2 rounded-md transition-colors", 
              pagination?.prevId ? "hover:bg-gray-100 text-gray-700" : "text-gray-200 pointer-events-none"
            )}
          >
            <ChevronLeft className="w-5 h-5" />
          </Link>
          <Link 
            href={pagination?.nextId ? `/treatments/${pagination.nextId}` : '#'} 
            title="次の記録"
            className={cn(
              "p-2 rounded-md transition-colors", 
              pagination?.nextId ? "hover:bg-gray-100 text-gray-700" : "text-gray-200 pointer-events-none"
            )}
          >
            <ChevronRight className="w-5 h-5" />
          </Link>
        </div>
      </div>

      {(isSubmitting || isDeleting) && (
        <LoadingSpinner
          message={isDeleting ? "カルテを削除しています..." : "カルテを保存しています..."}
        />
      )}

      <div className="px-3 sm:px-4 py-3 sm:py-5 space-y-4 sm:space-y-6">
        
        {/* LINE未連携の大きなアナウンスバナー＋専用QRモーダル */}
        {treatment.customer_id && (
          <CustomerLineAlert
            customerId={treatment.customer_id}
            customerName={treatment.customers?.name || "お客様"}
            lineUserId={treatment.customers?.line_user_id}
          />
        )}

        {/* 顧客・来店概要カード（コンパクト凝縮版） */}
        <div className="bg-[var(--salon-purple)]/[0.03] border border-[var(--salon-purple)]/10 rounded-xl p-3 sm:p-4 space-y-2.5 shadow-sm">
          {/* 1段目：お客様名（左）＋ 施術日・開始時間（右） */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center flex-wrap gap-2 min-w-0">
              <h1 className="text-lg sm:text-xl font-black tracking-tight text-gray-900 group truncate">
                <Link href={`/customers/${treatment.customer_id}`} className="hover:text-[var(--salon-purple)] transition-colors inline-flex items-center gap-0.5">
                  {treatment.customers?.name}
                  <span className="text-xs font-normal text-gray-400 ml-0.5">様</span>
                  <ChevronRight className="w-3.5 h-3.5 text-gray-300 opacity-0 group-hover:opacity-100 transition-opacity" />
                </Link>
              </h1>
              {treatment.customers?.line_user_id && (
                <span className="bg-emerald-50 border border-emerald-200 text-[#06C755] text-[10px] font-black px-2 py-0.5 rounded-full">
                  LINE連携済
                </span>
              )}
              <span className="bg-white border text-[9px] font-bold text-gray-400 px-1.5 py-0.5 rounded-full">
                #{treatment.id.substring(0, 6)}
              </span>
            </div>

            <div className="flex items-baseline gap-1.5 shrink-0 tabular-nums">
              <span className="text-base sm:text-lg font-black text-gray-900">
                {currentVisitDate ? format(visitDate, "yyyy.MM.dd", { locale: ja }) : "--"}
              </span>
              {visitTime && (
                <span className="text-sm sm:text-base font-black text-[var(--salon-purple)]">
                  {visitTime.substring(0, 5)}〜
                </span>
              )}
            </div>
          </div>

          {/* 2段目：来店回数・前回・契約バッジ */}
          <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
            <span className="bg-white border border-[var(--salon-teal)]/20 text-[var(--salon-teal-dark)] px-2 py-0.5 rounded-md flex items-center gap-1">
              <Activity className="w-2.5 h-2.5" />
              来店: {visitCount || visitInfo.totalVisitsCount}回目
            </span>
            {previousTreatment ? (
              <button
                type="button"
                onClick={() => setShowPreviousModal(true)}
                className="bg-purple-50 border border-purple-300 text-[var(--salon-purple)] px-2.5 py-0.5 rounded-md inline-flex items-center gap-1 hover:bg-purple-100 active:scale-95 transition-all font-black shadow-2xs"
              >
                <History className="w-3 h-3" />
                前回の施術を見る ({format(new Date(previousTreatment.visit_date), "M/d")})
              </button>
            ) : visitInfo.lastVisitDate ? (
              <Link
                href={`/treatments/${visitInfo.lastVisitId}`}
                className="bg-white border border-gray-200 text-gray-500 px-2 py-0.5 rounded-md flex items-center gap-1 hover:bg-gray-50 transition-colors"
              >
                前回: {format(new Date(visitInfo.lastVisitDate), "M/d")}
              </Link>
            ) : null}
            {visitInfo.contractVisitCount !== null && visitInfo.contractName && (
              <span className="bg-white border border-[var(--salon-purple)]/20 text-[var(--salon-purple)] px-2 py-0.5 rounded-md">
                {visitInfo.contractName} ({visitInfo.contractVisitCount}/{visitInfo.contractInstallments ?? "-"})
              </span>
            )}
            <div className="ml-auto">
              <ReceiptIssueDialog
                treatmentId={treatment.id}
                customerName={treatment.customers?.name || "お客様"}
                hasLineLinked={Boolean(treatment.customers?.line_user_id)}
                defaultVisitDate={currentVisitDate || treatment.visit_date || ""}
                defaultAmount={
                  parseInt(paymentAmount, 10) ||
                  treatment.payment_amount ||
                  0
                }
                defaultMenuContent={
                  bookedCourse ||
                  visitInfo.contractName ||
                  (bookedPoints.length > 0 ? bookedPoints.join("、") : "") ||
                  treatment.reserved_content ||
                  (treatmentDetails.length > 0
                    ? treatmentDetails.map((d: any) => d.body_part).join("、")
                    : "脱毛施術")
                }
                defaultPaymentMethod={paymentMethod || treatment.payment_method || "現金"}
              />
            </div>
          </div>

          {/* 3段目：担当スタッフ・日時変更・キャンセル（コンパクトに集約） */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-[var(--salon-purple)]/10">
            {/* 担当者選択 */}
            <div className="flex items-center gap-2">
              <Label className="text-[11px] font-bold text-gray-500 flex items-center gap-1 shrink-0 w-16">
                <User className="w-3 h-3" />
                担当者
              </Label>
              {isEditMode ? (
                <div className="relative flex-1">
                  <select
                    value={staffId || ""}
                    onChange={(e) => setStaffId(e.target.value)}
                    className="h-9 w-full bg-white border border-gray-200 rounded-lg text-xs font-black text-gray-800 px-2.5 outline-none focus:ring-2 focus:ring-[var(--salon-purple)]/20 transition-all cursor-pointer appearance-none shadow-sm"
                  >
                    <option value="">選択してください</option>
                    {staffList.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                    <ChevronRight className="w-3.5 h-3.5 rotate-90" />
                  </div>
                </div>
              ) : (
                <div className="h-9 flex-1 flex items-center px-3 bg-gray-50 border rounded-lg text-xs font-black text-gray-800">
                  {staffList.find(s => s.id === staffId)?.name || "未設定"}
                </div>
              )}
            </div>

            {/* 施術日時変更 ＋ キャンセルボタン */}
            <div className="flex items-center gap-1.5">
              <Label className="text-[11px] font-bold text-gray-500 flex items-center gap-1 shrink-0 w-16 sm:w-auto">
                <Calendar className="w-3 h-3" />
                日時
              </Label>
              {isEditMode ? (
                <div className="flex items-center gap-1.5 flex-1">
                  <Button 
                    type="button"
                    onClick={() => setShowDatePicker(!showDatePicker)}
                    variant="outline"
                    className={cn(
                      "h-9 px-2.5 flex-1 font-bold text-[11px] rounded-lg shadow-sm border-gray-200",
                      showDatePicker && "border-[var(--salon-yellow)] bg-[var(--salon-yellow)]/5 text-[var(--salon-yellow-dark)]"
                    )}
                  >
                    日付変更
                  </Button>
                  <Input
                    type="time"
                    value={visitTime}
                    onChange={(e) => setVisitTime(e.target.value)}
                    className="h-9 w-24 bg-white border border-gray-200 rounded-lg text-xs font-black text-gray-800 px-2"
                  />
                  <Button
                    type="button"
                    variant={status === "キャンセル" ? "default" : "outline"}
                    size="sm"
                    onClick={() => setStatus(status === "キャンセル" ? "通常" : "キャンセル")}
                    className={cn(
                      "font-bold text-[11px] rounded-lg h-9 px-2.5 shrink-0 transition-all",
                      status === "キャンセル"
                        ? "bg-red-500 hover:bg-red-600 text-white shadow-sm"
                        : "border-red-200 text-red-500 hover:bg-red-50 bg-white"
                    )}
                  >
                    <X className="w-3 h-3 mr-0.5" />
                    {status === "キャンセル" ? "取消" : "キャンセル"}
                  </Button>
                  {showDatePicker && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/20 backdrop-blur-sm" onClick={() => setShowDatePicker(false)}>
                      <div className="bg-white p-5 rounded-2xl shadow-2xl border flex flex-col gap-3 animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
                         <Label className="font-bold text-gray-700 text-sm">新しい日付を選択</Label>
                         <Input 
                          type="date" 
                          value={currentVisitDate}
                          onChange={(e) => {
                            setCurrentVisitDate(e.target.value);
                            setShowDatePicker(false);
                          }}
                          className="h-11 w-60 bg-white border-2 border-[var(--salon-purple)] text-base font-bold"
                        />
                        <Button size="sm" variant="ghost" className="text-gray-400" onClick={() => setShowDatePicker(false)}>閉じる</Button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="h-9 flex-1 flex items-center px-3 bg-gray-50 border rounded-lg text-xs font-black text-gray-800 italic">
                  {format(visitDate, "yyyy年MM月dd日", { locale: ja })} {visitTime || ""}〜
                </div>
              )}
            </div>
          </div>

          {/* キャンセル選択時に開くパネル */}
          {isEditMode && status === "キャンセル" && (
            <div className="bg-red-50 p-3 rounded-lg border border-red-200 space-y-2 animate-in fade-in slide-in-from-top-1">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-red-600 font-black text-xs">
                  <X className="w-3.5 h-3.5" />
                  キャンセル料・消化の選択
                </div>
                <span className="text-[10px] font-bold text-red-400">※タップして選択</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {([
                  { value: "0", label: "0円" },
                  { value: "3000", label: "3,000円" },
                  { value: "5000", label: "5,000円" },
                  { value: "consume", label: "一回分消費" },
                ] as const).map((opt) => {
                  const isSelected = cancellationFee === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setCancellationFee(opt.value)}
                      className={cn(
                        "py-2 px-1 rounded-lg border font-black text-xs transition-all active:scale-95",
                        isSelected
                          ? "bg-red-600 text-white border-red-600 shadow-sm"
                          : "bg-white text-red-600 border-red-200 hover:bg-red-100/50"
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 閲覧モードでキャンセルの場合の表示 */}
          {status === "キャンセル" && !isEditMode && (
            <div className="bg-red-50 p-3 rounded-lg border border-red-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-red-100 flex items-center justify-center text-red-500 shrink-0">
                  <X className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-black text-red-600">この予約はキャンセルされました</h3>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm sm:text-base font-black text-red-600">
                  {cancellationFee === "consume"
                    ? "一回分消費"
                    : `¥${(parseInt(cancellationFee) || 0).toLocaleString()}`}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* LINEトーク履歴＆直接返信パネル（カルテ画面上） */}
        {treatment.customers?.line_user_id && (
          <LineChatPanel
            customerId={treatment.customer_id}
            lineUserId={treatment.customers.line_user_id}
            customerName={treatment.customers?.name || "お客様"}
            collapsible={true}
            defaultOpen={!isEditMode}
            heightClass="h-[360px]"
          />
        )}

        {!isEditMode ? (
          /* ================== 閲覧モード (View Mode) ================== */
          <div className="space-y-6 animate-in fade-in duration-500">
            <div className="flex flex-wrap justify-end gap-2">
              <Button 
                onClick={handleDeleteTreatment} 
                disabled={isDeleting}
                variant="outline" 
                size="sm"
                className="font-bold border-red-200 text-red-500 hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 className="w-4 h-4 mr-1.5" />
                {isDeleting ? "削除中..." : "このカルテを削除"}
              </Button>
              <Button 
                onClick={handleLineMessage} 
                disabled={isLineSending || !treatment.customers?.line_user_id}
                variant="outline" 
                size="sm"
                className={cn(
                  "font-bold border-emerald-500 text-emerald-600 hover:bg-emerald-50",
                  !treatment.customers?.line_user_id && "opacity-30 cursor-not-allowed grayscale"
                )}
              >
                <MessageCircle className="w-4 h-4 mr-2" />
                {isLineSending ? "送信中..." : "LINEでお礼を送る"}
              </Button>
              <Button 
                onClick={() => setIsEditMode(true)} 
                variant="outline" 
                size="sm"
                className="font-bold border-[var(--salon-purple)] text-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/5"
              >
                <Edit3 className="w-4 h-4 mr-2" />
                内容を編集する
              </Button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* 施術概要カード */}
              <div className="border rounded-xl p-5 bg-white shadow-sm space-y-4">
                <div className="flex items-center gap-2 text-[var(--salon-purple)] font-black border-b pb-2">
                  <Activity className="w-5 h-5" />
                  <span>照射記録サマリー</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {pinsetMinutes && (
                    <div className="bg-[var(--salon-magenta)]/5 border border-[var(--salon-magenta)]/30 rounded-lg px-3 py-2 flex flex-col items-center min-w-[110px]">
                      <span className="text-[10px] font-bold text-[var(--salon-magenta)]">ピンセット脱毛</span>
                      <div className="flex items-baseline gap-1">
                        <span className="text-lg font-black text-[var(--salon-magenta)]">{pinsetMinutes}分</span>
                      </div>
                    </div>
                  )}
                  {treatmentDetails.length > 0 ? (
                    treatmentDetails.map((d, idx) => (
                      <div key={idx} className="bg-gray-50 border rounded-lg px-3 py-2 flex flex-col items-center min-w-[80px]">
                        <span className="text-[10px] font-bold text-gray-400">{d.body_part}</span>
                        <div className="flex items-baseline gap-1">
                          <span className="text-xs font-black text-[var(--salon-purple)]">{d.machine_type}</span>
                          <span className="text-lg font-black text-gray-800">{d.power_level}</span>
                        </div>
                      </div>
                    ))
                  ) : (
                    !pinsetMinutes && <p className="text-sm text-gray-400 italic">記録がありません</p>
                  )}
                </div>
              </div>

              {/* お会計・数値カード */}
              <div className="border rounded-xl p-5 bg-white shadow-sm space-y-4">
                <div className="flex items-center gap-2 text-[var(--salon-purple)] font-black border-b pb-2">
                  <CreditCard className="w-5 h-5" />
                  <span>お会計・機器数値</span>
                </div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-3">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-bold text-gray-400">支払い状況</span>
                    <span className="font-bold text-sm">{treatment.payment_status || "未入力"}</span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] font-bold text-gray-400">支払方法 / 金額</span>
                    <span className="font-bold text-sm">
                      {treatment.payment_method || "-"} / ¥{(treatment.payment_amount || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="flex flex-col border-t pt-2">
                    <span className="text-[10px] font-bold text-gray-400">IPL数値</span>
                    <span className="font-bold text-sm">{treatment.handpiece_ipl_count || "-"}</span>
                  </div>
                  <div className="flex flex-col border-t pt-2">
                    <span className="text-[10px] font-bold text-gray-400">SHR数値</span>
                    <span className="font-bold text-sm">{treatment.handpiece_shr_count || "-"}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* メモ・次回予約 */}
            <div className="border rounded-xl p-5 bg-[var(--salon-purple)]/5 shadow-sm space-y-4">
              <div className="flex items-center gap-2 text-[var(--salon-purple)] font-black border-b border-[var(--salon-purple)]/20 pb-2">
                <MessageCircle className="w-5 h-5" />
                <span>メモ・次回予約</span>
              </div>
              <div className="space-y-4">
                <div>
                  <span className="text-[10px] font-bold text-gray-400 block mb-1">特記事項</span>
                  <div className="bg-white p-3 rounded-lg border text-sm min-h-[60px] whitespace-pre-wrap">
                    {treatment.notes || "メモはありません"}
                  </div>
                </div>
                <div className="flex items-center justify-between bg-white p-4 rounded-lg border">
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 block mb-1">次回予約</span>
                    <div className="flex items-center gap-2 font-black text-lg">
                      {treatment.next_reservation_date ? (
                        format(new Date(treatment.next_reservation_date), "yyyy/MM/dd")
                      ) : "未定"}
                      <span className="text-sm text-gray-400 ml-2">{treatment.next_reservation_time || ""}</span>
                    </div>
                  </div>
                  {treatment.is_next_reservation_line && (
                    <Badge className="bg-[#06C755] text-white border-0 font-bold px-3 py-1">LINE予約済</Badge>
                  )}
                </div>

                {/* 担当スタッフ追加（閲覧モード） */}
                <div className="bg-white p-4 rounded-lg border flex items-center justify-between">
                  <div>
                    <span className="text-[10px] font-bold text-gray-400 block mb-1">担当スタッフ</span>
                    <div className="font-black text-lg flex items-center gap-2">
                       <User className="w-4 h-4 text-[var(--salon-purple)]" />
                       {staffList.find(s => s.id === staffId)?.name || "未設定"}
                    </div>
                  </div>
                </div>
              </div>
            </div>
            
  // 画像セクション (閲覧モード)
            {imagePaths.length > 0 && (
              <div className="border rounded-xl p-4 bg-white shadow-sm space-y-3">
                <div className="flex items-center justify-between border-b pb-2">
                  <div className="flex items-center gap-2 text-[var(--salon-purple)] font-black text-sm">
                    <ImageIcon className="w-4 h-4" />
                    <span>施術写真 ({imagePaths.length}枚)</span>
                  </div>
                  <span className="text-[10px] font-bold text-gray-400">※タップで拡大表示</span>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {imagePaths.map((path, idx) => (
                    <div key={idx} className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-lg overflow-hidden border bg-gray-50 flex items-center justify-center group shrink-0">
                      <img 
                        src={getPublicUrl(path)} 
                        alt={`施術写真 ${idx + 1}`}
                        className="object-cover w-full h-full cursor-pointer hover:scale-105 transition-transform"
                        onClick={() => setPreviewImageUrl(getPublicUrl(path))}
                      />
                      <button
                        type="button"
                        onClick={async (e) => {
                          e.stopPropagation();
                          if (window.confirm("この写真を削除してもよろしいですか？")) {
                            const newPaths = imagePaths.filter(p => p !== path);
                            setImagePaths(newPaths);
                            // 閲覧モードでも即座にDB保存を試みる（簡易編集機能）
                            const formData = new FormData();
                            formData.append("image_paths", JSON.stringify(newPaths));
                            // 既存の施術詳細を保持して保存
                            const detailsArray = treatmentDetails.map(d => ({
                              body_part: d.body_part,
                              machine_type: d.machine_type,
                              power_level: d.power_level
                            }));
                            await saveTreatmentDetails(treatment.id, formData, detailsArray);
                            toast.success("写真を削除しました");
                          }
                        }}
                        className="absolute top-1 right-1 bg-red-500/85 hover:bg-red-600 text-white p-1 rounded-full shadow-md z-10 transition-colors"
                        title="画像を削除"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="pt-8 flex justify-center">
               <Link href="/treatments" className="text-sm font-bold text-gray-400 hover:underline">
                  一覧に戻る
               </Link>
            </div>
          </div>
        ) : (
          /* ================== 入力モード (Edit/Input Mode) ================== */
          <>
            {/* 紙の施術シート写真をAIで自動読み取りするボタン */}
            <div className="bg-gradient-to-r from-[var(--salon-purple)]/10 via-purple-50 to-[var(--salon-teal)]/10 border-2 border-[var(--salon-purple)]/30 rounded-2xl p-4 sm:p-5 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="bg-[var(--salon-purple)] text-white text-[10px] font-black px-2 py-0.5 rounded-full flex items-center gap-1">
                      <Sparkles className="w-3 h-3" />
                      AI自動入力
                    </span>
                    <h3 className="text-sm sm:text-base font-black text-gray-900">
                      紙の施術シートから自動反映
                    </h3>
                  </div>
                  <p className="text-xs font-bold text-gray-500">
                    記入した紙カルテの写真を撮影・選択すると、出力表・金額・ハンドピース・メモ・次回予約を自動入力します。
                  </p>
                </div>

                <label
                  className={cn(
                    "inline-flex items-center justify-center gap-2 px-5 h-12 rounded-xl font-black text-sm text-white bg-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/90 shadow-md transition-all cursor-pointer shrink-0 active:scale-95",
                    isScanningSheet && "opacity-60 pointer-events-none"
                  )}
                >
                  {isScanningSheet ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      紙カルテを解析中...
                    </>
                  ) : (
                    <>
                      <Camera className="w-4 h-4" />
                      写真を撮って自動入力
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={isScanningSheet}
                    onChange={handlePaperSheetScan}
                  />
                </label>
              </div>
            </div>

            {/* コース/ポイント/ピンセット脱毛 選択領域（アコーディオン） */}
        <Accordion className="w-full space-y-4">
          
          {/* コースエリア */}
          <AccordionItem value="course" className="border rounded-md px-1 bg-white shadow-sm overflow-hidden">
            <AccordionTrigger className="px-3 hover:no-underline [&[data-state=open]]:border-b [&[data-state=open]]:mb-2">
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold border-l-4 border-[var(--salon-purple)] pl-2 text-gray-800">コースを選ぶ</h3>
                {bookedCourse && (
                  <Badge className="bg-[var(--salon-teal-dark)] text-white font-bold text-xs">{bookedCourse}</Badge>
                )}
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-3 pb-4">
              <div className="flex flex-wrap gap-x-3 gap-y-3 justify-start">
                {Object.keys(COURSES).map(course => (
                  <button
                    key={course}
                    type="button"
                    onClick={() => selectCourse(course)}
                    className={cn(
                      "py-2 px-4 text-sm font-bold shadow-sm min-w-[120px] active:scale-95 transition-transform border border-transparent rounded-sm",
                      bookedCourse === course
                        ? "bg-[var(--salon-teal-dark)] text-white"
                        : "bg-[var(--salon-teal)]/20 hover:bg-[var(--salon-teal)]/30 text-gray-900 border-[var(--salon-teal)]/30"
                    )}
                  >
                    {course}
                  </button>
                ))}
              </div>
            </AccordionContent>
          </AccordionItem>

          {/* ポイントエリア */}
          <AccordionItem value="point" className="border rounded-md px-1 bg-[var(--salon-teal)]/5 shadow-sm overflow-hidden">
            <AccordionTrigger className="px-3 hover:no-underline [&[data-state=open]]:border-b [&[data-state=open]]:mb-2">
              <div className="flex items-center gap-2">
                <h3 className="text-lg font-bold border-l-4 border-[var(--salon-yellow)] pl-2 text-gray-800">ポイントを選ぶ</h3>
                {bookedPoints.length > 0 && (
                  <Badge variant="outline" className="border-[var(--salon-teal-dark)] text-[var(--salon-teal-dark)] bg-white font-bold text-xs">
                    {bookedPoints.length}箇所選択中
                  </Badge>
                )}
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-3 pb-4">
              <div className="flex flex-col gap-3 justify-start items-start">
                {TABLE_GROUPS.map((group, idx) => (
                  <div key={idx} className="flex flex-wrap gap-1.5 justify-start">
                    {group.map(part => (
                      <button
                        key={`pt-${part}`}
                        type="button"
                        onClick={() => togglePoint(part)}
                        className={cn(
                          "py-1.5 px-2 text-xs font-bold shadow-sm transition-colors border active:scale-95 rounded-sm min-w-[60px]",
                          bookedPoints.includes(part)
                            ? "bg-[var(--salon-teal-dark)] text-white border-[var(--salon-teal-dark)]"
                            : "bg-white text-gray-900 border-[var(--salon-teal)]/40 hover:bg-[var(--salon-teal)]/10"
                        )}
                      >
                        {part}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            </AccordionContent>
          </AccordionItem>
          {/* ピンセット脱毛エリア（基本は閉じた状態・タップで展開） */}
          <AccordionItem value="pinset" className="border rounded-md px-1 bg-white shadow-sm overflow-hidden">
            <AccordionTrigger className="px-3 hover:no-underline [&[data-state=open]]:border-b [&[data-state=open]]:mb-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-bold border-l-4 border-[var(--salon-magenta)] pl-2 text-gray-800">
                  ピンセット脱毛
                </h3>
                {pinsetMinutes && (
                  <Badge className="bg-[var(--salon-magenta)] text-white font-bold text-xs">
                    {pinsetMinutes}分 選択中
                  </Badge>
                )}
                {selectedCampaign === PINSET_MONITOR_CAMPAIGN && (
                  <Badge className="bg-[var(--salon-magenta)]/10 text-[var(--salon-magenta)] border border-[var(--salon-magenta)]/30 font-bold text-xs">
                    モニター適用 (20分 4,000円)
                  </Badge>
                )}
              </div>
            </AccordionTrigger>
            <AccordionContent className="px-3 pb-4 space-y-2.5">
              <p className="text-xs font-bold text-gray-400">
                ※光脱毛（コース・ポイント）との併用も可能です
              </p>
              <div className="grid grid-cols-3 gap-2.5">
                {([
                  { value: "", label: "なし", priceLabel: "¥0" },
                  {
                    value: "20",
                    label: "20分",
                    priceLabel: selectedCampaign === PINSET_MONITOR_CAMPAIGN ? "¥4,000 (モニター)" : "¥6,000",
                  },
                  {
                    value: "40",
                    label: "40分",
                    priceLabel: selectedCampaign === PINSET_MONITOR_CAMPAIGN ? "¥8,000 (モニター)" : "¥12,000",
                  },
                ] as const).map((opt) => {
                  const isSelected = pinsetMinutes === opt.value;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        setPinsetMinutes(opt.value);
                        setIsAmountManuallyEdited(false);
                      }}
                      className={cn(
                        "py-2.5 px-3 rounded-md border font-bold transition-all active:scale-95 flex flex-col items-center justify-center gap-0.5 shadow-sm",
                        isSelected
                          ? opt.value === ""
                            ? "bg-gray-700 text-white border-gray-700"
                            : "bg-[var(--salon-magenta)] text-white border-[var(--salon-magenta)] shadow-md"
                          : "bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100"
                      )}
                    >
                      <span className="text-sm font-black">{opt.label}</span>
                      <span className={cn("text-[11px] font-bold", isSelected ? "text-white/90" : "text-gray-400")}>
                        {opt.priceLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        {/* 出力表ラベル */}
        <div className="flex flex-wrap items-center justify-between gap-2 mt-10">
          <div className="flex items-end gap-3">
            <div className="bg-[var(--salon-purple)] text-white px-8 py-1 font-bold text-center">
              出力表
            </div>
            <span className="text-gray-700 text-sm font-medium mb-0.5">※複数選択可</span>
          </div>
          {previousTreatment && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowPreviousModal(true)}
              className="h-8 px-3 text-xs font-black border-purple-300 bg-purple-50/80 text-[var(--salon-purple)] hover:bg-purple-100 gap-1.5"
            >
              <History className="w-3.5 h-3.5" />
              前回の施術・出力を確認
            </Button>
          )}
        </div>

        {/* 部位選択グリッド（出力表の上部、3段構成・左寄せ） */}
        <div className="flex flex-col gap-y-2 items-start">
          {TABLE_GROUPS.map((group, idx) => (
            <div key={idx} className="flex flex-wrap gap-x-2 gap-y-2 justify-start">
              {group.map((part) => {
                const isSelectedForEdit = selectedParts.includes(part);

                return (
                  <button
                    key={part}
                    type="button"
                    onClick={() => togglePart(part)}
                    className={cn(
                      "py-1.5 px-2 min-w-[64px] text-center font-bold text-xs shadow-sm transition-colors outline-none focus-visible:ring-2 active:scale-95 border",
                      isSelectedForEdit
                        ? "bg-[var(--salon-purple)] text-white border-[var(--salon-purple)]" // 編集のために選択中
                        : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50" // 通常状態
                    )}
                  >
                    {part}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* アクションバー: 照射種類 / 強さ / 反映ボタン */}
        <div className="grid grid-cols-1 gap-3 bg-white p-4 rounded-xl border-2 border-[var(--salon-purple)] shadow-md">
          <div className="grid grid-cols-2 gap-3">
            {/* 照射種類 */}
            <div className="space-y-1.5">
              <Label className="text-[10px] font-bold text-[var(--salon-purple)] ml-1 uppercase">照射種類</Label>
              <div className="flex bg-gray-50 rounded-lg p-1 border border-gray-200 h-12">
                <button
                  type="button"
                  className={cn(
                    "flex-1 rounded-md font-bold text-base transition-all",
                    bulkMachineType === 'IPL' ? "bg-[var(--salon-purple)] text-white shadow-sm" : "text-[var(--salon-purple)] hover:bg-gray-100"
                  )}
                  onClick={() => setBulkMachineType('IPL')}
                >
                  IPL
                </button>
                <button
                  type="button"
                  className={cn(
                    "flex-1 rounded-md font-bold text-base transition-all",
                    bulkMachineType === 'SHR' ? "bg-[var(--salon-purple)] text-white shadow-sm" : "text-[var(--salon-purple)] hover:bg-gray-100"
                  )}
                  onClick={() => setBulkMachineType('SHR')}
                >
                  SHR
                </button>
              </div>
            </div>

            {/* 出力（強さ） */}
            <div className="space-y-1.5">
              <Label className="text-[10px] font-bold text-[var(--salon-purple)] ml-1 uppercase">出力レベル</Label>
              <div className="flex items-center bg-gray-50 rounded-lg p-1 border border-gray-200 h-12">
                <div className="flex-1 flex items-center justify-center relative">
                  <select
                    className="bg-transparent text-xl font-black text-center text-[var(--salon-purple)] outline-none w-full appearance-none relative z-10"
                    value={bulkPower}
                    onChange={(e) => setBulkPower(e.target.value)}
                  >
                    <option value="" disabled>--</option>
                    {POWERS.map(p => (
                      <option key={p} value={p}>{p}</option>
                    ))}
                  </select>
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none opacity-50">
                    <div className="w-0 h-0 border-l-[4px] border-l-transparent border-r-[4px] border-r-transparent border-t-[6px] border-[var(--salon-purple)]"></div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 反映ボタン */}
          <button
            type="button"
            onClick={applySettingsToTable}
            className="w-full bg-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/90 text-white font-bold h-12 rounded-lg shadow-lg active:scale-[0.98] transition-all flex items-center justify-center gap-2 text-base"
          >
            <Zap className="w-4 h-4 fill-current" />
            表に反映する
          </button>
        </div>

        {/* 出力結果サマリー（全21部位・余白を極力減らしたコンパクトグリッド） */}
        <div className="space-y-2.5 pt-3">
          <div className="flex items-center justify-between pb-1 border-b">
            <h3 className="text-sm font-bold text-gray-800 flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-[var(--salon-purple)]" />
              現在の入力状況
            </h3>
            <Button 
              type="button"
              variant="ghost" 
              size="sm" 
              onClick={clearAllDetails}
              className="h-6 px-2 text-[11px] font-bold text-gray-400 hover:text-red-500 hover:bg-red-50"
            >
              <Trash2 className="w-3 h-3 mr-1" />
              すべてクリア
            </Button>
          </div>
          {TABLE_GROUPS.map((group, groupIdx) => {
            const groupLabels = ["フェイス", "ボディ", "デリケート"];
            return (
              <div key={groupIdx} className="space-y-1">
                <div className="flex items-center gap-1.5">
                  <div className="h-3 w-1 bg-gray-300 rounded-full" />
                  <h4 className="text-[11px] font-bold text-gray-500">{groupLabels[groupIdx]}</h4>
                </div>
                
                <div className="grid grid-cols-5 sm:grid-cols-6 gap-1">
                  {group.map((part) => {
                    const data = details[part];
                    const hasData = !!data && data.power_level !== "";
                    const isBooked = bookedArray.includes(part);

                    return (
                      <div
                        key={part}
                        onClick={() => togglePart(part)}
                        className={cn(
                          "relative flex flex-col items-center justify-center border rounded-md px-1 py-1 transition-all h-11 cursor-pointer select-none",
                          hasData 
                            ? "bg-[var(--salon-purple)]/5 border-[var(--salon-purple)]/30 ring-1 ring-[var(--salon-purple)]/20" 
                            : isBooked
                            ? "bg-red-50 border-red-200 ring-1 ring-red-100"
                            : "bg-gray-50/80 border-gray-200/80"
                        )}
                      >
                        {/* 個別クリアボタン */}
                        {hasData && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              clearPartDetail(part);
                            }}
                            className="absolute -top-1 -right-1 w-4 h-4 bg-white border border-gray-200 rounded-full flex items-center justify-center text-gray-400 hover:text-red-500 shadow-xs z-10"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}

                        <span className={cn(
                          "text-[10px] font-bold text-center leading-none truncate max-w-full",
                          hasData ? "text-[var(--salon-purple)]" : isBooked ? "text-red-500" : "text-gray-400"
                        )}>
                          {part}
                        </span>
                        
                        <div className="mt-1 flex items-baseline justify-center gap-0.5 w-full leading-none">
                          {hasData ? (
                            <>
                              <span className="text-[8px] font-bold text-[var(--salon-purple)]/70 uppercase">
                                {data.machine_type}
                              </span>
                              <span className="text-xs sm:text-sm font-black text-[var(--salon-purple)]">
                                {data.power_level}
                              </span>
                            </>
                          ) : (
                            <span className="text-[9px] font-bold text-gray-300">
                              {isBooked ? <span className="text-red-400 font-black">未</span> : "-"}
                            </span>
                          )}
                        </div>

                        {/* 予約済みバッジ */}
                        {isBooked && !hasData && (
                          <div className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 bg-red-500 rounded-full border border-white" />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* 画像アップロードセクション (入力モード・コンパクト版) */}
        <div className="space-y-2.5 pt-4 border-t">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <h3 className="font-bold text-sm sm:text-base border-l-4 border-[var(--salon-purple)] pl-2 text-gray-800">
                施術写真の登録
              </h3>
              {imagePaths.length > 0 && (
                <span className="text-[10px] font-bold text-gray-400">※サムネイルをタップで拡大</span>
              )}
            </div>

            <label
              className={cn(
                "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-xs font-bold text-gray-700 cursor-pointer shadow-xs transition-all active:scale-95",
                isUploading && "opacity-50 pointer-events-none"
              )}
            >
              {isUploading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--salon-purple)]" />
                  <span>UP中...</span>
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5 text-[var(--salon-purple)]" />
                  <span>写真を追加</span>
                </>
              )}
              <input
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                disabled={isUploading}
                onChange={handleImageUpload}
              />
            </label>
          </div>

          {imagePaths.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {imagePaths.map((path, idx) => (
                <div
                  key={idx}
                  className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-lg overflow-hidden border border-gray-200 bg-gray-50 group shrink-0 shadow-xs"
                >
                  <img
                    src={getPublicUrl(path)}
                    alt={`施術写真 ${idx + 1}`}
                    onClick={() => setPreviewImageUrl(getPublicUrl(path))}
                    className="object-cover w-full h-full cursor-pointer hover:scale-105 transition-transform"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      removeImage(path);
                    }}
                    className="absolute top-1 right-1 bg-red-500/90 hover:bg-red-600 text-white p-1 rounded-full transition-all shadow-sm z-10"
                    title="削除"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 次回予約・メモなどのフォーム */}
        <form onSubmit={handleSubmit} className="space-y-5 pt-4 pb-12 border-t border-gray-200">
          <input type="hidden" name="status" value={status} />
          <input type="hidden" name="cancellation_fee" value={cancellationFee} />
          {/* 画像パスを送信するための隠しフィールド */}
          <input type="hidden" name="image_paths" value={JSON.stringify(imagePaths)} />
          
          {/* フォームの状態を反映するための隠しフィールド */}
          <input type="hidden" name="visit_date" value={currentVisitDate} />
          <input type="hidden" name="visit_time" value={visitTime} />
          <input type="hidden" name="staff_id" value={staffId} />
          <input type="hidden" name="pinset_minutes" value={pinsetMinutes} />
          <input 
            type="hidden" 
            name="reserved_content" 
            value={[
              ...(bookedCourse ? [bookedCourse] : []),
              ...bookedPoints,
              ...(pinsetMinutes ? [`ピンセット脱毛(${pinsetMinutes}分)`] : []),
            ].join('、')} 
          />

          {/* 来店・お支払い情報・ハンドピース（コンパクト版） */}
          <div className="space-y-3">
            <h3 className="font-bold text-sm sm:text-base border-l-4 border-[var(--salon-purple)] pl-2 text-gray-800">
              ご来店・お支払い情報
            </h3>

            <div className="bg-gray-50 p-3 rounded-xl border space-y-2.5">
              {/* 1. 支払い状況（スリムボタン） */}
              <div className="flex items-center gap-2">
                <Label className="text-xs font-bold text-gray-600 w-16 shrink-0">支払状況</Label>
                <div className="grid grid-cols-3 gap-1.5 flex-1">
                  {([
                    { value: '本日一括支払い', label: '本日一括' },
                    { value: '一括支払い済み', label: '一括済' },
                    { value: '都度', label: '都度' },
                  ] as const).map(item => (
                    <button
                      key={item.value}
                      type="button"
                      onClick={() => {
                        setPaymentStatus(item.value);
                        if (item.value === '本日一括支払い' && !newSelectedSet && bookedCourse) {
                          setNewSelectedSet(bookedCourse);
                        }
                        setIsAmountManuallyEdited(false);
                      }}
                      className={cn(
                        "h-9 px-2 flex items-center justify-center text-xs font-black rounded-lg border transition-colors shadow-xs",
                        paymentStatus === item.value
                          ? "bg-[var(--salon-purple)] text-white border-[var(--salon-purple)]"
                          : "bg-white text-gray-700 border-gray-200 hover:bg-gray-100"
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
                <input type="hidden" name="payment_status" value={paymentStatus} />
              </div>

              {/* 本日一括時のみ開くセット・回数選択 */}
              {paymentStatus === '本日一括支払い' && (
                <div className="grid grid-cols-2 gap-2 bg-blue-50/80 p-2.5 rounded-lg border border-blue-200">
                  <div className="flex items-center gap-1.5">
                    <Label className="text-[11px] font-bold text-gray-600 shrink-0">セット</Label>
                    <select 
                      name="new_selected_set"
                      value={newSelectedSet} 
                      onChange={(e) => {
                        setNewSelectedSet(e.target.value);
                        setIsAmountManuallyEdited(false);
                      }}
                      className="h-8 flex-1 px-2 text-xs font-bold bg-white border rounded-md border-gray-300"
                    >
                      <option value="">選択</option>
                      {Object.keys(SET_PRICING).map(set => (
                        <option key={set} value={set}>{set}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Label className="text-[11px] font-bold text-gray-600 shrink-0">回数</Label>
                    <select 
                      name="new_set_installments"
                      value={newSetInstallments} 
                      onChange={(e) => {
                        setNewSetInstallments(e.target.value);
                        setIsAmountManuallyEdited(false);
                      }}
                      className="h-8 flex-1 px-2 text-xs font-bold bg-white border rounded-md border-gray-300"
                    >
                      <option value="3">3回</option>
                      <option value="6">6回</option>
                      <option value="12">12回</option>
                    </select>
                  </div>
                </div>
              )}

              {/* 2. 支払方法（スリムボタン） */}
              <div className="flex items-center gap-2">
                <Label className="text-xs font-bold text-gray-600 w-16 shrink-0">支払方法</Label>
                <div className="grid grid-cols-3 gap-1.5 flex-1">
                  {['現金', 'カード', 'せたぺい'].map(method => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPaymentMethod(method)}
                      className={cn(
                        "h-9 px-2 flex items-center justify-center text-xs font-black rounded-lg border transition-colors shadow-xs",
                        paymentMethod === method 
                          ? "bg-[var(--salon-purple)] text-white border-[var(--salon-purple)]" 
                          : "bg-white text-gray-700 border-gray-200 hover:bg-gray-100"
                      )}
                    >
                      {method}
                    </button>
                  ))}
                </div>
                <input type="hidden" name="payment_method" value={paymentMethod} />
              </div>

              {/* 3. 来店回数 ＆ 追加オプション（1行〜2列でコンパクトに配置） */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-gray-200/80">
                <div className="flex items-center gap-2">
                  <Label htmlFor="visit_count" className="text-xs font-bold text-gray-600 w-16 shrink-0">
                    {paymentStatus === "都度" ? "都度回数" : "来店回数"}
                  </Label>
                  <div className="relative w-24">
                    <Input
                      type="number"
                      min={1}
                      id="visit_count"
                      name="visit_count"
                      value={visitCount}
                      onChange={(e) => setVisitCount(e.target.value)}
                      className="h-9 bg-white font-black text-sm text-center pr-8 rounded-lg"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-gray-400">
                      回目
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Label className="text-xs font-bold text-gray-600 w-16 sm:w-auto shrink-0">オプション</Label>
                  <div className="grid grid-cols-2 gap-1.5 flex-1">
                    <label className={cn(
                      "flex items-center justify-center gap-1.5 cursor-pointer px-2 h-9 border rounded-lg text-xs font-bold transition-colors shadow-xs",
                      hasShaving ? "bg-[var(--salon-purple)]/10 border-[var(--salon-purple)] text-[var(--salon-purple)]" : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
                    )}>
                      <input 
                        type="checkbox" 
                        checked={hasShaving}
                        onChange={(e) => {
                          setHasShaving(e.target.checked);
                          setIsAmountManuallyEdited(false);
                        }}
                        className="w-3.5 h-3.5 rounded border-gray-300 text-[var(--salon-purple)]"
                      />
                      <span>剃毛 (+1,500)</span>
                    </label>
                    <label className={cn(
                      "flex items-center justify-center gap-1.5 cursor-pointer px-2 h-9 border rounded-lg text-xs font-bold transition-colors shadow-xs",
                      hasAnesthesia ? "bg-[var(--salon-purple)]/10 border-[var(--salon-purple)] text-[var(--salon-purple)]" : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
                    )}>
                      <input 
                        type="checkbox" 
                        checked={hasAnesthesia}
                        onChange={(e) => {
                          setHasAnesthesia(e.target.checked);
                          setIsAmountManuallyEdited(false);
                        }}
                        className="w-3.5 h-3.5 rounded border-gray-300 text-[var(--salon-purple)]"
                      />
                      <span>麻酔 (+2,200)</span>
                    </label>
                  </div>
                </div>
              </div>

              {/* 4. キャンペーン ＆ 支払金額 */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-gray-200/80">
                <div className="flex items-center gap-2">
                  <Label className="text-xs font-bold text-gray-600 w-16 shrink-0">キャンペ</Label>
                  <div className="relative flex-1">
                    <select
                      value={selectedCampaign}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedCampaign(val);
                        if (val === PINSET_MONITOR_CAMPAIGN && !pinsetMinutes) {
                          setPinsetMinutes("20");
                        }
                        setIsAmountManuallyEdited(false);
                      }}
                      className="h-9 w-full bg-white border border-gray-200 rounded-lg text-xs font-black text-gray-800 px-2.5 pr-7 outline-none focus:ring-2 focus:ring-[var(--salon-purple)]/20 transition-all cursor-pointer appearance-none shadow-xs"
                    >
                      <option value="">利用しない</option>
                      {Object.keys(CAMPAIGNS).map(c => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                    <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-gray-400">
                      <ChevronRight className="w-3.5 h-3.5 rotate-90" />
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Label htmlFor="payment_amount" className="text-xs font-bold text-gray-600 w-16 sm:w-auto shrink-0 flex flex-col leading-tight">
                    <span>支払金額</span>
                    {isFemale && <span className="text-[var(--salon-magenta)] text-[9px]">女性10%OFF</span>}
                  </Label>
                  <div className="relative flex-1">
                    <Input 
                      type="number" 
                      id="payment_amount" 
                      name="payment_amount" 
                      placeholder="例: 15000"
                      value={paymentAmount}
                      onChange={(e) => {
                        setPaymentAmount(e.target.value);
                        setIsAmountManuallyEdited(true);
                      }}
                      className="h-9 bg-white font-black text-base pl-7 rounded-lg"
                    />
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-500 font-bold text-sm">¥</span>
                  </div>
                </div>
              </div>

              {/* 5. ハンドピース数値記録（同じカード内にスリムに統合） */}
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-gray-200/80">
                <div className="flex items-center gap-2">
                  <Label htmlFor="handpiece_ipl_count" className="text-xs font-bold text-gray-600 w-16 shrink-0">IPL数値</Label>
                  <Input 
                    type="number" 
                    id="handpiece_ipl_count" 
                    name="handpiece_ipl_count" 
                    placeholder="例: 10500"
                    value={handpieceIpl}
                    onChange={(e) => setHandpieceIpl(e.target.value)}
                    className="h-9 bg-white font-bold text-sm rounded-lg flex-1"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <Label htmlFor="handpiece_shr_count" className="text-xs font-bold text-gray-600 shrink-0">SHR数値</Label>
                  <Input 
                    type="number" 
                    id="handpiece_shr_count" 
                    name="handpiece_shr_count" 
                    placeholder="例: 22000"
                    value={handpieceShr}
                    onChange={(e) => setHandpieceShr(e.target.value)}
                    className="h-9 bg-white font-bold text-sm rounded-lg flex-1"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* メモと次回予約（コンパクト版） */}
          <div className="space-y-2.5">
            <h3 className="font-bold text-sm sm:text-base border-l-4 border-gray-600 pl-2 text-gray-800">
              メモと次回予約
            </h3>
            <div className="bg-gray-50 p-3 rounded-xl border space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor="next_reservation_date" className="text-xs font-bold text-gray-600 w-16 shrink-0">
                  次回予約
                </Label>
                <Input 
                  type="date" 
                  id="next_reservation_date" 
                  name="next_reservation_date" 
                  value={nextReservationDate}
                  onChange={(e) => setNextReservationDate(e.target.value)}
                  className="h-9 bg-white font-bold text-xs rounded-lg flex-1 min-w-[130px]"
                />
                <Input 
                  type="time" 
                  id="next_reservation_time" 
                  name="next_reservation_time" 
                  value={nextReservationTime}
                  onChange={(e) => setNextReservationTime(e.target.value)}
                  className="h-9 w-24 bg-white font-bold text-xs rounded-lg px-2"
                />
                <label className="flex items-center gap-1 cursor-pointer bg-white px-2.5 h-9 rounded-lg border shadow-xs shrink-0">
                  <input 
                    type="checkbox" 
                    name="is_next_reservation_line" 
                    defaultChecked={treatment.is_next_reservation_line}
                    className="w-3.5 h-3.5 rounded border-gray-300 text-[#06C755] focus:ring-[#06C755]"
                  />
                  <span className="text-[11px] font-bold text-[#06C755] flex items-center gap-0.5">
                    <MessageCircle className="w-3 h-3 fill-current" />
                    LINE
                  </span>
                </label>
              </div>

              <div>
                <input type="hidden" name="campaign_for_notes" value={selectedCampaign} />
                <input type="hidden" name="has_shaving" value={hasShaving ? "true" : ""} />
                <input type="hidden" name="has_anesthesia" value={hasAnesthesia ? "true" : ""} />
                <Textarea 
                  id="notes" 
                  name="notes" 
                  placeholder="特記事項・肌状態・次回の出力予定など"
                  value={notesText}
                  onChange={(e) => setNotesText(e.target.value)}
                  className="min-h-20 text-sm p-2.5 bg-white border-gray-200 rounded-lg shadow-xs"
                />
              </div>
            </div>
          </div>
          
          {/* 保存ボタン。フローティングで固定 */}
          <div className="fixed bottom-0 left-0 right-0 p-4 bg-white/90 backdrop-blur-sm border-t shadow-[0_-4px_10px_-5px_rgba(0,0,0,0.1)] z-50 sm:static sm:bg-transparent sm:border-t-0 sm:shadow-none sm:p-0 mt-8">
            <Button 
              type="submit" 
              className="w-full h-14 text-lg font-bold shadow-lg bg-[var(--salon-magenta)] hover:bg-[var(--salon-magenta)]/90 text-white border-0" 
              disabled={isSubmitting || isDeleting}
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="mr-2 h-5 w-5 animate-spin" />
                  保存中...
                </>
              ) : (
                <>
                  <Save className="mr-2 h-5 w-5" />
                  カルテを保存する
                </>
              )}
            </Button>
          </div>

          {/* カルテ削除ボタン（入力モード下部） */}
          <div className="pt-4 flex justify-center">
            <Button
              type="button"
              variant="ghost"
              disabled={isSubmitting || isDeleting}
              onClick={handleDeleteTreatment}
              className="text-red-500 hover:text-red-600 hover:bg-red-50 font-bold text-sm"
            >
              <Trash2 className="mr-1.5 h-4 w-4" />
              {isDeleting ? "削除中..." : "このカルテを削除する"}
            </Button>
          </div>
        </form>
          </>
        )}
      </div>

      {/* 前回の施術内容確認モーダル */}
      {previousTreatment && (
        <Dialog open={showPreviousModal} onOpenChange={setShowPreviousModal}>
          <DialogContent className="sm:max-w-[540px] max-h-[86vh] p-0 overflow-hidden flex flex-col bg-white">
            <DialogHeader className="bg-purple-50/90 px-4 py-3.5 border-b border-purple-100 shrink-0">
              <DialogTitle className="flex items-center gap-2 text-base font-black text-gray-900">
                <History className="w-4 h-4 text-[var(--salon-purple)]" />
                前回の施術内容
                <span className="text-xs font-bold text-[var(--salon-purple)] bg-white border border-purple-200 px-2 py-0.5 rounded-full">
                  {format(new Date(previousTreatment.visit_date), "yyyy年M月d日(E)", { locale: ja })}
                  {previousTreatment.visit_time
                    ? ` ${previousTreatment.visit_time.substring(0, 5)}`
                    : ""}
                </span>
              </DialogTitle>
            </DialogHeader>

            {(() => {
              const prevStaff = Array.isArray(previousTreatment.staff)
                ? previousTreatment.staff[0]
                : previousTreatment.staff;
              const prevContract = Array.isArray(previousTreatment.contracts)
                ? previousTreatment.contracts[0]
                : previousTreatment.contracts;
              const prevDetailsMap = (previousTreatment.treatment_details || []).reduce(
                (acc, d) => {
                  let part = d.body_part;
                  if (part === "口回り") part = "口周り";
                  if (part === "足首先") part = "足首から先";
                  acc[part] = d;
                  return acc;
                },
                {} as Record<string, TreatmentDetail>
              );
              const prevDetailCount = Object.keys(prevDetailsMap).length;
              const prevCampaign = extractCampaign(previousTreatment.notes || null);
              const prevOpts = extractOptions(previousTreatment.notes || null);
              const prevPinset = extractPinset(
                previousTreatment.notes || null,
                previousTreatment.reserved_content || null
              );
              const prevCleanNotes = stripMeta(previousTreatment.notes || null);
              const prevPhotos = Array.isArray(previousTreatment.image_paths)
                ? previousTreatment.image_paths
                : [];
              const GROUP_LABELS = ["フェイス", "ボディ", "デリケート"];

              return (
                <div className="p-4 overflow-y-auto space-y-4 flex-1">
                  {/* 基本情報サマリー */}
                  <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
                    {prevStaff?.name && (
                      <span className="bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">
                        担当：{prevStaff.name}
                      </span>
                    )}
                    {(prevContract?.course_name || previousTreatment.reserved_content) && (
                      <span className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-2.5 py-1 rounded-lg">
                        {prevContract?.course_name || previousTreatment.reserved_content}
                      </span>
                    )}
                    {prevPinset && (
                      <span className="bg-pink-50 border border-pink-200 text-pink-700 px-2.5 py-1 rounded-lg">
                        ピンセット脱毛({prevPinset}分)
                      </span>
                    )}
                    {prevCampaign && (
                      <span className="bg-amber-50 border border-amber-200 text-amber-800 px-2.5 py-1 rounded-lg">
                        {prevCampaign}
                      </span>
                    )}
                    {prevOpts.shaving && (
                      <span className="bg-slate-100 text-slate-700 px-2 py-1 rounded-lg">
                        剃毛
                      </span>
                    )}
                    {prevOpts.anesthesia && (
                      <span className="bg-slate-100 text-slate-700 px-2 py-1 rounded-lg">
                        麻酔
                      </span>
                    )}
                  </div>

                  {/* 前回の出力表 */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-gray-800 flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-[var(--salon-purple)]" />
                        前回の出力表（{prevDetailCount}部位）
                      </span>
                      {isEditMode && prevDetailCount > 0 && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={handleCopyPreviousDetails}
                          className="h-7 px-2.5 text-[11px] font-black bg-[var(--salon-purple)] hover:bg-[var(--salon-purple)]/90 text-white gap-1"
                        >
                          <Copy className="w-3 h-3" />
                          今回へコピー
                        </Button>
                      )}
                    </div>

                    {prevDetailCount === 0 ? (
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-center text-xs font-bold text-slate-400">
                        前回の出力記録はありません
                      </div>
                    ) : (
                      <div className="space-y-2.5 rounded-xl bg-slate-50/70 border border-slate-200 p-3">
                        {TABLE_GROUPS.map((group, gIdx) => {
                          const items = group.filter((p) => prevDetailsMap[p]);
                          if (items.length === 0) return null;
                          return (
                            <div key={gIdx} className="space-y-1">
                              <div className="text-[10px] font-black text-slate-400">
                                {GROUP_LABELS[gIdx]}
                              </div>
                              <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                                {items.map((part) => {
                                  const d = prevDetailsMap[part];
                                  const isShr = d.machine_type === "SHR";
                                  return (
                                    <div
                                      key={part}
                                      className={cn(
                                        "rounded-lg border px-2 py-1.5 bg-white flex flex-col items-center text-center shadow-2xs",
                                        isShr
                                          ? "border-teal-200 bg-teal-50/40"
                                          : "border-purple-200 bg-purple-50/40"
                                      )}
                                    >
                                      <span className="text-[10px] font-bold text-gray-700 truncate w-full">
                                        {part}
                                      </span>
                                      <div className="flex items-baseline gap-1 mt-0.5">
                                        <span
                                          className={cn(
                                            "text-[9px] font-black px-1 rounded",
                                            isShr
                                              ? "bg-teal-600 text-white"
                                              : "bg-[var(--salon-purple)] text-white"
                                          )}
                                        >
                                          {d.machine_type}
                                        </span>
                                        <span className="text-sm font-black text-gray-900 tabular-nums">
                                          {d.power_level || "-"}
                                        </span>
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* メモ・特記事項 */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-black text-gray-800">
                      前回のメモ・特記事項
                    </span>
                    <div className="rounded-xl bg-amber-50/50 border border-amber-200/80 p-3 text-xs font-medium text-gray-800 whitespace-pre-wrap leading-relaxed min-h-[48px]">
                      {prevCleanNotes || (
                        <span className="text-slate-400 font-bold">メモなし</span>
                      )}
                    </div>
                  </div>

                  {/* お支払い・ハンドピース情報 */}
                  {(previousTreatment.payment_status ||
                    previousTreatment.payment_amount ||
                    previousTreatment.handpiece_ipl_count ||
                    previousTreatment.handpiece_shr_count) && (
                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                        <div className="text-[10px] font-bold text-slate-400">お支払い</div>
                        <div className="font-black text-gray-800 mt-0.5">
                          {[
                            previousTreatment.payment_status,
                            previousTreatment.payment_method,
                            previousTreatment.payment_amount != null
                              ? `¥${Number(previousTreatment.payment_amount).toLocaleString()}`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" / ") || "-"}
                        </div>
                      </div>
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5">
                        <div className="text-[10px] font-bold text-slate-400">ハンドピース</div>
                        <div className="font-black text-gray-800 mt-0.5 tabular-nums">
                          IPL: {previousTreatment.handpiece_ipl_count ?? "-"} / SHR:{" "}
                          {previousTreatment.handpiece_shr_count ?? "-"}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 前回の施術写真 */}
                  {prevPhotos.length > 0 && (
                    <div className="space-y-1.5">
                      <span className="text-xs font-black text-gray-800">前回の施術写真</span>
                      <div className="grid grid-cols-3 gap-2">
                        {prevPhotos.map((path, idx) => {
                          const publicUrl = path.startsWith("http")
                            ? path
                            : getPublicUrl(path);
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => setPreviewImageUrl(publicUrl)}
                              className="aspect-square rounded-lg overflow-hidden border border-slate-200 hover:opacity-90"
                            >
                              <img
                                src={publicUrl}
                                alt={`前回施術写真${idx + 1}`}
                                className="w-full h-full object-cover"
                              />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="px-4 py-3 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2 shrink-0">
              <Link
                href={`/treatments/${previousTreatment.id}`}
                className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-[var(--salon-purple)] hover:underline"
              >
                前回カルテ画面を開く
                <ExternalLink className="w-3 h-3" />
              </Link>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setShowPreviousModal(false)}
                className="font-black bg-white px-5"
              >
                閉じる
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* 写真タップ時の全画面拡大モーダル */}
      {previewImageUrl && (
        <div
          className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
          onClick={() => setPreviewImageUrl(null)}
        >
          <button
            type="button"
            onClick={() => setPreviewImageUrl(null)}
            className="absolute top-4 right-4 bg-white/15 hover:bg-white/25 text-white rounded-full p-2.5 transition-colors z-10"
            title="閉じる"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={previewImageUrl}
            alt="拡大表示"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] object-contain rounded-lg shadow-2xl"
          />
        </div>
      )}
    </div>
  );
}
