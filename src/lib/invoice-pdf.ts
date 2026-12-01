export interface InvoiceItemRow {
  dateLabel: string;
  customerName: string;
  content: string;
  paymentType: string;
  paymentMethod: string;
  totalAmount: number;
  perVisitAmount: number;
  rowPayroll: number;
}

export interface StaffIssuerProfile {
  fullName: string;
  postalCode?: string;
  address?: string;
  phone?: string;
  registrationNumber?: string; // T番号（任意）
  bankName?: string;
  bankBranch?: string;
  bankAccountType?: string;
  bankAccountNumber?: string;
  bankAccountHolder?: string;
}

export interface GenerateInvoicePdfParams {
  invoiceNumber: string;
  issueDate: string; // 例: "2026年12月1日"
  year: number;
  month: number;
  staffName: string;
  commissionRate: number;
  transportFeePerDay: number;
  workDays: number;
  totalSales: number;
  payrollAmount: number;
  transportAmount: number;
  adjustmentAmount: number;
  adjustmentMemo: string;
  grandTotal: number;
  items: InvoiceItemRow[];
  issuer: StaffIssuerProfile;
  approvedAtLabel: string;
}

const FONT_FAMILY =
  '"Hiragino Kaku Gothic ProN", "Hiragino Sans", "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif';

// 発注元（請求先）固定情報
const CLIENT_INFO = {
  company: "脱毛サロンSHINE",
  postal: "〒157-0072",
  address1: "東京都世田谷区祖師谷３丁目３６−２８",
  address2: "サン・ルミエール101号室",
  person: "守屋 大志 様",
};

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (!text) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 1 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}…`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * 1枚以上の JPEG バイト列を A4 縦 (595.28 x 841.89 pt) の PDF 1.4 バイナリに変換する
 * 外部ライブラリ不要・日本語文字化けなし・マルチページ対応
 */
function buildA4PdfFromJpegs(
  pages: Array<{ bytes: Uint8Array; width: number; height: number }>
): Blob {
  const enc = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;

  const pushStr = (s: string) => {
    const b = enc.encode(s);
    chunks.push(b);
    offset += b.length;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    offset += b.length;
  };

  // PDF ヘッダ
  pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

  // オブジェクト番号設計:
  // 1: Catalog
  // 2: Pages
  // ページ i (0-indexed):
  //   pageObj = 3 + i * 3
  //   contentObj = 4 + i * 3
  //   imageObj = 5 + i * 3
  const totalObjs = 2 + pages.length * 3;
  const offsets: number[] = new Array(totalObjs + 1).fill(0);

  const pageWidthPt = 595.28;
  const pageHeightPt = 841.89;

  // 1: Catalog
  offsets[1] = offset;
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2: Pages
  const kidsRefs = pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  offsets[2] = offset;
  pushStr(`2 0 obj\n<< /Type /Pages /Kids [${kidsRefs}] /Count ${pages.length} >>\nendobj\n`);

  pages.forEach((p, i) => {
    const pageObj = 3 + i * 3;
    const contentObj = 4 + i * 3;
    const imageObj = 5 + i * 3;
    const imgName = `/Im${i + 1}`;

    // Page
    offsets[pageObj] = offset;
    pushStr(
      `${pageObj} 0 obj\n` +
        `<< /Type /Page /Parent 2 0 R ` +
        `/MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] ` +
        `/Resources << /XObject << ${imgName} ${imageObj} 0 R >> >> ` +
        `/Contents ${contentObj} 0 R >>\n` +
        `endobj\n`
    );

    // Content stream (ページ全体にフィット描画)
    const streamStr = `q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n${imgName} Do\nQ\n`;
    const streamBytes = enc.encode(streamStr);
    offsets[contentObj] = offset;
    pushStr(
      `${contentObj} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`
    );
    pushBytes(streamBytes);
    pushStr("endstream\nendobj\n");

    // Image XObject (DCTDecode = JPEG)
    offsets[imageObj] = offset;
    pushStr(
      `${imageObj} 0 obj\n` +
        `<< /Type /XObject /Subtype /Image ` +
        `/Width ${p.width} /Height ${p.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
        `/Filter /DCTDecode /Length ${p.bytes.length} >>\nstream\n`
    );
    pushBytes(p.bytes);
    pushStr("\nendstream\nendobj\n");
  });

  // Cross-reference table
  const xrefOffset = offset;
  pushStr(`xref\n0 ${totalObjs + 1}\n`);
  pushStr("0000000000 65535 f \n");
  for (let id = 1; id <= totalObjs; id++) {
    pushStr(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjs + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  // Blob に結合
  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return new Blob([out], { type: "application/pdf" });
}

async function canvasToJpegBytes(
  canvas: HTMLCanvasElement,
  quality = 0.92
): Promise<{ blob: Blob; bytes: Uint8Array }> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("請求書画像の生成に失敗しました"))),
      "image/jpeg",
      quality
    );
  });
  const buf = await blob.arrayBuffer();
  return { blob, bytes: new Uint8Array(buf) };
}

