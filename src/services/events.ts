import {
  addEvent,
  adjustItemUsageCount,
  consumeConsumableOnce,
  createBatch,
  createItem,
  getItemById,
  moveItem,
  openFirstStockBatch,
  replenishItem,
  updateItemDisposalClosure,
  updateItemStatus,
} from "../db/database";
import { ItemStatus } from "../types";
import { statusText } from "../state/status";
import { shouldAllowFractionByUnit } from "../utils/consumption";
import { getItemTypeCode } from "../utils/itemType";

export async function createItemWithEvent(input: {
  name: string;
  original_price: number;
  buy_date: string;
  is_durable: number;
  item_type?: number | null;
  status?: ItemStatus;
  expected_cpu?: number | null;
  category_id?: number | null;
  container_id?: number | null;
  image_path?: string | null;
  icon_emoji?: string | null;
  barcode?: string | null;
  pao_months?: number | null;
  residual_estimate?: number;
  quantity_total?: number | null;
  unit_label?: string | null;
  is_misc_bundle?: number;
  misc_tags?: string | null;
  disposal_recovery?: number | null;
  disposal_note?: string | null;
}) {
  const status: ItemStatus = input.status ?? "stock";

  if (status === "disposed") {
    const isMisc = (input.is_misc_bundle ?? 0) === 1;
    const rawType = Number(input.item_type);
    const inferredType: 0 | 1 | 2 =
      rawType === 0 || rawType === 1 || rawType === 2 ? rawType : input.is_durable ? 1 : 0;
    const effectiveDurable = inferredType === 0 ? 0 : 1;
    const itemId = await createItem({
      ...input,
      is_durable: effectiveDurable,
      item_type: inferredType,
      status: "disposed",
      usage_count: 0,
      opened_date: null,
      quantity_total: inferredType === 0 ? 0 : null,
      quantity_remaining: inferredType === 0 ? 0 : null,
      disposal_recovery: input.disposal_recovery ?? null,
      disposal_note: input.disposal_note ?? null,
    });
    if (isMisc) {
      let tagHint = "";
      try {
        const arr = JSON.parse(input.misc_tags ?? "[]") as unknown;
        if (Array.isArray(arr) && arr.length) tagHint = `（含 ${arr.length} 条清单标签）`;
      } catch {
        /* ignore */
      }
      await addEvent(itemId, "杂物堆", `已补录处置档案「${input.name}」${tagHint}。`);
      return itemId;
    }
    await addEvent(itemId, "补录处置", `已补登记处置档案「${input.name}」为已处置状态。`);
    return itemId;
  }

  const isWish = status === "wish";
  const isMisc = (input.is_misc_bundle ?? 0) === 1;
  const opened_date = !isWish && status === "using" ? new Date().toISOString() : null;
  const rawType = Number(input.item_type);
  const inferredType: 0 | 1 | 2 =
    rawType === 0 || rawType === 1 || rawType === 2 ? rawType : input.is_durable ? 1 : 0;
  const isConsumable = inferredType === 0;
  const isService = inferredType === 2;

  let quantityTotal: number | null = null;
  let quantityRemaining: number | null = null;
  if (isConsumable) {
    quantityTotal = isWish ? 0 : Math.max(1, Math.floor(Number(input.quantity_total ?? 1)));
    quantityRemaining = isWish ? 0 : quantityTotal;
  } else if (isService) {
    const days = Math.floor(Number(input.quantity_total ?? 0));
    quantityTotal = days > 0 ? days : null;
    quantityRemaining = null;
  }

  const itemId = await createItem({
    ...input,
    item_type: inferredType,
    is_durable: isConsumable ? 0 : 1,
    status,
    usage_count: 0,
    opened_date,
    quantity_total: quantityTotal,
    quantity_remaining: quantityRemaining,
    is_misc_bundle: isMisc ? 1 : 0,
    misc_tags: input.misc_tags ?? null,
  });
  if (isMisc && !isWish) {
    let tagHint = "";
    try {
      const arr = JSON.parse(input.misc_tags ?? "[]") as unknown;
      if (Array.isArray(arr) && arr.length) tagHint = `（含 ${arr.length} 条清单标签）`;
    } catch {
      /* ignore */
    }
    await addEvent(itemId, "杂物堆", `已打包记录「${input.name}」${tagHint}，总价计入资产，不参与精细批次与优先预警。`);
    return itemId;
  }
  if (isConsumable && !isWish) {
    await createBatch({
      item_id: itemId,
      container_id: input.container_id ?? null,
      quantity_total: quantityTotal ?? 1,
      quantity_remaining: quantityTotal ?? 1,
      buy_date: input.buy_date,
      opened_date: status === "using" ? opened_date : null,
      pao_months: input.pao_months ?? null,
      status: status === "using" ? "using" : "stock",
      unit_label: input.unit_label ?? null,
    });
  }
  if (isWish) {
    await addEvent(itemId, "心愿", `已将「${input.name}」记入心愿清单（尚未真实入仓）。`);
    return itemId;
  }
  if (status === "using") {
    await addEvent(
      itemId,
      "入仓",
      isService
        ? `服务「${input.name}」已开始使用。`
        : !isConsumable
          ? `新伙伴 ${input.name} 已开始使用。`
          : `新补货批次 ${input.name} 已入仓（${quantityTotal}${input.unit_label ?? "件"}）。`
    );
    if (!isService) {
      await addEvent(itemId, "开封", "已开封，开始计算使用周期与成本。");
    }
  } else {
    await addEvent(
      itemId,
      "入仓",
      isService
        ? `服务「${input.name}」已入仓。`
        : !isConsumable
          ? `新伙伴 ${input.name} 已入仓。`
          : `新补货批次 ${input.name} 已入仓（${quantityTotal}${input.unit_label ?? "件"}）。`
    );
  }
  return itemId;
}

