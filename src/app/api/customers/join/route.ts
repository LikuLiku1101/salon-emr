import { NextResponse } from "next/server";
import { createAdminClient } from "@/utils/supabase/server";
import { revalidatePath } from "next/cache";

// よく発生する漢字の旧字体・異体字のゆらぎを統一するマップ
const KANJI_VARIANT_MAP: Record<string, string> = {
  﨑: "崎",
  髙: "高",
  邊: "辺",
  邉: "辺",
  齊: "斉",
  齋: "斉",
  斎: "斉",
  澤: "沢",
  廣: "広",
  國: "国",
  櫻: "桜",
  眞: "真",
  濱: "浜",
  嶋: "島",
  龍: "竜",
  惠: "恵",
  德: "徳",
  榮: "栄",
  亞: "亜",
  實: "実",
  壽: "寿",
  圓: "円",
  學: "学",
  關: "関",
  黒: "黒",
  黑: "黒",
  淺: "浅",
  澁: "渋",
  瀧: "滝",
  塚: "塚",
  禍: "禍",
  瀨: "瀬",
  渡: "渡",
};

function normalizePhone(raw: string | null | undefined): string {
  if (!raw) return "";
  // 全角数字を半角に変換してから数字以外を除去
  const half = raw.replace(/[０-９]/g, (s) =>
    String.fromCharCode(s.charCodeAt(0) - 0xfee0)
  );
  return half.replace(/\D/g, "");
}

function normalizeName(raw: string | null | undefined): string {
  if (!raw) return "";
  let s = raw.normalize("NFKC").replace(/\s+/g, "");
  // カッコ内の管理用メモ（例: (モニター)）を除外して比較
  s = s.replace(/[（(][^）)]*[）)]/g, "");
  let out = "";
  for (const ch of s) {
    out += KANJI_VARIANT_MAP[ch] || ch;
  }
  return out.toLowerCase();
}

