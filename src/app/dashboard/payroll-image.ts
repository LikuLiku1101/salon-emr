export interface PayrollImageRow {
  dateLabel: string;
  customerName: string;
  content: string;
  paymentType: string;
  paymentMethod: string;
  totalAmount: number;
  perVisitAmount: number;
  rowPayroll: number;
}

export interface PayrollImageParams {
  year: number;
  month: number;
  staffName: string;
  commissionRate: number;
  rows: PayrollImageRow[];
  totalSales: number;
  totalRowPayroll: number;
  days: number;
  transport: number;
  adjNum: number;
  adjustmentMemo: string;
  grandTotal: number;
}

const FONT_FAMILY =
  '"Hiragino Kaku Gothic ProN", "Hiragino Sans", "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif';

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
 * モーダルの明細表と同一レイアウトのPNG画像を Canvas 2D API で生成する
 */
export async function renderPayrollTableImage(params: PayrollImageParams): Promise<Blob> {
  const {
    year,
    month,
    staffName,
    commissionRate,
    rows,
    totalSales,
    totalRowPayroll,
    days,
    transport,
    adjNum,
    adjustmentMemo,
    grandTotal,
  } = params;

  const scale = 2; // Retina 2x 高解像度
  const padX = 28;
  const padTop = 26;
  const padBottom = 28;
  const titleBarHeight = 46;

  // 8列定義（日付 / 氏名 / 内容 / 支払形式 / 支払方法 / 支払い額 / 金額/回 / 給与）
  const columns = [
    { label: "日付", width: 108, align: "center" as const },
    { label: "氏名", width: 136, align: "center" as const },
    { label: "内容", width: 204, align: "center" as const },
    { label: "支払形式", width: 82, align: "center" as const },
    { label: "支払方法", width: 82, align: "center" as const },
    { label: "支払い額", width: 112, align: "right" as const },
    { label: "金額/回", width: 112, align: "right" as const },
    { label: `給与(${Math.round(commissionRate * 100)}%)`, width: 120, align: "right" as const },
  ];

  const tableWidth = columns.reduce((s, c) => s + c.width, 0); // 956px
  const headerHeight = 42;
  const rowHeight = 38;
  const bodyRowsCount = Math.max(rows.length, 1);
  const footerRowHeight = 38;
  const grandTotalHeight = 46;
  const hasAdj = adjNum !== 0;

  const tableHeight =
    headerHeight +
    bodyRowsCount * rowHeight +
    footerRowHeight * (hasAdj ? 3 : 2) +
    grandTotalHeight;

  const totalWidth = tableWidth + padX * 2;
  const totalHeight = padTop + titleBarHeight + tableHeight + padBottom;

  const canvas = document.createElement("canvas");
  canvas.width = totalWidth * scale;
  canvas.height = totalHeight * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvasの初期化に失敗しました");
  }

  ctx.scale(scale, scale);

  // 全体背景（白）
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, totalWidth, totalHeight);

  // タイトルバー
  const titleText = `${year}年${month}月 施術明細 ― ${staffName}`;
  ctx.font = `800 20px ${FONT_FAMILY}`;
  ctx.fillStyle = "#111827";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const titleY = padTop + 16;
  ctx.fillText(titleText, padX, titleY);

  const titleMeasured = ctx.measureText(titleText).width;
  const badgeText = `${rows.length}件 / ${days}日`;
  ctx.font = `700 13px ${FONT_FAMILY}`;
  const badgeTextW = ctx.measureText(badgeText).width;
  const badgeW = badgeTextW + 20;
  const badgeH = 24;
  const badgeX = padX + titleMeasured + 14;
  const badgeY = titleY - badgeH / 2;

  ctx.fillStyle = "#10b981";
  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 12);
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(badgeText, badgeX + badgeW / 2, titleY + 0.5);

  // テーブル開始位置
  const tableX = padX;
  const tableY = padTop + titleBarHeight;

  // 各列のX座標を事前計算
  const colX: number[] = [];
  let cursorX = tableX;
  for (const col of columns) {
    colX.push(cursorX);
    cursorX += col.width;
  }

  // 1. ヘッダー背景
  ctx.fillStyle = "#f3f4f6";
  ctx.fillRect(tableX, tableY, tableWidth, headerHeight);
  // 給与列ヘッダーのみ薄紫
  ctx.fillStyle = "#f5f3ff";
  ctx.fillRect(colX[7], tableY, columns[7].width, headerHeight);

  // ヘッダー縦罫線 & テキスト
  ctx.strokeStyle = "#d1d5db";
  ctx.lineWidth = 1;
  for (let i = 1; i < columns.length; i++) {
    ctx.beginPath();
    ctx.moveTo(colX[i], tableY);
    ctx.lineTo(colX[i], tableY + headerHeight);
    ctx.stroke();
  }

  ctx.font = `800 13px ${FONT_FAMILY}`;
  ctx.fillStyle = "#111827";
  ctx.textBaseline = "middle";
  columns.forEach((col, i) => {
    const cy = tableY + headerHeight / 2;
    if (col.align === "right") {
      ctx.textAlign = "right";
      ctx.fillText(col.label, colX[i] + col.width - 12, cy);
    } else {
      ctx.textAlign = "center";
      ctx.fillText(col.label, colX[i] + col.width / 2, cy);
    }
  });

  // ヘッダー下線（太線）
  ctx.strokeStyle = "#1f2937";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(tableX, tableY + headerHeight);
  ctx.lineTo(tableX + tableWidth, tableY + headerHeight);
  ctx.stroke();

  // 2. データ行
  let currentY = tableY + headerHeight;

  if (rows.length === 0) {
    ctx.font = `700 14px ${FONT_FAMILY}`;
    ctx.fillStyle = "#9ca3af";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("対象月の施術データはありません", tableX + tableWidth / 2, currentY + rowHeight / 2);
    currentY += rowHeight;
  } else {
    rows.forEach((row, idx) => {
      // 給与列の薄紫背景
      ctx.fillStyle = "#faf5ff";
      ctx.fillRect(colX[7], currentY, columns[7].width, rowHeight);

      // 縦罫線
      ctx.strokeStyle = "#d1d5db";
      ctx.lineWidth = 1;
      for (let i = 1; i < columns.length; i++) {
        ctx.beginPath();
        ctx.moveTo(colX[i], currentY);
        ctx.lineTo(colX[i], currentY + rowHeight);
        ctx.stroke();
      }

      // 行間横罫線
      if (idx > 0) {
        ctx.beginPath();
        ctx.moveTo(tableX, currentY);
        ctx.lineTo(tableX + tableWidth, currentY);
        ctx.stroke();
      }

      const cy = currentY + rowHeight / 2;
      const cellValues = [
        { text: row.dateLabel, font: `700 13px ${FONT_FAMILY}`, color: "#1f2937" },
        { text: row.customerName, font: `700 13px ${FONT_FAMILY}`, color: "#111827" },
        { text: row.content, font: `500 13px ${FONT_FAMILY}`, color: "#374151" },
        { text: row.paymentType, font: `500 13px ${FONT_FAMILY}`, color: "#374151" },
        { text: row.paymentMethod, font: `500 13px ${FONT_FAMILY}`, color: "#4b5563" },
        { text: `¥${row.totalAmount.toLocaleString()}`, font: `500 13px ${FONT_FAMILY}`, color: "#374151" },
        { text: `¥${row.perVisitAmount.toLocaleString()}`, font: `700 13px ${FONT_FAMILY}`, color: "#111827" },
        { text: `¥${row.rowPayroll.toLocaleString()}`, font: `800 13px ${FONT_FAMILY}`, color: "#111827" },
      ];

      cellValues.forEach((cell, i) => {
        const col = columns[i];
        ctx.font = cell.font;
        ctx.fillStyle = cell.color;
        ctx.textBaseline = "middle";
        const display = fitText(ctx, cell.text, col.width - 18);
        if (col.align === "right") {
          ctx.textAlign = "right";
          ctx.fillText(display, colX[i] + col.width - 12, cy);
        } else {
          ctx.textAlign = "center";
          ctx.fillText(display, colX[i] + col.width / 2, cy);
        }
      });

      currentY += rowHeight;
    });
  }

  // 3. フッター上線（太線）
  ctx.strokeStyle = "#1f2937";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(tableX, currentY);
  ctx.lineTo(tableX + tableWidth, currentY);
  ctx.stroke();

  const leftBlankWidth = colX[5] - tableX;

  const drawFooterSummaryRow = (label: string, midValue: string, rightValue: string) => {
    // 左5列の薄い背景
    ctx.fillStyle = "#fafafa";
    ctx.fillRect(tableX, currentY, leftBlankWidth, footerRowHeight);
    // 給与列の薄紫背景
    ctx.fillStyle = "#f5f3ff";
    ctx.fillRect(colX[7], currentY, columns[7].width, footerRowHeight);

    // 罫線（列5, 6, 7の左端＋下線）
    ctx.strokeStyle = "#d1d5db";
    ctx.lineWidth = 1;
    [5, 6, 7].forEach((ci) => {
      ctx.beginPath();
      ctx.moveTo(colX[ci], currentY);
      ctx.lineTo(colX[ci], currentY + footerRowHeight);
      ctx.stroke();
    });
    ctx.beginPath();
    ctx.moveTo(tableX, currentY + footerRowHeight);
    ctx.lineTo(tableX + tableWidth, currentY + footerRowHeight);
    ctx.stroke();

    const cy = currentY + footerRowHeight / 2;
    ctx.textBaseline = "middle";

    // ラベル（列5：左寄せ）
    ctx.font = `800 13px ${FONT_FAMILY}`;
    ctx.fillStyle = "#1f2937";
    ctx.textAlign = "left";
    ctx.fillText(fitText(ctx, label, columns[5].width - 18), colX[5] + 12, cy);

    // 中央値（列6：右寄せ）
    ctx.font = `800 13px ${FONT_FAMILY}`;
    ctx.fillStyle = "#111827";
    ctx.textAlign = "right";
    ctx.fillText(midValue, colX[6] + columns[6].width - 12, cy);

    // 金額（列7：右寄せ）
    ctx.font = `800 13px ${FONT_FAMILY}`;
    ctx.fillStyle = "#111827";
    ctx.textAlign = "right";
    ctx.fillText(rightValue, colX[7] + columns[7].width - 12, cy);

    currentY += footerRowHeight;
  };

  drawFooterSummaryRow(
    "合計",
    `¥${totalSales.toLocaleString()}`,
    `¥${totalRowPayroll.toLocaleString()}`
  );
  drawFooterSummaryRow("交通費", `${days}日`, `¥${transport.toLocaleString()}`);
  if (hasAdj) {
    const sign = adjNum > 0 ? "+" : "";
    drawFooterSummaryRow(
      adjustmentMemo || "調整・手当",
      "-",
      `${sign}¥${adjNum.toLocaleString()}`
    );
  }

  // 総支払額行
  // 左5列は薄グレー、列5〜7を濃紺（#0f172a）
  ctx.fillStyle = "#fafafa";
  ctx.fillRect(tableX, currentY, leftBlankWidth, grandTotalHeight);

  ctx.fillStyle = "#0f172a";
  ctx.fillRect(colX[5], currentY, tableX + tableWidth - colX[5], grandTotalHeight);

  // 濃紺エリアの縦区切り
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(colX[7], currentY);
  ctx.lineTo(colX[7], currentY + grandTotalHeight);
  ctx.stroke();

  const gcy = currentY + grandTotalHeight / 2;
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";

  ctx.font = `800 15px ${FONT_FAMILY}`;
  ctx.textAlign = "left";
  ctx.fillText("総支払額", colX[5] + 12, gcy);

  ctx.font = `900 18px ${FONT_FAMILY}`;
  ctx.textAlign = "right";
  ctx.fillText(`¥${grandTotal.toLocaleString()}`, colX[7] + columns[7].width - 12, gcy);

  // 外枠（2px 黒枠を最前面に描画）
  ctx.strokeStyle = "#1f2937";
  ctx.lineWidth = 2;
  ctx.strokeRect(tableX, tableY, tableWidth, tableHeight);

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("PNG画像の生成に失敗しました"));
    }, "image/png");
  });
}
