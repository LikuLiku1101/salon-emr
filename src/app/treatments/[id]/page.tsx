import { createClient } from "@/utils/supabase/server";
import TreatmentForm from "@/components/treatment-form";

export default async function TreatmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params;
  const supabase = await createClient();

  // 1. 該当のカルテ情報とスタッフ一覧を並列で取得（依存関係なし）
  const [
    { data: treatment },
    { data: staffList }
  ] = await Promise.all([
    supabase.from("treatments").select(`*, customers (*), contracts (*), treatment_details (*)`).eq("id", id).single(),
    supabase.from("staff").select("id, name").order("name", { ascending: true })
  ]);

  if (!treatment) {
    return <div className="p-8">カルテが見つかりませんでした。</div>;
  }

  // 2. カルテの情報に依存するデータをすべて並列で取得（過去の履歴、前回の来店日、同じ日のカルテ、前後のカルテ、最新の契約）
  const [
    { data: pastTreatments },
    { data: previousVisitCandidates },
    { data: sameDayTreatments },
    { data: prevDayTreatments },
    { data: nextDayTreatments },
    { data: latestContract }
  ] = await Promise.all([
    supabase.from("treatments").select("id, contract_id, visit_date, status, notes").eq("customer_id", treatment.customer_id).lte("visit_date", treatment.visit_date).order("visit_date", { ascending: true }),
    supabase
      .from("treatments")
      .select(
        `
        id, visit_date, visit_time, visit_count, reserved_content, status,
        payment_status, payment_method, payment_amount,
        handpiece_ipl_count, handpiece_shr_count, notes, image_paths,
        staff ( name ),
        contracts ( course_name ),
        treatment_details ( body_part, machine_type, power_level )
      `
      )
      .eq("customer_id", treatment.customer_id)
      .lt("visit_date", treatment.visit_date)
      .order("visit_date", { ascending: false })
      .order("visit_time", { ascending: false })
      .limit(5),
    supabase.from("treatments").select("id, visit_time, created_at").eq("visit_date", treatment.visit_date).order("visit_time", { ascending: true }).order("created_at", { ascending: true }),
    supabase.from("treatments").select("id").lt("visit_date", treatment.visit_date).order("visit_date", { ascending: false }).order("visit_time", { ascending: false }).limit(1),
    supabase.from("treatments").select("id").gt("visit_date", treatment.visit_date).order("visit_date", { ascending: true }).order("visit_time", { ascending: true }).limit(1),
    supabase.from("contracts").select("*").eq("customer_id", treatment.customer_id).order("created_at", { ascending: false }).limit(1).maybeSingle()
  ]);

  const previousVisit =
    (previousVisitCandidates || []).find((t: any) => t.status !== "キャンセル") || null;

  const activeContract = treatment.contracts || latestContract || null;

  const totalVisitsCount = pastTreatments?.filter(t => t.status !== "キャンセル").length || 1;
  let contractVisitCount = null;
  const targetContractId = treatment.contract_id || activeContract?.id;
  if (targetContractId && pastTreatments) {
    contractVisitCount = pastTreatments.filter(t =>
      t.contract_id === targetContractId &&
      (t.status !== "キャンセル" || (t.notes || "").includes("[キャンセル処理: 一回分消費]"))
    ).length;
  }

  // 前後の施術記録（ページネーション）のIDを計算
  let prevId = null;
  let nextId = null;

  if (sameDayTreatments) {
    const currentIndex = sameDayTreatments.findIndex(t => t.id === treatment.id);
    if (currentIndex > 0) prevId = sameDayTreatments[currentIndex - 1].id;
    if (currentIndex < sameDayTreatments.length - 1) nextId = sameDayTreatments[currentIndex + 1].id;
  }

  if (!prevId && prevDayTreatments && prevDayTreatments.length > 0) {
    prevId = prevDayTreatments[0].id;
  }

  if (!nextId && nextDayTreatments && nextDayTreatments.length > 0) {
    nextId = nextDayTreatments[0].id;
  }

  // クライアントコンポーネント（スマホ最適化UI）にデータを渡して描画
  return (
    <TreatmentForm 
      treatment={treatment} 
      treatmentDetails={treatment.treatment_details || []}
      staffList={staffList || []}
      visitInfo={{
        totalVisitsCount,
        contractVisitCount,
        contractName: activeContract?.course_name,
        contractInstallments: activeContract?.installments,
        contractTotalAmount: activeContract?.total_amount,
        lastVisitDate: previousVisit?.visit_date || null,
        lastVisitId: previousVisit?.id || null
      }}
      previousTreatment={previousVisit || null}
      pagination={{ prevId, nextId }}
    />
  );
}