/**
 * 専用QR（/join?cid=xxx）表示用：最小限の確認情報のみ返す（個人情報保護のため電話番号本体は返さない）
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const cid = searchParams.get("cid");

    if (!cid) {
      return NextResponse.json(
        { success: false, error: "顧客IDが指定されていません" },
        { status: 400 }
      );
    }

    const supabase = createAdminClient();
    const { data: customer, error } = await supabase
      .from("customers")
      .select("id, name, phone, line_user_id")
      .eq("id", cid)
      .maybeSingle();

    if (error) throw error;
    if (!customer) {
      return NextResponse.json(
        { success: false, error: "該当するお客様情報が見つかりませんでした" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      customer: {
        id: customer.id,
        name: customer.name,
        hasPhone: Boolean(customer.phone && customer.phone.trim()),
        isLinked: Boolean(customer.line_user_id),
      },
    });
  } catch (error: any) {
    console.error("Join GET API Error:", error);
    return NextResponse.json(
      { success: false, error: "顧客情報の取得に失敗しました" },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const supabase = createAdminClient();
    const body = await request.json();
    const { customer_id, name, name_kana, phone, gender, line_user_id } = body;

    if (!line_user_id) {
      return NextResponse.json(
        { success: false, error: "LINE情報が取得できていません" },
        { status: 400 }
      );
    }

    const normalizedPhone = normalizePhone(phone);

    // ============================================================
    // 1. 専用QR / 専用URL（customer_id 指定あり）の場合：100% 本人へ直結
    // ============================================================
    if (customer_id) {
      const { data: target, error: targetErr } = await supabase
        .from("customers")
        .select("id, name, name_kana, phone, gender, line_user_id")
        .eq("id", customer_id)
        .maybeSingle();

      if (targetErr) throw targetErr;
      if (!target) {
        return NextResponse.json(
          { success: false, error: "対象のお客様データが見つかりませんでした" },
          { status: 404 }
        );
      }

      // 既存の氏名・性別は絶対に上書きせず、LINE ID と未登録の電話番号のみ補完
      const updatePayload: Record<string, any> = {
        line_user_id,
        updated_at: new Date().toISOString(),
      };
      if ((!target.phone || !target.phone.trim()) && normalizedPhone) {
        updatePayload.phone = normalizedPhone;
      }

      const { error: updateErr } = await supabase
        .from("customers")
        .update(updatePayload)
        .eq("id", target.id);

      if (updateErr) throw updateErr;

      // 連携前に届いていたLINEメッセージがあれば顧客IDを紐付け
      await supabase
        .from("line_messages")
        .update({ customer_id: target.id })
        .eq("line_user_id", line_user_id)
        .is("customer_id", null);

      try {
        const { sendLineMessage, sendAdminNotification } = await import("@/lib/line");
        const welcomeMsg = `${target.name}様\nありがとうございます。LINE連携が完了いたしました😊\n今後は予約の確認やリマインドをこちらからお届けいたします。`;
        await sendLineMessage(line_user_id, welcomeMsg, false, {
          customerId: target.id,
          senderName: "LINE連携完了",
        });
        await sendAdminNotification(
          `【お客様がLINE連携を完了しました】\n対象：${target.name}様（専用QRより紐付け）`,
          `/customers/${target.id}`
        );
      } catch (err) {
        console.error("Welcome message failed:", err);
      }

      revalidatePath(`/customers/${target.id}`);
      revalidatePath("/customers");
      revalidatePath("/");

      return NextResponse.json({
        success: true,
        mode: "linked_by_qr",
        customerId: target.id,
        customerName: target.name,
      });
    }

    // ============================================================
    // 2. 共通URL（/join）からの登録：ゆらぎ照合＆上書き防止
    // ============================================================
    if (!name || !normalizedPhone) {
      return NextResponse.json(
        { success: false, error: "お名前と電話番号は必須です" },
        { status: 400 }
      );
    }

    const { data: candidates, error: fetchError } = await supabase
      .from("customers")
      .select("id, name, name_kana, phone, gender, line_user_id");

    if (fetchError) throw fetchError;

    const inputNormName = normalizeName(name);
    let matchReason = "";

    // 照合優先順位:
    // (1) 同じ line_user_id がすでに登録されている顧客
    let existing = candidates?.find((c) => c.line_user_id === line_user_id);
    if (existing) matchReason = "LINE ID一致";

    // (2) 正規化した電話番号が一致する顧客
    if (!existing) {
      existing = candidates?.find((c) => {
        const dbPhone = normalizePhone(c.phone);
        return dbPhone !== "" && dbPhone === normalizedPhone;
      });
      if (existing) matchReason = "電話番号一致";
    }

    // (3) 電話番号が未登録の既存顧客で、お名前（スペース・旧字体ゆらぎ吸収）が一致する顧客
    if (!existing && inputNormName) {
      existing = candidates?.find((c) => {
        const dbPhone = normalizePhone(c.phone);
        const dbNormName = normalizeName(c.name);
        return dbPhone === "" && dbNormName !== "" && dbNormName === inputNormName;
      });
      if (existing) matchReason = "お名前一致（電話番号未登録からの補完）";
    }

    if (existing) {
      // 既存顧客に紐づけ：既存の name / 登録済み gender は勝手に上書きせず、空欄だけ補完する
      const updatePayload: Record<string, any> = {
        line_user_id: line_user_id || existing.line_user_id,
        updated_at: new Date().toISOString(),
      };
      if (!existing.phone || !existing.phone.trim()) {
        updatePayload.phone = normalizedPhone;
      }
      if ((!existing.name_kana || !existing.name_kana.trim()) && name_kana) {
        updatePayload.name_kana = name_kana;
      }
      if ((!existing.gender || !existing.gender.trim()) && gender) {
        updatePayload.gender = gender;
      }

      const { error: updateError } = await supabase
        .from("customers")
        .update(updatePayload)
        .eq("id", existing.id);

      if (updateError) throw updateError;

      // 連携前に届いていたLINEメッセージがあれば顧客IDを紐付け
      await supabase
        .from("line_messages")
        .update({ customer_id: existing.id })
        .eq("line_user_id", line_user_id)
        .is("customer_id", null);

      const displayName = existing.name || name;
      try {
        const { sendLineMessage, sendAdminNotification } = await import("@/lib/line");
        const welcomeMsg = `${displayName}様\nありがとうございます。LINE連携が完了いたしました😊`;
        await sendLineMessage(line_user_id, welcomeMsg, false, {
          customerId: existing.id,
          senderName: "LINE連携完了",
        });
        const nameNote =
          normalizeName(existing.name) !== inputNormName
            ? `\n（※お客様入力名：${name}）`
            : "";
        await sendAdminNotification(
          `【お客様がLINE連携を完了しました】\n対象：${displayName}様（既存顧客・${matchReason}）${nameNote}`,
          `/customers/${existing.id}`
        );
      } catch (err) {
        console.error("Welcome message failed:", err);
      }

      revalidatePath(`/customers/${existing.id}`);
      revalidatePath("/customers");
      revalidatePath("/");

      return NextResponse.json({
        success: true,
        mode: "updated",
        customerId: existing.id,
        customerName: displayName,
      });
    } else {
      // 新規顧客として作成
      const { data: newData, error: insertError } = await supabase
        .from("customers")
        .insert([
          {
            name,
            name_kana: name_kana || null,
            phone: normalizedPhone,
            gender: gender || null,
            line_user_id,
          },
        ])
        .select()
        .single();

      if (insertError) throw insertError;

      // 連携前に届いていたLINEメッセージがあれば顧客IDを紐付け
      await supabase
        .from("line_messages")
        .update({ customer_id: newData.id })
        .eq("line_user_id", line_user_id)
        .is("customer_id", null);

      try {
        const { sendLineMessage, sendAdminNotification } = await import("@/lib/line");
        const welcomeMsg = `${name}様\nありがとうございます。LINE連携が完了いたしました😊`;
        await sendLineMessage(line_user_id, welcomeMsg, false, {
          customerId: newData.id,
          senderName: "LINE連携完了",
        });
        await sendAdminNotification(
          `【新規顧客が自分でLINE連携・登録しました】\nお名前：${name}様 (${gender || "未選択"})\n電話番号：${phone}`,
          `/customers/${newData.id}`
        );
      } catch (err) {
        console.error("Welcome message failed:", err);
      }

      revalidatePath("/customers");
      revalidatePath("/");

      return NextResponse.json({
        success: true,
        mode: "created",
        customerId: newData.id,
        customerName: name,
      });
    }
  } catch (error: any) {
    console.error("Join API Error:", error);
    return NextResponse.json(
      { success: false, error: "サーバーエラーが発生しました" },
      { status: 500 }
    );
  }
}
