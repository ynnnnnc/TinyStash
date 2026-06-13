import { Item } from "../types";
import { getItemTypeCode } from "./itemType";

function safeDaysSince(dateIso: string) {
  const start = new Date(dateIso).getTime();
  const now = Date.now();
  const diff = Math.max(1, Math.floor((now - start) / (1000 * 60 * 60 * 24)));
  return diff;
}

export function getItemCpu(item: Item) {
  const type = getItemTypeCode(item);
  if (type === 1) {
    const days = safeDaysSince(item.buy_date);
    const usable = Math.max(0, item.original_price - item.residual_estimate);
    return usable / days;
  }

  if (type === 2) {
    // 服务：按“总价 / 已记录使用次数”计算单次成本（不引入批次/库存量）
    if (item.usage_count > 0) return item.original_price / item.usage_count;
    return 0;
  }

  // 消耗品按“总价 / 总量”算单位成本，避免首次记录出现夸大值。
  const total = item.quantity_total ?? 0;
  if (total > 0) return item.original_price / total;
  if (item.usage_count > 0) return item.original_price / item.usage_count;
  return 0;
}

/** 服务类：总价 ÷ 权益有效天数 → 每日最低平摊（与是否已按次使用无关）。无有效天数时返回 null。 */
export function getServiceDailyFloor(item: Item): number | null {
  if (getItemTypeCode(item) !== 2) return null;
  const days = Math.floor(Number(item.quantity_total ?? 0));
  if (!Number.isFinite(days) || days <= 0) return null;
  return item.original_price / days;
}

export function getPaybackProgress(item: Item) {
  const cpu = getItemCpu(item);
  if (!item.expected_cpu || item.expected_cpu <= 0) {
    return 0;
  }
  return Math.min(100, Math.round((item.expected_cpu / Math.max(cpu, 0.01)) * 100));
}
