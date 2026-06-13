import type { EventLog, Item } from "../types";
import { getPaybackProgress } from "../utils/cpu";

export type AchievementDef = {
  id: string;
  title: string;
  desc: string;
};

export const ACHIEVEMENT_DEFS: AchievementDef[] = [
  { id: "first_item", title: "第一件入仓", desc: "至少登记过 1 件非心愿物品" },
  { id: "items_10", title: "十位管家", desc: "物品总数达到 10 件" },
  { id: "first_replenish", title: "补货达人", desc: "完成过至少 1 次补货" },
  { id: "first_dispose", title: "断舍离起步", desc: "归档过至少 1 件处置物品" },
  { id: "payback_full", title: "回本一刻", desc: "至少 1 件物品回本进度达到 100%" },
];

/** 当前数据下「应解锁」的成就 id（与历史已解锁合并后持久化） */
export function computeEligibleAchievementIds(items: Item[], events: EventLog[]): string[] {
  const ids: string[] = [];
  const stockLike = items.filter((i) => i.status !== "wish");
  if (stockLike.length >= 1) ids.push("first_item");
  if (items.length >= 10) ids.push("items_10");
  if (events.some((e) => e.event_type === "补货")) ids.push("first_replenish");
  if (items.some((i) => i.status === "disposed")) ids.push("first_dispose");
  if (items.some((i) => getPaybackProgress(i) >= 100)) ids.push("payback_full");
  return ids;
}
