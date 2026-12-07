import { sendPushToOwner } from "@/lib/push";
import { createAdminClient } from "@/utils/supabase/server";

export interface LineLogMeta {
  customerId?: string | null;
  senderName?: string | null;
  senderStaffId?: string | null;
  skipLog?: boolean;
}

/**
 * 店舗・システムからお客様へ送信したLINEメッセージを line_messages テーブルへ自動記録する
 */
export async function logOutgoingLineMessage(params: {
  lineUserId: string;
  customerId?: string | null;
  messageType: "text" | "image" | "flex" | "other";
  content: string;
  mediaUrl?: string | null;
  senderName?: string | null;
  senderStaffId?: string | null;
}) {
  try {
    const supabase = createAdminClient();
    let customerId = params.customerId ?? null;

    if (!customerId) {
      const { data: customer } = await supabase
        .from("customers")
        .select("id")
        .eq("line_user_id", params.lineUserId)
        .maybeSingle();
      customerId = customer?.id || null;
    }

    const { data: inserted, error } = await supabase
      .from("line_messages")
      .insert({
        line_user_id: params.lineUserId,
        customer_id: customerId,
        direction: "outgoing",
        message_type: params.messageType,
        content: params.content,
        media_url: params.mediaUrl || null,
        sender_name: params.senderName || "自動送信",
        sender_staff_id: params.senderStaffId || null,
        is_read: true,
      })
      .select()
      .maybeSingle();

    if (error) {
      console.warn("[line_messages] Failed to log outgoing message:", error.message);
      return null;
    }
    return inserted;
  } catch (err) {
    console.warn("[line_messages] logOutgoingLineMessage error:", err);
    return null;
  }
}

export async function sendLineMessage(
  to: string,
  text: string,
  skipBcc: boolean = false,
  logMeta?: LineLogMeta
) {
  const channelAccessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  const adminId = process.env.OWNER_LINE_USER_ID || process.env.ADMIN_LINE_USER_ID;
  
  if (!channelAccessToken) {
    throw new Error('LINE_CHANNEL_ACCESS_TOKEN is not set');
  }

  // 1. 本来の送信先へメッセージを送る
  const response = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${channelAccessToken}`
    },
    body: JSON.stringify({
      to,
      messages: [
        {
          type: 'text',
          text
        }
      ]
    })
  });
  
  if (!response.ok) {
    const error = await response.json();
    throw new Error(`LINE API error: ${JSON.stringify(error)}`);
  }

  // 1.5. LINEトーク履歴へ自動保存
  if (!logMeta?.skipLog) {
    await logOutgoingLineMessage({
      lineUserId: to,
      customerId: logMeta?.customerId,
      messageType: "text",
      content: text,
      senderName: logMeta?.senderName,
      senderStaffId: logMeta?.senderStaffId,
    });
  }

  // 2. オーナー（守屋様）への送信控えは Web プッシュ通知で送信（LINE通数節約）
  if (!skipBcc && to !== adminId) {
    try {
      const preview = text.replace(/\s+/g, ' ').slice(0, 90);
      const senderPrefix = logMeta?.senderName ? `（${logMeta.senderName}）` : "";
      await sendPushToOwner({
        title: `LINE送信控え${senderPrefix}`,
        body: preview,
        url: logMeta?.customerId ? `/customers/${logMeta.customerId}#line-chat` : "/messages",
        tag: "shine-line-bcc",
      });
    } catch (err) {
      console.error('Failed to send BCC push to owner:', err);
    }
  }
  
  return await response.json();
}

/**
 * LINE画像メッセージ送信（任意でテキスト添え文も同時送信）
 */
