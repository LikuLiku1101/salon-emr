export interface GenerateReceiptPdfParams {
  receiptNumber: string;
  issueDateLabel: string; // 例: "2026年12月3日"
  visitDateLabel: string; // 例: "2026年12月3日"
  recipientName: string; // 例: "佐藤 ひろし"
  amount: number; // 税込総額
  proviso: string; // 但し書き デフォルト: "施術代として"
  menuContent: string; // 施術内容
  paymentMethod: string; // お支払い方法
}

const FONT_FAMILY =
  '"Hiragino Kaku Gothic ProN", "Hiragino Sans", "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif';

const SALON_INFO = {
  brand: "SHINE",
  subBrand: "PRIVATE HAIR REMOVAL SALON",
  shopName: "脱毛サロンSHINE",
  address: "〒157-0072 東京都世田谷区祖師谷3-36-28 サン・ルミエール101号室",
  tel: "050-8885-0742",
  regNo: "T-6810265723783",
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

/**
 * 字間を空けて文字を描画するヘルパー
 */
function drawSpacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  letterSpacing: number,
  align: "left" | "right" = "left"
) {
  const chars = Array.from(text);
  const widths = chars.map((c) => ctx.measureText(c).width);
  const totalW =
    widths.reduce((a, b) => a + b, 0) + letterSpacing * Math.max(0, chars.length - 1);

  let cx = align === "right" ? x - totalW : x;
  ctx.textAlign = "left";
  chars.forEach((ch, i) => {
    ctx.fillText(ch, cx, y);
    cx += widths[i] + letterSpacing;
  });
}

/**
 * /shine-logo.png を読み込み、濃い背景(#144257)に綺麗に映える白抜き透過キャンバスへ変換する
 * （元画像が白背景でも透過背景でも完璧に白抜き透過になる）
 */
async function loadWhiteLogoCanvas(): Promise<HTMLCanvasElement | null> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = "anonymous";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Logo image load failed"));
      el.src = "/shine-logo.png";
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return null;

    const off = document.createElement("canvas");
    off.width = w;
    off.height = h;
    const octx = off.getContext("2d");
    if (!octx) return null;

    octx.drawImage(img, 0, 0);
    const imgData = octx.getImageData(0, 0, w, h);
    const d = imgData.data;

    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      const a = d[i + 3];
      // 明るさ (0=黒, 255=白) から不透明度を算出（黒い部分ほど不透明な白にする）
      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      const darkness = Math.max(0, 255 - luminance) / 255;
      const outAlpha = Math.round(darkness * a);
      d[i] = 255;
      d[i + 1] = 255;
      d[i + 2] = 255;
      d[i + 3] = outAlpha;
    }

    octx.putImageData(imgData, 0, 0);
    return off;
  } catch (err) {
    console.warn("SHINE logo rendering skipped:", err);
    return null;
  }
}

/**
 * JPEG 1ページを A4縦 (595.28 x 841.89 pt) PDF 1.4 バイナリへ変換
 */
