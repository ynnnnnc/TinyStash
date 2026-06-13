import * as Notifications from "expo-notifications";
import { Item } from "../../types";
import { getItemTypeCode } from "../../utils/itemType";

function addMonths(dateIso: string, months: number) {
  const d = new Date(dateIso);
  if (Number.isNaN(d.getTime())) return null;
  d.setMonth(d.getMonth() + months);
  return d;
}

function daysFloorSince(dateIso: string): number {
  const t = new Date(dateIso).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.floor((Date.now() - t) / 86400000);
}

function nextLocalNineAM(): Date {
  const d = new Date();
  d.setHours(9, 0, 0, 0);
  if (d.getTime() <= Date.now()) {
    d.setDate(d.getDate() + 1);
  }
  return d;
}

/** 重建本地通知：PAO 到期 + 次日 9:00 的低库存/吃灰汇总（阈值来自 APP_KV）。 */
export async function scheduleExpiryNotifications(items: Item[]) {
  const perm = await Notifications.getPermissionsAsync();
  if (!perm.granted) {
    const req = await Notifications.requestPermissionsAsync();
    if (!req.granted) {
      throw new Error("Notification permission not granted");
    }
  }

  // MVP：为了避免重复，先取消全部已计划提醒，再按数据库重建。
  await Notifications.cancelAllScheduledNotificationsAsync();

  const now = Date.now();
  const scheduleable = items.filter((i) => i.opened_date && i.pao_months && i.status === "using");

  for (const item of scheduleable) {
    const target = addMonths(item.opened_date as string, item.pao_months as number);
    if (!target) continue;
    if (target.getTime() < now) continue;

    await Notifications.scheduleNotificationAsync({
      content: {
        title: "到期提醒",
        body: `${item.name}：已到达保质/开封到期时间。`,
        data: { itemId: item.id },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: target,
      },
    });
  }

  const db = await import("../../db/database");
  const lowThresh = await db.getLowStockThreshold();
  const dustDays = await db.getDustDays();

  const lowStock: Item[] = [];
  if (lowThresh > 0) {
    for (const i of items) {
      if (getItemTypeCode(i as any) !== 0) continue;
      if (i.status !== "using") continue;
      const rem = i.quantity_remaining ?? 0;
      if (rem > 0 && rem <= lowThresh) lowStock.push(i);
    }
  }

  const dust: Item[] = [];
  if (dustDays > 0) {
    for (const i of items) {
      if (getItemTypeCode(i as any) !== 1) continue;
      if (i.status !== "using") continue;
      if (!i.opened_date) continue;
      if ((i.usage_count ?? 0) > 0) continue;
      if (daysFloorSince(i.opened_date) < dustDays) continue;
      dust.push(i);
    }
  }

  if (lowStock.length === 0 && dust.length === 0) return;

  const parts: string[] = [];
  if (lowStock.length) parts.push(`低库存 ${lowStock.length} 件`);
  if (dust.length) parts.push(`吃灰关注 ${dust.length} 件`);
  const body = `${parts.join("，")}，请打开 TingStash 查看。`;

  await Notifications.scheduleNotificationAsync({
    content: {
      title: "库存与使用提醒",
      body,
      data: { kind: "digest" as const },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: nextLocalNineAM(),
    },
  });
}