/**
 * 施術明細テーブル（8列）を Canvas の指定位置に描画するヘルパー
 */
function drawDetailTable(
  ctx: CanvasRenderingContext2D,
  x: number,
  startY: number,
  tableWidth: number,
  rows: InvoiceItemRow[],
  commissionRate: number,
  rowHeight: number
): number {
  const cols = [
    { label: "日付", ratio: 0.115, align: "center" as const },
    { label: "氏名", ratio: 0.145, align: "center" as const },
    { label: "内容", ratio: 0.22, align: "center" as const },
    { label: "支払形式", ratio: 0.085, align: "center" as const },
    { label: "支払方法", ratio: 0.085, align: "center" as const },
    { label: "支払い額", ratio: 0.115, align: "right" as const },
    { label: "金額/回", ratio: 0.115, align: "right" as const },
    { label: `報酬(${Math.round(commissionRate * 100)}%)`, ratio: 0.12, align: "right" as const },
  ];

  const widths = cols.map((c) => Math.floor(tableWidth * c.ratio));
  // 端数を最後の列に吸収
  const sumW = widths.reduce((a, b) => a + b, 0);
  widths[widths.length - 1] += tableWidth - sumW;

  const colX: number[] = [];
  let cx = x;
  for (const w of widths) {
    colX.push(cx);
    cx += w;
  }

  const headerH = 44;
  // ヘッダー背景
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(x, startY, tableWidth, headerH);
  ctx.fillStyle = "#f5f3ff";
  ctx.fillRect(colX[7], startY, widths[7], headerH);

  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1;
  for (let i = 1; i < cols.length; i++) {
    ctx.beginPath();
    ctx.moveTo(colX[i], startY);
    ctx.lineTo(colX[i], startY + headerH);
    ctx.stroke();
  }

  ctx.font = `800 18px ${FONT_FAMILY}`;
  ctx.fillStyle = "#0f172a";
  ctx.textBaseline = "middle";
  cols.forEach((c, i) => {
    const cy = startY + headerH / 2;
    if (c.align === "right") {
      ctx.textAlign = "right";
      ctx.fillText(c.label, colX[i] + widths[i] - 12, cy);
    } else {
      ctx.textAlign = "center";
      ctx.fillText(c.label, colX[i] + widths[i] / 2, cy);
    }
  });

  // ヘッダー下線
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, startY + headerH);
  ctx.lineTo(x + tableWidth, startY + headerH);
  ctx.stroke();

  let y = startY + headerH;
  rows.forEach((r, idx) => {
    if (idx % 2 === 1) {
      ctx.fillStyle = "#fafafa";
      ctx.fillRect(x, y, tableWidth, rowHeight);
    }
    ctx.fillStyle = "#faf5ff";
    ctx.fillRect(colX[7], y, widths[7], rowHeight);

    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    for (let i = 1; i < cols.length; i++) {
      ctx.beginPath();
      ctx.moveTo(colX[i], y);
      ctx.lineTo(colX[i], y + rowHeight);
      ctx.stroke();
    }
    if (idx > 0) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + tableWidth, y);
      ctx.stroke();
    }

    const cy = y + rowHeight / 2;
    const vals = [
      { text: r.dateLabel, font: `700 17px ${FONT_FAMILY}`, color: "#1e293b" },
      { text: r.customerName, font: `700 17px ${FONT_FAMILY}`, color: "#0f172a" },
      { text: r.content, font: `500 16px ${FONT_FAMILY}`, color: "#334155" },
      { text: r.paymentType, font: `500 16px ${FONT_FAMILY}`, color: "#334155" },
      { text: r.paymentMethod, font: `500 16px ${FONT_FAMILY}`, color: "#475569" },
      { text: `¥${r.totalAmount.toLocaleString()}`, font: `500 17px ${FONT_FAMILY}`, color: "#334155" },
      { text: `¥${r.perVisitAmount.toLocaleString()}`, font: `700 17px ${FONT_FAMILY}`, color: "#0f172a" },
      { text: `¥${r.rowPayroll.toLocaleString()}`, font: `800 17px ${FONT_FAMILY}`, color: "#0f172a" },
    ];

    vals.forEach((v, i) => {
      ctx.font = v.font;
      ctx.fillStyle = v.color;
      ctx.textBaseline = "middle";
      const txt = fitText(ctx, v.text, widths[i] - 20);
      if (cols[i].align === "right") {
        ctx.textAlign = "right";
        ctx.fillText(txt, colX[i] + widths[i] - 12, cy);
      } else {
        ctx.textAlign = "center";
        ctx.fillText(txt, colX[i] + widths[i] / 2, cy);
      }
    });

    y += rowHeight;
  });

  // 外枠
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;
  ctx.strokeRect(x, startY, tableWidth, y - startY);

  return y;
}

