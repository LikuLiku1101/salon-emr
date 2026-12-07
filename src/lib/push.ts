import * as webpush from "web-push";
import { createAdminClient } from "@/utils/supabase/server";

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

let vapidConfigured = false;

function ensureVapidConfigured(): boolean {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || "mailto:admin@menzu-datsumou.com";

  if (!publicKey || !privateKey) {
    console.warn("[web-push] VAPID keys are not configured.");
    return false;
  }

  if (!vapidConfigured) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
  }
  return true;
}

/**
 * 指定スタッフIDリストに登録されている全端末へWebプッシュ通知を送信
 */
export async function sendPushToStaffIds(staffIds: string[], payload: PushPayload) {
  if (!staffIds.length) return { sent: 0, failed: 0 };
  if (!ensureVapidConfigured()) return { sent: 0, failed: 0 };

  const supabase = createAdminClient();
  const { data: subs, error } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .in("staff_id", staffIds);

  if (error) {
    console.error("[web-push] Failed to fetch subscriptions:", error.message);
    return { sent: 0, failed: 0 };
  }

  if (!subs || subs.length === 0) {
    return { sent: 0, failed: 0 };
  }

  const message = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.url || "/",
    tag: payload.tag || `shine-${Date.now()}`,
  });

  let sent = 0;
  let failed = 0;
  const expiredIds: string[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: {
              p256dh: sub.p256dh,
              auth: sub.auth,
            },
          },
          message
        );
        sent += 1;
      } catch (err: any) {
        failed += 1;
        const statusCode = err?.statusCode;
        // 404 / 410 はブラウザ側で購読が解除・失効した端末なので自動削除
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.push(sub.id);
        } else {
          console.error("[web-push] sendNotification failed:", statusCode, err?.message);
        }
      }
    })
  );

  if (expiredIds.length > 0) {
    await supabase.from("push_subscriptions").delete().in("id", expiredIds);
  }

  return { sent, failed };
}

/**
 * 指定スタッフID（1名）へプッシュ通知を送信
 */
export async function sendPushToStaff(staffId: string, payload: PushPayload) {
  if (!staffId) return { sent: 0, failed: 0 };
  return await sendPushToStaffIds([staffId], payload);
}

/**
 * オーナー（守屋）へプッシュ通知を送信
 */
export async function sendPushToOwner(payload: PushPayload) {
  try {
    const supabase = createAdminClient();
    const { data: owners, error } = await supabase
      .from("staff")
      .select("id")
      .ilike("name", "%守屋%");

    if (error || !owners || owners.length === 0) {
      console.warn("[web-push] Owner staff record not found.");
      return { sent: 0, failed: 0 };
    }

    return await sendPushToStaffIds(
      owners.map((o) => o.id),
      payload
    );
  } catch (err) {
    console.error("[web-push] sendPushToOwner error:", err);
    return { sent: 0, failed: 0 };
  }
}
