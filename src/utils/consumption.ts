const FRACTIONAL_UNIT_KEYWORDS = ["g", "kg", "ml", "l", "克", "千克", "毫升", "升"];

export function shouldAllowFractionByUnit(unitLabel?: string | null) {
  const unit = (unitLabel ?? "").trim().toLowerCase();
  if (!unit) return false;
  return FRACTIONAL_UNIT_KEYWORDS.some((k) => unit.includes(k));
}

export function parseConsumeAmount(raw: string, unitLabel?: string | null) {
  const value = Number((raw ?? "").trim());
  if (!Number.isFinite(value) || value <= 0) {
    return { ok: false as const, error: "请输入大于 0 的数字。" };
  }
  if (!shouldAllowFractionByUnit(unitLabel) && !Number.isInteger(value)) {
    return { ok: false as const, error: `当前单位为“${unitLabel ?? "件"}”，请填写整数。` };
  }
  const normalized = shouldAllowFractionByUnit(unitLabel)
    ? Math.round(value * 1000) / 1000
    : Math.floor(value);
  return { ok: true as const, value: normalized };
}