export async function openItem(itemId: number) {
  const item = await getItemById(itemId);
  if (!item) return;
  if (item.is_durable) {
    const openedDate = new Date().toISOString();
    await updateItemStatus(itemId, "using", openedDate);
  } else {
    await openFirstStockBatch(itemId);
  }
  await addEvent(itemId, "开封", "已开封，开始计算使用周期与成本。");
}

export async function undoServiceUse(itemId: number, amount = 1) {
  const item = await getItemById(itemId);
  if (!item) return;
  if (getItemTypeCode(item) !== 2) return;
  const dec = Math.max(1, Math.floor(Number(amount) || 1));
  const cur = Math.floor(Number(item.usage_count) || 0);
  if (cur <= 0) return;
  const applied = Math.min(dec, cur);
  await adjustItemUsageCount(itemId, -applied);
  const after = await getItemById(itemId);
  const n = Math.floor(Number(after?.usage_count ?? 0));
  await addEvent(itemId, "撤销使用", `已撤销 ${applied} 次服务记录（当前累计 ${n} 次）。`);
}

export async function useItem(itemId: number, amount?: number) {
  const item = await getItemById(itemId);
  if (!item) return;
  const rawAmount = Number(amount);
  const safeRaw = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : 1;
  const consumeAmount = shouldAllowFractionByUnit(item.unit_label)
    ? Math.round(safeRaw * 1000) / 1000
    : Math.floor(safeRaw);
  const result = await consumeConsumableOnce(itemId, consumeAmount);
  const typeCode = getItemTypeCode(item);
  if (typeCode === 2) {
    const after = await getItemById(itemId);
    const n = Math.floor(Number(after?.usage_count ?? 0));
    await addEvent(itemId, "记录使用", `已记录 ${consumeAmount} 次（累计 ${n} 次）。`);
  } else if (item.is_durable) {
    await addEvent(itemId, "记录使用", "已记录一次使用，成本正在下降。");
  } else {
    await addEvent(itemId, "记录使用", `已记录本次消耗 ${consumeAmount}${item.unit_label ?? "件"}。`);
  }
  if (!item.is_durable && result.exhausted) {
    await addEvent(itemId, "耗尽", "当前批次已耗尽，建议及时补货。");
  }
}

export async function changeItemStatus(itemId: number, status: ItemStatus) {
  const item = await getItemById(itemId);
  if (!item) return;
  const wasWish = item.status === "wish";
  await updateItemStatus(itemId, status);
  if (wasWish && status !== "wish") {
    await addEvent(itemId, "心愿达成", `已从心愿清单转为「${statusText[status]}」，纳入库存管理。`);
  } else {
    await addEvent(itemId, "状态变更", `状态已变更为：${statusText[status]}`);
  }
}

/** 标记已处置并写入闭环字段（回血/备注），时间线含状态变更 + 可选「处置闭环」摘要 */
export async function disposeItemWithClosure(itemId: number, recovery: number | null, note: string | null) {
  await changeItemStatus(itemId, "disposed");
  await updateItemDisposalClosure(itemId, recovery, note);
  const bits: string[] = [];
  if (recovery != null && Number.isFinite(recovery) && recovery > 0) {
    bits.push(`回血 ¥${recovery.toFixed(2)}`);
  }
  if (note?.trim()) bits.push(note.trim());
  if (bits.length) {
    await addEvent(itemId, "处置闭环", bits.join(" · "));
  }
}

export async function relocateItem(itemId: number, containerId: number | null) {
  await moveItem(itemId, containerId);
  await addEvent(itemId, "移动", "物品位置已更新。");
}

export async function replenishItemWithEvent(
  itemId: number,
  amount: number,
  purchaseCost?: number | null,
  options?: { buyDate?: string }
) {
  const item = await getItemById(itemId);
  if (!item || item.is_durable) return;
  if (item.status === "disposed") return;
  const safeAmount = Math.max(1, Math.floor(amount));
  const cost = Number(purchaseCost ?? 0);
  const safeCost = Number.isFinite(cost) && cost > 0 ? cost : 0;
  await replenishItem(itemId, safeAmount, safeCost, options);
  await addEvent(
    itemId,
    "补货",
    safeCost > 0
      ? `已补货 +${safeAmount}${item.unit_label ?? "件"}（本次 ¥${safeCost.toFixed(2)}）。`
      : `已补货 +${safeAmount}${item.unit_label ?? "件"}。`
  );
}