export async function sendLineImageMessage(
  to: string,
  imageUrl: string,
  captionText?: string,
  skipBcc: boolean = false,
  logMeta?: LineLogMeta
) {
  const channelAccessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  const adminId = process.env.OWNER_LINE_USER_ID || process.env.ADMIN_LINE_USER_ID;

  if (!channelAccessToken) {
    throw new Error('LINE_CHANNEL_ACCESS_TOKEN is not set');
  }

  const messages: Array<Record<string, string>> = [];
  if (captionText && captionText.trim()) {
    messages.push({
      type: 'text',
      text: captionText,
    });
  }
  messages.push({
    type: 'image',
    originalContentUrl: imageUrl,
    previewImageUrl: imageUrl,
  });

  const response = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${channelAccessToken}`,
    },
    body: JSON.stringify({
      to,
      messages,
    }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`LINE API error: ${JSON.stringify(error)}`);
  }

  // LINEトーク履歴へ自動保存
  if (!logMeta?.skipLog) {
    if (captionText && captionText.trim()) {
      await logOutgoingLineMessage({
        lineUserId: to,
        customerId: logMeta?.customerId,
        messageType: "text",
        content: captionText,
        senderName: logMeta?.senderName,
        senderStaffId: logMeta?.senderStaffId,
      });
    }
    await logOutgoingLineMessage({
      lineUserId: to,
      customerId: logMeta?.customerId,
      messageType: "image",
      content: "[画像]",
      mediaUrl: imageUrl,
      senderName: logMeta?.senderName,
      senderStaffId: logMeta?.senderStaffId,
    });
  }

  // オーナー（守屋様）への送信控えは Web プッシュ通知で送信
  if (!skipBcc && to !== adminId) {
    try {
      const senderPrefix = logMeta?.senderName ? `（${logMeta.senderName}）` : "";
      await sendPushToOwner({
        title: `LINE画像送信控え${senderPrefix}`,
        body: captionText ? captionText.replace(/\s+/g, ' ').slice(0, 90) : "画像を送信しました",
        url: logMeta?.customerId ? `/customers/${logMeta.customerId}#line-chat` : "/messages",
        tag: "shine-line-img-bcc",
      });
    } catch (err) {
      console.error('Failed to send image BCC push to owner:', err);
    }
  }

  return await response.json();
}

/**
 * 管理者（オーナー）への通知用関数（Webプッシュ通知へ切替済み）
 */
export async function sendAdminNotification(text: string, url: string = "/") {
  try {
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    const firstLine = lines[0] || "SHINE管理 通知";
    const title = firstLine.replace(/^【|】$/g, "");
    const body = lines.slice(1).join(" / ") || firstLine;
    await sendPushToOwner({
      title,
      body: body.slice(0, 140),
      url,
      tag: `shine-admin-${Date.now()}`,
    });
  } catch (err) {
    console.error('Failed to send admin push notification:', err);
  }
}

/**
 * LINE Push API へ任意の messages 配列を送信する低レベルヘルパー
 */
