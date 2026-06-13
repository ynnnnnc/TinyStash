import type { Item, ItemStatus } from "../types";

export const statusText: Record<ItemStatus, string> = {
  stock: "在库备用",
  using: "正在使用",
  wish: "心愿清单",
  disposed: "已处置",
  idle: "闲置",
};

export function getStatusText(status: ItemStatus) {
  return statusText[status];
}

/** 易耗品库存耗尽但未标记处置 */
export function isConsumableDepleted(item: Pick<Item, "is_durable" | "quantity_remaining" | "status">): boolean {
  return item.is_durable === 0 && item.status !== "disposed" && (item.quantity_remaining ?? 0) <= 0;
}

/** 列表/详情展示用：耗尽时显示「待补货」，避免与「已处置」混淆 */
export function getItemStatusLabel(item: Pick<Item, "status" | "is_durable" | "quantity_remaining">): string {
  if (isConsumableDepleted(item)) return "待补货";
  return getStatusText(item.status);
}