function buildSinglePageA4Pdf(jpegBytes: Uint8Array, width: number, height: number): Blob {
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

  pushStr("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

  const offsets = new Array<number>(6).fill(0);
  const pageWidthPt = 595.28;
  const pageHeightPt = 841.89;

  // 1: Catalog
  offsets[1] = offset;
  pushStr("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");

  // 2: Pages
  offsets[2] = offset;
  pushStr("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");

  // 3: Page
  offsets[3] = offset;
  pushStr(
    `3 0 obj\n` +
      `<< /Type /Page /Parent 2 0 R ` +
      `/MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] ` +
      `/Resources << /XObject << /Im1 5 0 R >> >> ` +
      `/Contents 4 0 R >>\n` +
      `endobj\n`
  );

  // 4: Content stream
  const streamStr = `q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n/Im1 Do\nQ\n`;
  const streamBytes = enc.encode(streamStr);
  offsets[4] = offset;
  pushStr(`4 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
  pushBytes(streamBytes);
  pushStr("endstream\nendobj\n");

  // 5: Image XObject
  offsets[5] = offset;
  pushStr(
    `5 0 obj\n` +
      `<< /Type /XObject /Subtype /Image ` +
      `/Width ${width} /Height ${height} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 ` +
      `/Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr("\nendstream\nendobj\n");

  // xref
  const xrefOffset = offset;
  pushStr("xref\n0 6\n");
  pushStr("0000000000 65535 f \n");
  for (let id = 1; id <= 5; id++) {
    pushStr(`${String(offsets[id]).padStart(10, "0")} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const totalLen = chunks.reduce((s, c) => s + c.length, 0);
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of chunks) {
    out.set(c, pos);
    pos += c.length;
  }
  return new Blob([out], { type: "application/pdf" });
}

/**
 * 案B（ディープティール・モダン）A4縦 領収証PDF と プレビューJPEG を同時生成
 */
export async function generateReceiptPdfAndPreview(
  params: GenerateReceiptPdfParams
): Promise<{ pdfBlob: Blob; previewBlob: Blob; previewDataUrl: string }> {
  // A4 200dpi
  const W = 1654;
  const H = 2339;
  const padX = 124;
  const contentW = W - padX * 2; // 1406px

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas の初期化に失敗しました");

  // 全体背景（白）
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);

  // ===== 1. 上部ディープティール・ヘッダー帯 (#144257) =====
  const headerH = 264;
  ctx.fillStyle = "#144257";
  ctx.fillRect(0, 0, W, headerH);

  // モカ・アクセントライン (#8D7259)
  ctx.fillStyle = "#8D7259";
  ctx.fillRect(0, headerH, W, 8);

  // 白抜き透過ロゴ描画
  const logoCanvas = await loadWhiteLogoCanvas();
  let brandTextX = padX;
  if (logoCanvas) {
    const targetH = 128;
    const ratio = logoCanvas.width / logoCanvas.height;
    const targetW = Math.round(targetH * ratio);
    const logoY = Math.round((headerH - targetH) / 2);
    ctx.drawImage(logoCanvas, padX, logoY, targetW, targetH);
    brandTextX = padX + targetW + 34;
  }

  // 左：ブランド名
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  ctx.font = `800 38px ${FONT_FAMILY}`;
  drawSpacedText(ctx, SALON_INFO.brand, brandTextX, headerH / 2 - 16, 12, "left");

  ctx.fillStyle = "rgba(255,255,255,0.65)";
  ctx.font = `600 16px ${FONT_FAMILY}`;
  drawSpacedText(ctx, SALON_INFO.subBrand, brandTextX, headerH / 2 + 26, 4.5, "left");

  // 右：RECEIPT / 領収証
  ctx.fillStyle = "#C8B29B";
  ctx.font = `700 18px ${FONT_FAMILY}`;
  drawSpacedText(ctx, "RECEIPT", W - padX, headerH / 2 - 28, 8, "right");

  ctx.fillStyle = "#ffffff";
  ctx.font = `800 46px ${FONT_FAMILY}`;
  drawSpacedText(ctx, "領収証", W - padX, headerH / 2 + 24, 16, "right");

  // ===== 2. 宛名 ＋ 発行日・No. =====
  const recipientTopY = 365;
  ctx.textBaseline = "top";
  ctx.textAlign = "left";

  ctx.fillStyle = "#8D7259";
  ctx.font = `700 20px ${FONT_FAMILY}`;
  drawSpacedText(ctx, "お宛名", padX, recipientTopY, 4, "left");

  const safeName = params.recipientName?.trim() || "お客様";
  ctx.fillStyle = "#0F172A";
  ctx.font = `900 48px ${FONT_FAMILY}`;
  const displayName = fitText(ctx, safeName, contentW * 0.56);
  ctx.fillText(displayName, padX, recipientTopY + 38);

  const nameW = ctx.measureText(displayName).width;
  ctx.fillStyle = "#64748B";
  ctx.font = `600 28px ${FONT_FAMILY}`;
  ctx.fillText("様", padX + nameW + 18, recipientTopY + 56);

  // 右上メタ情報
  ctx.textAlign = "right";
  ctx.font = `600 22px ${FONT_FAMILY}`;
  ctx.fillStyle = "#64748B";
  ctx.fillText(`発行日：${params.issueDateLabel}`, W - padX, recipientTopY + 12);

  ctx.font = `600 21px ${FONT_FAMILY}`;
  ctx.fillStyle = "#475569";
  ctx.fillText(`No. ${params.receiptNumber}`, W - padX, recipientTopY + 52);

  // ===== 3. 金額ブロック（左に #144257 の太バー） =====
  const amountBoxY = 565;
  const amountBoxH = 248;

  ctx.fillStyle = "#F8FAFC";
  ctx.fillRect(padX, amountBoxY, contentW, amountBoxH);

  // 左アクセントバー
  ctx.fillStyle = "#144257";
  ctx.fillRect(padX, amountBoxY, 10, amountBoxH);

  // 左側：領収金額（税込）
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#64748B";
  ctx.font = `700 22px ${FONT_FAMILY}`;
  ctx.fillText("領収金額（税込）", padX + 54, amountBoxY + 42);

  ctx.fillStyle = "#144257";
  ctx.font = `900 84px ${FONT_FAMILY}`;
  const amountText = `¥${Math.max(0, Math.round(params.amount || 0)).toLocaleString()}-`;
  ctx.fillText(amountText, padX + 52, amountBoxY + 92);

  // 右側：但し書き＆領収文言
  const safeProviso = params.proviso?.trim() || "施術代として";
  ctx.textAlign = "right";
  ctx.fillStyle = "#334155";
  ctx.font = `800 26px ${FONT_FAMILY}`;
  ctx.fillText(
    fitText(ctx, `但　${safeProviso}`, contentW * 0.44),
    W - padX - 48,
    amountBoxY + 94
  );

  ctx.fillStyle = "#94A3B8";
  ctx.font = `600 20px ${FONT_FAMILY}`;
  ctx.fillText("上記正に領収いたしました。", W - padX - 48, amountBoxY + 144);

  // ===== 4. ご利用明細（BREAKDOWN：縦線なし・モダン横線） =====
  const detailTopY = 925;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = "#8D7259";
  ctx.font = `800 20px ${FONT_FAMILY}`;
  drawSpacedText(ctx, "BREAKDOWN", padX, detailTopY, 5, "left");

  const tableY = detailTopY + 46;
  const headerRowH = 66;
  const dataRowH = 92;

  // テーブルヘッダー上下線
  ctx.strokeStyle = "#E2E8F0";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, tableY);
  ctx.lineTo(padX + contentW, tableY);
  ctx.moveTo(padX, tableY + headerRowH);
  ctx.lineTo(padX + contentW, tableY + headerRowH);
  ctx.stroke();

  const col1X = padX + 8; // ご利用日
  const col2X = padX + 310; // 施術内容
  const col3CenterX = padX + 960; // お支払い方法
  const col4RightX = padX + contentW - 8; // 金額（税込）

  ctx.textBaseline = "middle";
  ctx.fillStyle = "#64748B";
  ctx.font = `700 21px ${FONT_FAMILY}`;

  ctx.textAlign = "left";
  ctx.fillText("ご利用日", col1X, tableY + headerRowH / 2);
  ctx.fillText("施術内容", col2X, tableY + headerRowH / 2);

  ctx.textAlign = "center";
  ctx.fillText("お支払い方法", col3CenterX, tableY + headerRowH / 2);

  ctx.textAlign = "right";
  ctx.fillText("金額（税込）", col4RightX, tableY + headerRowH / 2);

  // データ行
  const rowCenterY = tableY + headerRowH + dataRowH / 2;
  ctx.fillStyle = "#475569";
  ctx.font = `600 24px ${FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.fillText(params.visitDateLabel || params.issueDateLabel, col1X, rowCenterY);

  ctx.fillStyle = "#0F172A";
  ctx.font = `800 25px ${FONT_FAMILY}`;
  ctx.fillText(
    fitText(ctx, params.menuContent?.trim() || "脱毛施術", 500),
    col2X,
    rowCenterY
  );

  ctx.fillStyle = "#475569";
  ctx.font = `600 24px ${FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.fillText(params.paymentMethod?.trim() || "-", col3CenterX, rowCenterY);

  ctx.fillStyle = "#0F172A";
  ctx.font = `900 28px ${FONT_FAMILY}`;
  ctx.textAlign = "right";
  ctx.fillText(
    `¥${Math.max(0, Math.round(params.amount || 0)).toLocaleString()}`,
    col4RightX,
    rowCenterY
  );

  // データ行下線
  ctx.strokeStyle = "#F1F5F9";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, tableY + headerRowH + dataRowH);
  ctx.lineTo(padX + contentW, tableY + headerRowH + dataRowH);
  ctx.stroke();

  // ===== 5. 下部フッター（電子発行注記 ＋ 発行元情報：下端まで余裕たっぷり） =====
  const footerLineY = 1945;
  ctx.strokeStyle = "#E2E8F0";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, footerLineY);
  ctx.lineTo(padX + contentW, footerLineY);
  ctx.stroke();

  // 左：電子発行注記
  ctx.textAlign = "left";
  ctx.textBaseline = "bottom";
  ctx.fillStyle = "#94A3B8";
  ctx.font = `500 19px ${FONT_FAMILY}`;
  ctx.fillText("※本領収証は電子発行のため収入印紙は不要です。", padX, 2205);

  // 右：発行元（脱毛サロンSHINE）
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  let iy = footerLineY + 42;

  ctx.fillStyle = "#144257";
  ctx.font = `900 30px ${FONT_FAMILY}`;
  ctx.fillText(SALON_INFO.shopName, W - padX, iy);
  iy += 48;

  ctx.fillStyle = "#475569";
  ctx.font = `500 21px ${FONT_FAMILY}`;
  ctx.fillText(SALON_INFO.address, W - padX, iy);
  iy += 36;

  ctx.fillStyle = "#0F172A";
  ctx.font = `700 22px ${FONT_FAMILY}`;
  ctx.fillText(`TEL：${SALON_INFO.tel}`, W - padX, iy);
  iy += 36;

  ctx.fillStyle = "#64748B";
  ctx.font = `600 20px ${FONT_FAMILY}`;
  ctx.fillText(`登録番号：${SALON_INFO.regNo}`, W - padX, iy);

  // JPEG 化 & PDF 化
  const previewBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("領収証画像の生成に失敗しました"))),
      "image/jpeg",
      0.92
    );
  });
  const jpegBytes = new Uint8Array(await previewBlob.arrayBuffer());
  const pdfBlob = buildSinglePageA4Pdf(jpegBytes, W, H);
  const previewDataUrl = canvas.toDataURL("image/jpeg", 0.85);

  return { pdfBlob, previewBlob, previewDataUrl };
}
