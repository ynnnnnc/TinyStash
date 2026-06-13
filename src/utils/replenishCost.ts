export function suggestUnitPrice(item: { original_price: number; quantity_total?: number | null }): number {
  const total = item.quantity_total ?? 0;
  if (total <= 0 || item.original_price <= 0) return 0;
  return item.original_price / total;
}

export type ReplenishInputResult =
  | { ok: true; amount: number; finalCost: number | null }
  | { ok: false; error: string };

export function parseReplenishSubmit(input: {
  amountRaw: string;
  unitPriceRaw: string;
  costRaw: string;
  unitLabel?: string | null;
}): ReplenishInputResult {
  const amount = Math.floor(Number(input.amountRaw.trim()));
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: `请输入大于 0 的整数（单位：${input.unitLabel ?? "件"}）。` };
  }
  const unitRaw = input.unitPriceRaw.trim();
  const unit = unitRaw ? Number(unitRaw) : 0;
  if (unitRaw && (!Number.isFinite(unit) || unit < 0)) {
    return { ok: false, error: "单价请输入有效数字（可留空）。" };
  }
  const costRaw = input.costRaw.trim();
  const cost = costRaw ? Number(costRaw) : 0;
  if (costRaw && (!Number.isFinite(cost) || cost < 0)) {
    return { ok: false, error: "补货金额请输入有效数字（可留空）。" };
  }
  const finalCost = costRaw ? cost : unitRaw && unit > 0 ? Math.round(unit * amount * 100) / 100 : null;
  return { ok: true, amount, finalCost };
}

export function autoCalcReplenishCost(amountRaw: string, unitPriceRaw: string): string | null {
  const amount = Math.floor(Number(amountRaw.trim()));
  const unit = Number(unitPriceRaw.trim());
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (!Number.isFinite(unit) || unit <= 0) return null;
  return (Math.round(unit * amount * 100) / 100).toFixed(2);
}
