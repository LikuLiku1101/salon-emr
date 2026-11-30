import { NextResponse } from "next/server";

const SYSTEM_PROMPT = `あなたは脱毛サロン「SHINE」の紙の「施術シート（カルテ）」の写真を読み取り、システム入力用のJSONデータに変換する専門AIです。
画像から手書きの丸印（○）、文字、数字を正確に読み取り、以下のJSONスキーマに従って出力してください。

【部位名の正規化ルール】
システムの部位名は以下の21種類のいずれかに統一してください：
- フェイス: "おでこ", "ほほ", "口周り", "あご", "くび"
  ※紙には「口回り」と書かれていますが必ず "口周り" にしてください。また「ほほ」を二重線等で消して「鼻下」と手書きされている場合や矢印で口周りへ繋がっている場合は "口周り" に統合してください（もし「ほほ」と「口周り」の両方に別々の有効な数値がある場合は両方出力してください）。
- ボディ: "肩回り", "脇", "乳首", "ひざ", "足首から先", "胸", "お腹", "もも", "すね", "背中", "お尻"
  ※紙には「わき」「おなか」と書かれていますが、必ず "脇"、"お腹" に変換してください。
- デリケート: "Vライン", "Iライン", "Oライン", "睾丸", "陰茎"

【コース名の正規化ルール】
「施術内容」の「コース」欄で丸（○）がついている場合、以下の5種類のいずれかに統一してください（丸がついていなければ null）：
"フェイスセット", "VIOセット", "腰から下セット", "首から下セット", "全身脱毛"
※紙には「全身」と書かれていますが "全身脱毛" に変換してください。

【出力表（details）の読み取りルール】
- 各部位のマスに手書きの数字（強さ・出力レベル、1〜50の整数）が書かれている箇所のみ抽出してください。
- 数字が書かれていない空欄の部位は details に含めないでください。
- 同じマスに抹消線（二重線や塗りつぶし）で消された数字と書き直された数字がある場合は、書き直された最終的な数字を採用してください。
- "IPL / SHR" のうち、丸（○）がついている方を machine_type ("IPL" または "SHR") にしてください（どちらにも丸がないが数字はある場合は、他の部位と同じか "IPL" にしてください）。

【支払い情報の読み取りルール】
- payment_status: 「支払い状況」欄で丸（○）がついているものを以下の3つのいずれかに変換してください（丸がなければ null）：
  - 「一括」に丸 → "本日一括支払い"
  - 「一括支払い済み」に丸 → "一括支払い済み"
  - 「都度」に丸 → "都度"
- payment_method: 「支払い方法・金額」欄で丸（○）がついているものを以下の3つのいずれかに変換してください（丸がなければ null）：
  - 「現金」に丸 → "現金"
  - 「カード」に丸 → "カード"
  - 「せたペイ」に丸 → "せたぺい"
- payment_amount: 「¥」の横に書かれた手書きの金額（カンマや円を除いた半角数字のみの整数、例: 8940）。書かれていなければ null。

【ハンドピース・来店回数・メモ・次回予約の読み取りルール】
- visit_count: 「来店状況」欄の「都度 [ 〇 ] 回目」（または一括・モニターの分子「[ 〇 ] / 〇回」）に手書きされた来店回数の整数（例: 8）。空欄なら null。
- handpiece_ipl_count: 右下の「ハンドピース IPL」のマスに書かれた数値（整数、例: 9290）。空欄なら null。
- handpiece_shr_count: 右下の「ハンドピース SHR」のマスに書かれた数値（整数）。空欄なら null。
- notes: 左下の「施術メモ」枠内に手書きされた文章（改行を含めてそのままテキスト化）。右下の「次回 〇月〇日 〇時〇分〜」の部分は除外してください。空欄なら null。
- next_reservation_month: 「施術メモ」右下の「次回 〇月 〇日 〇時 〇分〜」の「月」（1〜12の整数）。空欄なら null。
- next_reservation_day: 「次回」の「日」（1〜31の整数）。空欄なら null。
- next_reservation_time: 「次回」の時間を "HH:mm" 形式（例: "12:00", "09:30"）にした文字列。空欄なら null。
- visit_date: 右上の施術日「20〇〇年 〇月 〇日」が読み取れる場合は "YYYY-MM-DD" 形式（例: "2026-11-28"）。空欄なら null。

必ず以下のJSONオブジェクトのみを返してください：
{
  "visit_date": string | null,
  "visit_count": number | null,
  "booked_course": string | null,
  "booked_points": string[],
  "details": [
    {
      "body_part": string,
      "machine_type": "IPL" | "SHR",
      "power_level": string
    }
  ],
  "payment_status": "本日一括支払い" | "一括支払い済み" | "都度" | null,
  "payment_method": "現金" | "カード" | "せたぺい" | null,
  "payment_amount": number | null,
  "handpiece_ipl_count": number | null,
  "handpiece_shr_count": number | null,
  "notes": string | null,
  "next_reservation_month": number | null,
  "next_reservation_day": number | null,
  "next_reservation_time": string | null
}`;

export async function POST(request: Request) {
  try {
    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,
          error: "GEMINI_API_KEY が設定されていません。Vercelの環境変数（または .env.local）に GEMINI_API_KEY を設定してください。",
        },
        { status: 500 }
      );
    }

    const body = await request.json();
    const { imageBase64, mimeType } = body;

    if (!imageBase64) {
      return NextResponse.json(
        { success: false, error: "画像データが見つかりません" },
        { status: 400 }
      );
    }

    const MODELS = [
      "gemini-3.6-flash",
      "gemini-3.8-flash",
      "gemini-3.5-flash",
      "gemini-flash-latest",
    ];

    let rawText: string | null = null;
    let lastErrorStatus = 500;
    let lastErrorText = "";

    for (const modelName of MODELS) {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: SYSTEM_PROMPT },
                  {
                    inline_data: {
                      mime_type: mimeType || "image/jpeg",
                      data: imageBase64,
                    },
                  },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.1,
            },
          }),
        }
      );

      if (response.ok) {
        const result = await response.json();
        rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text || null;
        if (rawText) break;
      } else {
        lastErrorStatus = response.status;
        lastErrorText = await response.text();
        console.warn(`Gemini model ${modelName} failed (${response.status}), trying next...`);
      }
    }

    if (!rawText) {
      console.error("All Gemini models failed:", lastErrorText);
      return NextResponse.json(
        { success: false, error: `AI読み取りエラー (${lastErrorStatus})` },
        { status: 500 }
      );
    }

    const parsed = JSON.parse(rawText);
    return NextResponse.json({ success: true, data: parsed });
  } catch (error: any) {
    console.error("OCR Route Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "画像の解析に失敗しました" },
      { status: 500 }
    );
  }
}