/**
 * A4縦の正式な請求書 PDF と、LINEプレビュー用の1ページ目JPEG画像を同時生成する
 */
export async function generateInvoicePdfAndPreview(
  params: GenerateInvoicePdfParams
): Promise<{ pdfBlob: Blob; previewBlob: Blob }> {
  // A4 200dpi
  const W = 1654;
  const H = 2339;
  const padX = 100;
  const contentW = W - padX * 2; // 1454px

  const createPageCanvas = () => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d");
    if (!ctx) throw new Error("Canvas の初期化に失敗しました");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    return { canvas: c, ctx };
  };

  // ===== ページ1: 請求書本体 =====
  const page1 = createPageCanvas();
  const ctx = page1.ctx;

  // トップアクセントライン
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, W, 22);
  ctx.fillStyle = "#7c3aed";
  ctx.fillRect(0, 22, W, 8);

  // タイトル「請 求 書」
  let y = 110;
  ctx.fillStyle = "#0f172a";
  ctx.font = `900 54px ${FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("請 求 書", padX, y);

  ctx.fillStyle = "#64748b";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillText("INVOICE", padX + 240, y + 6);

  // 右上メタ情報（請求書番号・発行日・対象期間）
  ctx.textAlign = "right";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  ctx.fillStyle = "#334155";
  ctx.fillText(`請求書番号：${params.invoiceNumber}`, W - padX, y - 22);
  ctx.fillText(`発行日：${params.issueDate}`, W - padX, y + 10);
  ctx.fillText(`対象期間：${params.year}年${params.month}月分`, W - padX, y + 42);

  // 区切り線
  y = 185;
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(W - padX, y);
  ctx.stroke();

  // 左：請求先（脱毛サロンSHINE / 守屋大志様）
  const blockTopY = 230;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";

  ctx.fillStyle = "#0f172a";
  ctx.font = `900 32px ${FONT_FAMILY}`;
  ctx.fillText(`${CLIENT_INFO.company}  御中`, padX, blockTopY);

  ctx.font = `700 22px ${FONT_FAMILY}`;
  ctx.fillStyle = "#334155";
  ctx.fillText(CLIENT_INFO.postal, padX, blockTopY + 50);
  ctx.fillText(CLIENT_INFO.address1, padX, blockTopY + 82);
  ctx.fillText(CLIENT_INFO.address2, padX, blockTopY + 114);
  ctx.font = `800 24px ${FONT_FAMILY}`;
  ctx.fillStyle = "#0f172a";
  ctx.fillText(CLIENT_INFO.person, padX, blockTopY + 152);

  // 右：発行元（スタッフ本人情報）
  const issuerX = padX + contentW * 0.56;
  const issuerMaxW = contentW * 0.44;
  ctx.textAlign = "left";

  ctx.fillStyle = "#64748b";
  ctx.font = `700 18px ${FONT_FAMILY}`;
  ctx.fillText("【請求元】", issuerX, blockTopY);

  const issuerName = params.issuer.fullName?.trim() || params.staffName;
  ctx.fillStyle = "#0f172a";
  ctx.font = `900 28px ${FONT_FAMILY}`;
  ctx.fillText(fitText(ctx, issuerName, issuerMaxW), issuerX, blockTopY + 32);

  let iy = blockTopY + 76;
  ctx.font = `500 20px ${FONT_FAMILY}`;
  ctx.fillStyle = "#334155";
  if (params.issuer.postalCode) {
    ctx.fillText(`〒${params.issuer.postalCode.replace(/^〒/, "")}`, issuerX, iy);
    iy += 30;
  }
  if (params.issuer.address) {
    ctx.fillText(fitText(ctx, params.issuer.address, issuerMaxW), issuerX, iy);
    iy += 30;
  }
  if (params.issuer.phone) {
    ctx.fillText(`TEL：${params.issuer.phone}`, issuerX, iy);
    iy += 30;
  }
  if (params.issuer.registrationNumber) {
    ctx.font = `700 19px ${FONT_FAMILY}`;
    ctx.fillStyle = "#1e293b";
    ctx.fillText(`登録番号：${params.issuer.registrationNumber}`, issuerX, iy);
    iy += 30;
  }

  // ご請求金額ハイライトボックス
  y = 455;
  ctx.fillStyle = "#f8fafc";
  drawRoundedRect(ctx, padX, y, contentW, 118, 12);
  ctx.fill();
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, padX, y, contentW, 118, 12);
  ctx.stroke();

  ctx.fillStyle = "#475569";
  ctx.font = `800 24px ${FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("ご請求金額（税込）", padX + 36, y + 59);

  ctx.fillStyle = "#0f172a";
  ctx.font = `900 52px ${FONT_FAMILY}`;
  ctx.textAlign = "right";
  ctx.fillText(`¥${params.grandTotal.toLocaleString()}-`, W - padX - 36, y + 59);

  // ===== 請求内訳サマリーテーブル =====
  y = 615;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#0f172a";
  ctx.font = `800 22px ${FONT_FAMILY}`;
  ctx.fillText("■ ご請求内訳", padX, y);
  y += 38;

  const sumCols = [
    { label: "品目・内容", w: Math.floor(contentW * 0.54), align: "left" as const },
    { label: "数量", w: Math.floor(contentW * 0.12), align: "center" as const },
    { label: "単価", w: Math.floor(contentW * 0.16), align: "right" as const },
    { label: "金額（税込）", w: 0, align: "right" as const },
  ];
  sumCols[3].w = contentW - sumCols[0].w - sumCols[1].w - sumCols[2].w;

  const sumColX: number[] = [];
  let scx = padX;
  for (const c of sumCols) {
    sumColX.push(scx);
    scx += c.w;
  }

  const sumHeaderH = 46;
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(padX, y, contentW, sumHeaderH);
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 20px ${FONT_FAMILY}`;
  ctx.textBaseline = "middle";
  sumCols.forEach((c, i) => {
    const cy = y + sumHeaderH / 2;
    if (c.align === "right") {
      ctx.textAlign = "right";
      ctx.fillText(c.label, sumColX[i] + c.w - 18, cy);
    } else if (c.align === "center") {
      ctx.textAlign = "center";
      ctx.fillText(c.label, sumColX[i] + c.w / 2, cy);
    } else {
      ctx.textAlign = "left";
      ctx.fillText(c.label, sumColX[i] + 18, cy);
    }
  });

  const summaryRows: Array<{ label: string; qty: string; unit: string; amount: string }> = [
    {
      label: `${params.year}年${params.month}月分 業務委託報酬（施術歩合 ${Math.round(params.commissionRate * 100)}% / 売上 ¥${params.totalSales.toLocaleString()}）`,
      qty: "1式",
      unit: `¥${params.payrollAmount.toLocaleString()}`,
      amount: `¥${params.payrollAmount.toLocaleString()}`,
    },
    {
      label: `交通費（${params.workDays}日出勤）`,
      qty: `${params.workDays}日`,
      unit: `¥${params.transportFeePerDay.toLocaleString()}`,
      amount: `¥${params.transportAmount.toLocaleString()}`,
    },
  ];
  if (params.adjustmentAmount !== 0) {
    const sign = params.adjustmentAmount > 0 ? "+" : "";
    summaryRows.push({
      label: params.adjustmentMemo || "臨時調整・手当",
      qty: "1式",
      unit: `${sign}¥${params.adjustmentAmount.toLocaleString()}`,
      amount: `${sign}¥${params.adjustmentAmount.toLocaleString()}`,
    });
  }

  const sumStartY = y;
  y += sumHeaderH;
  const sumRowH = 52;
  summaryRows.forEach((sr, idx) => {
    if (idx % 2 === 1) {
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(padX, y, contentW, sumRowH);
    }
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    for (let i = 1; i < sumCols.length; i++) {
      ctx.beginPath();
      ctx.moveTo(sumColX[i], y);
      ctx.lineTo(sumColX[i], y + sumRowH);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(padX, y + sumRowH);
    ctx.lineTo(padX + contentW, y + sumRowH);
    ctx.stroke();

    const cy = y + sumRowH / 2;
    ctx.fillStyle = "#0f172a";
    ctx.font = `700 19px ${FONT_FAMILY}`;
    ctx.textAlign = "left";
    ctx.fillText(fitText(ctx, sr.label, sumCols[0].w - 30), sumColX[0] + 18, cy);

    ctx.font = `500 19px ${FONT_FAMILY}`;
    ctx.textAlign = "center";
    ctx.fillText(sr.qty, sumColX[1] + sumCols[1].w / 2, cy);

    ctx.textAlign = "right";
    ctx.fillText(sr.unit, sumColX[2] + sumCols[2].w - 18, cy);

    ctx.font = `800 20px ${FONT_FAMILY}`;
    ctx.fillText(sr.amount, sumColX[3] + sumCols[3].w - 18, cy);

    y += sumRowH;
  });

  // 合計行
  const sumTotalH = 54;
  ctx.fillStyle = "#f1f5f9";
  ctx.fillRect(padX, y, contentW, sumTotalH);
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, y);
  ctx.lineTo(padX + contentW, y);
  ctx.stroke();

  ctx.fillStyle = "#0f172a";
  ctx.font = `900 22px ${FONT_FAMILY}`;
  ctx.textAlign = "right";
  ctx.fillText("合計（総支払額）", sumColX[2] + sumCols[2].w - 18, y + sumTotalH / 2);
  ctx.font = `900 26px ${FONT_FAMILY}`;
  ctx.fillText(`¥${params.grandTotal.toLocaleString()}`, sumColX[3] + sumCols[3].w - 18, y + sumTotalH / 2);

  y += sumTotalH;
  ctx.strokeStyle = "#0f172a";
  ctx.lineWidth = 2;
  ctx.strokeRect(padX, sumStartY, contentW, y - sumStartY);

  // ===== お振込先ボックス =====
  y += 36;
  const bankBoxH = 112;
  ctx.fillStyle = "#f8fafc";
  drawRoundedRect(ctx, padX, y, contentW, bankBoxH, 10);
  ctx.fill();
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, padX, y, contentW, bankBoxH, 10);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#475569";
  ctx.font = `800 18px ${FONT_FAMILY}`;
  ctx.fillText("■ お振込先", padX + 24, y + 18);

  const hasBank =
    params.issuer.bankName ||
    params.issuer.bankBranch ||
    params.issuer.bankAccountNumber ||
    params.issuer.bankAccountHolder;

  if (hasBank) {
    const bankLine1 = `${params.issuer.bankName || ""} ${params.issuer.bankBranch || ""}  ${params.issuer.bankAccountType || "普通"} ${params.issuer.bankAccountNumber || ""}`.trim();
    const bankLine2 = params.issuer.bankAccountHolder
      ? `口座名義：${params.issuer.bankAccountHolder}`
      : "";
    ctx.fillStyle = "#0f172a";
    ctx.font = `800 22px ${FONT_FAMILY}`;
    ctx.fillText(fitText(ctx, bankLine1, contentW - 48), padX + 24, y + 48);
    if (bankLine2) {
      ctx.font = `700 19px ${FONT_FAMILY}`;
      ctx.fillStyle = "#334155";
      ctx.fillText(fitText(ctx, bankLine2, contentW - 48), padX + 24, y + 80);
    }
  } else {
    ctx.fillStyle = "#64748b";
    ctx.font = `500 19px ${FONT_FAMILY}`;
    ctx.fillText("（登録済み口座へお振込みをお願いいたします）", padX + 24, y + 54);
  }

  y += bankBoxH + 40;

  // ===== 施術明細（1ページ目に収まる分を描画、超える場合は2ページ目以降へ自動分割） =====
  const footerReserve = 120;
  const maxPage1Y = H - footerReserve;
  const detailRowH = 44;
  const remainingHeight = maxPage1Y - (y + 38 + 44);
  const maxRowsPage1 = Math.max(0, Math.floor(remainingHeight / detailRowH));

  const pagesCanvases: HTMLCanvasElement[] = [page1.canvas];

  if (params.items.length > 0 && maxRowsPage1 > 0) {
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#0f172a";
    ctx.font = `800 22px ${FONT_FAMILY}`;
    ctx.fillText(
      `■ 施術明細（${params.items.length}件 / ${params.workDays}日出勤）`,
      padX,
      y
    );
    y += 38;

    const firstChunk = params.items.slice(0, maxRowsPage1);
    drawDetailTable(ctx, padX, y, contentW, firstChunk, params.commissionRate, detailRowH);

    // 2ページ目以降が必要な場合
    let rest = params.items.slice(maxRowsPage1);
    let pageNo = 2;
    const maxRowsNextPage = Math.floor((H - 220 - footerReserve) / detailRowH);
    while (rest.length > 0) {
      const nextChunk = rest.slice(0, maxRowsNextPage);
      rest = rest.slice(maxRowsNextPage);

      const nextPage = createPageCanvas();
      const nctx = nextPage.ctx;
      nctx.fillStyle = "#0f172a";
      nctx.fillRect(0, 0, W, 16);
      nctx.fillStyle = "#0f172a";
      nctx.font = `800 24px ${FONT_FAMILY}`;
      nctx.textAlign = "left";
      nctx.textBaseline = "top";
      nctx.fillText(
        `施術明細 続き（${params.year}年${params.month}月分 ― ${params.staffName} / ${pageNo}ページ目）`,
        padX,
        64
      );
      drawDetailTable(nctx, padX, 118, contentW, nextChunk, params.commissionRate, detailRowH);
      pagesCanvases.push(nextPage.canvas);
      pageNo += 1;
    }
  }

  // 全ページのフッターに電子承認ログとページ番号を描画
  const totalPages = pagesCanvases.length;
  pagesCanvases.forEach((c, idx) => {
    const fctx = c.getContext("2d")!;
    const fy = H - 72;
    fctx.strokeStyle = "#e2e8f0";
    fctx.lineWidth = 1.5;
    fctx.beginPath();
    fctx.moveTo(padX, fy - 18);
    fctx.lineTo(W - padX, fy - 18);
    fctx.stroke();

    fctx.fillStyle = "#64748b";
    fctx.font = `500 16px ${FONT_FAMILY}`;
    fctx.textAlign = "left";
    fctx.textBaseline = "middle";
    fctx.fillText(
      `電子承認記録：${params.approvedAtLabel} / 承認者：${params.staffName}（SHINE管理システム発行）`,
      padX,
      fy
    );

    fctx.textAlign = "right";
    fctx.fillText(`${idx + 1} / ${totalPages}`, W - padX, fy);
  });

  // 全ページを JPEG 化し、A4 PDF を構築
  const jpegPages: Array<{ bytes: Uint8Array; width: number; height: number }> = [];
  let previewBlob!: Blob;

  for (let i = 0; i < pagesCanvases.length; i++) {
    const { blob, bytes } = await canvasToJpegBytes(pagesCanvases[i], 0.92);
    if (i === 0) previewBlob = blob;
    jpegPages.push({ bytes, width: W, height: H });
  }

  const pdfBlob = buildA4PdfFromJpegs(jpegPages);
  return { pdfBlob, previewBlob };
}