export async function pushLineMessages(to: string, messages: Array<Record<string, any>>) {
  const channelAccessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (!channelAccessToken) {
    throw new Error('LINE_CHANNEL_ACCESS_TOKEN is not set');
  }

  const response = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${channelAccessToken}`,
    },
    body: JSON.stringify({
      to,
      messages,
    }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(`LINE API error: ${JSON.stringify(error)}`);
  }

  return await response.json();
}

/**
 * スタッフへ「施術明細の確認依頼」を Flex カード（＋任意で明細画像）で送信
 */
export async function sendStaffApprovalRequestLine(params: {
  to: string;
  staffName: string;
  year: number;
  month: number;
  grandTotal: number;
  workDays: number;
  approvalUrl: string;
  statementImageUrl?: string | null;
}) {
  const { to, staffName, year, month, grandTotal, workDays, approvalUrl, statementImageUrl } = params;
  const adminId = process.env.OWNER_LINE_USER_ID || process.env.ADMIN_LINE_USER_ID;

  const flexBubble = {
    type: 'bubble',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#6D28D9',
      paddingAll: '14px',
      contents: [
        {
          type: 'text',
          text: `${year}年${month}月 施術明細の確認依頼`,
          color: '#FFFFFF',
          weight: 'bold',
          size: 'md',
        },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'md',
      contents: [
        {
          type: 'text',
          text: `${staffName}様、今月もお疲れ様でした！`,
          weight: 'bold',
          size: 'sm',
          color: '#111827',
          wrap: true,
        },
        {
          type: 'text',
          text: '施術明細が確定しました。アプリから内容をご確認のうえ、問題なければ承認ボタンを押してください（自動で請求書が発行されます）。',
          size: 'xs',
          color: '#4B5563',
          wrap: true,
        },
        {
          type: 'separator',
          margin: 'sm',
        },
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            { type: 'text', text: '対象月', size: 'xs', color: '#6B7280', flex: 2 },
            { type: 'text', text: `${year}年${month}月（${workDays}日）`, size: 'xs', color: '#111827', weight: 'bold', align: 'end', flex: 3 },
          ],
        },
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            { type: 'text', text: '総支払額', size: 'sm', color: '#111827', weight: 'bold', flex: 2 },
            { type: 'text', text: `¥${grandTotal.toLocaleString()}`, size: 'lg', color: '#6D28D9', weight: 'bold', align: 'end', flex: 3 },
          ],
        },
      ],
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: '#06C755',
          action: {
            type: 'uri',
            label: '明細を確認・承認する',
            uri: approvalUrl,
          },
        },
      ],
    },
  };

  const messages: Array<Record<string, any>> = [
    {
      type: 'flex',
      altText: `【${year}年${month}月 施術明細】ご確認・承認のお願い（総支払額 ¥${grandTotal.toLocaleString()}）`,
      contents: flexBubble,
    },
  ];

  if (statementImageUrl && statementImageUrl.startsWith('https://')) {
    messages.push({
      type: 'image',
      originalContentUrl: statementImageUrl,
      previewImageUrl: statementImageUrl,
    });
  }

  await pushLineMessages(to, messages);

  // オーナーへ控え通知
  if (adminId && to !== adminId) {
    try {
      await sendLineMessage(
        adminId,
        `【確認依頼 送信完了】\n${staffName}様へ ${year}年${month}月分の施術明細（総支払額 ¥${grandTotal.toLocaleString()}）の確認依頼を送信しました。`,
        true
      );
    } catch (err) {
      console.error('Failed to send approval request BCC to admin:', err);
    }
  }
}

/**
 * スタッフが承認完了した際、オーナー（守屋様）宛に請求書PDFリンク付きカード＋請求書画像を送信
 */
export async function sendInvoiceApprovedToOwnerLine(params: {
  staffName: string;
  year: number;
  month: number;
  invoiceNumber: string;
  grandTotal: number;
  pdfUrl: string;
  imageUrl?: string | null;
  dashboardUrl: string;
  bankSummary?: string;
}) {
  const adminId = process.env.OWNER_LINE_USER_ID || process.env.ADMIN_LINE_USER_ID;
  if (!adminId) {
    throw new Error('OWNER_LINE_USER_ID is not set');
  }

  const {
    staffName,
    year,
    month,
    invoiceNumber,
    grandTotal,
    pdfUrl,
    imageUrl,
    dashboardUrl,
    bankSummary,
  } = params;

  const bodyContents: Array<Record<string, any>> = [
    {
      type: 'text',
      text: `${staffName}様が ${year}年${month}月分の施術明細を承認し、請求書を発行しました。`,
      size: 'xs',
      color: '#374151',
      wrap: true,
    },
    { type: 'separator', margin: 'sm' },
    {
      type: 'box',
      layout: 'horizontal',
      contents: [
        { type: 'text', text: '請求書番号', size: 'xs', color: '#6B7280', flex: 2 },
        { type: 'text', text: invoiceNumber, size: 'xs', color: '#111827', weight: 'bold', align: 'end', flex: 3 },
      ],
    },
    {
      type: 'box',
      layout: 'horizontal',
      contents: [
        { type: 'text', text: 'ご請求額', size: 'sm', color: '#111827', weight: 'bold', flex: 2 },
        { type: 'text', text: `¥${grandTotal.toLocaleString()}`, size: 'lg', color: '#059669', weight: 'bold', align: 'end', flex: 3 },
      ],
    },
  ];

  if (bankSummary) {
    bodyContents.push({
      type: 'box',
      layout: 'vertical',
      margin: 'sm',
      backgroundColor: '#F8FAFC',
      paddingAll: '8px',
      cornerRadius: '6px',
      contents: [
        { type: 'text', text: '振込先', size: 'xxs', color: '#64748B', weight: 'bold' },
        { type: 'text', text: bankSummary, size: 'xs', color: '#0F172A', wrap: true, margin: 'xs' },
      ],
    });
  }

  const flexBubble = {
    type: 'bubble',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#059669',
      paddingAll: '14px',
      contents: [
        {
          type: 'text',
          text: `請求書が届きました（${staffName}）`,
          color: '#FFFFFF',
          weight: 'bold',
          size: 'md',
        },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      contents: bodyContents,
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: '#0F172A',
          action: {
            type: 'uri',
            label: '請求書PDFを開く・保存',
            uri: pdfUrl,
          },
        },
        {
          type: 'button',
          style: 'secondary',
          height: 'sm',
          action: {
            type: 'uri',
            label: 'ダッシュボードで確認',
            uri: dashboardUrl,
          },
        },
      ],
    },
  };

  const messages: Array<Record<string, any>> = [
    {
      type: 'flex',
      altText: `【請求書到着】${staffName}様 ${year}年${month}月分（¥${grandTotal.toLocaleString()}）PDF: ${pdfUrl}`,
      contents: flexBubble,
    },
  ];

  if (imageUrl && imageUrl.startsWith('https://')) {
    messages.push({
      type: 'image',
      originalContentUrl: imageUrl,
      previewImageUrl: imageUrl,
    });
  }

  await pushLineMessages(adminId, messages);
}

/**
 * お客様へ「領収証（PDF）」を Flex カード＋プレビュー画像で送信（オーナーへ控えも送信）
 */
export async function sendReceiptToCustomerLine(params: {
  to: string;
  recipientName: string;
  receiptNumber: string;
  issueDateLabel: string;
  amount: number;
  proviso: string;
  pdfUrl: string;
  imageUrl?: string | null;
}) {
  const {
    to,
    recipientName,
    receiptNumber,
    issueDateLabel,
    amount,
    proviso,
    pdfUrl,
    imageUrl,
  } = params;
  const adminId = process.env.OWNER_LINE_USER_ID || process.env.ADMIN_LINE_USER_ID;

  const flexBubble = {
    type: 'bubble',
    header: {
      type: 'box',
      layout: 'vertical',
      backgroundColor: '#144257',
      paddingAll: '14px',
      contents: [
        {
          type: 'text',
          text: 'SHINE 領収証のご案内',
          color: '#FFFFFF',
          weight: 'bold',
          size: 'md',
        },
      ],
    },
    body: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      contents: [
        {
          type: 'text',
          text: `${recipientName}様、本日はご来店ありがとうございました。領収証（PDF）を発行いたしました。`,
          size: 'xs',
          color: '#334155',
          wrap: true,
        },
        { type: 'separator', margin: 'sm' },
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            { type: 'text', text: '発行日', size: 'xs', color: '#64748B', flex: 2 },
            { type: 'text', text: issueDateLabel, size: 'xs', color: '#0F172A', weight: 'bold', align: 'end', flex: 3 },
          ],
        },
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            { type: 'text', text: '但し書き', size: 'xs', color: '#64748B', flex: 2 },
            { type: 'text', text: proviso, size: 'xs', color: '#0F172A', weight: 'bold', align: 'end', flex: 3, wrap: true },
          ],
        },
        {
          type: 'box',
          layout: 'horizontal',
          contents: [
            { type: 'text', text: '領収金額', size: 'sm', color: '#0F172A', weight: 'bold', flex: 2 },
            { type: 'text', text: `¥${amount.toLocaleString()} (税込)`, size: 'md', color: '#144257', weight: 'bold', align: 'end', flex: 3 },
          ],
        },
      ],
    },
    footer: {
      type: 'box',
      layout: 'vertical',
      spacing: 'sm',
      contents: [
        {
          type: 'button',
          style: 'primary',
          color: '#144257',
          action: {
            type: 'uri',
            label: '領収証PDFを開く・保存',
            uri: pdfUrl,
          },
        },
      ],
    },
  };

  const messages: Array<Record<string, any>> = [
    {
      type: 'flex',
      altText: `【脱毛サロンSHINE 領収証】¥${amount.toLocaleString()}（${proviso}）PDF: ${pdfUrl}`,
      contents: flexBubble,
    },
  ];

  if (imageUrl && imageUrl.startsWith('https://')) {
    messages.push({
      type: 'image',
      originalContentUrl: imageUrl,
      previewImageUrl: imageUrl,
    });
  }

  await pushLineMessages(to, messages);

  // LINEトーク履歴へ領収証送信を記録
  await logOutgoingLineMessage({
    lineUserId: to,
    messageType: "flex",
    content: `【領収証PDFを発行しました】\n金額：¥${amount.toLocaleString()}（税込）\n但し書き：${proviso}\nNo.${receiptNumber}`,
    mediaUrl: pdfUrl,
    senderName: "領収証発行",
  });

  // オーナーへの領収証送信控えは Web プッシュ通知で送信
  if (to !== adminId) {
    try {
      await sendPushToOwner({
        title: `領収証PDF 送信控え（${recipientName}様）`,
        body: `¥${amount.toLocaleString()}（税込） / ${proviso} / No.${receiptNumber}`,
        url: pdfUrl,
        tag: `shine-receipt-bcc-${receiptNumber}`,
      });
    } catch (err) {
      console.error('Failed to send receipt BCC push to owner:', err);
    }
  }
}
