import {
  addEvent,
  addServiceUsageRecord,
  adjustItemUsageCount,
  consumeConsumableOnce,
  createBatch,
  createItem,
  deleteServiceUsageRecord,
  getItemById,
  getServiceUsageRecords,
  moveItem,
  openFirstStockBatch,
  replenishItem,
  updateItemDisposalClosure,
  updateItemStatus,
  updateItem,
} from "../db/database";
import { ItemStatus } from "../types";
import { statusText } from "../state/status";
import { shouldAllowFractionByUnit } from "../utils/consumption";
import { getItemTypeCode } from "../utils/itemType";
import { withExclusiveTransaction } from "../data/local/connection";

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
  return withExclusiveTransaction(async (database) => {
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
    }, database);
    if (isMisc) {
      let tagHint = "";
      try {
        const arr = JSON.parse(input.misc_tags ?? "[]") as unknown;
        if (Array.isArray(arr) && arr.length) tagHint = `（含 ${arr.length} 条清单标签）`;
      } catch {
        /* ignore */
      }
      await addEvent(itemId, "杂物堆", `已补录处置档案「${input.name}」${tagHint}。`, database);
      return itemId;
    }
    await addEvent(itemId, "补录处置", `已补登记处置档案「${input.name}」为已处置状态。`, database);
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
  }, database);
  if (isMisc && !isWish) {
    let tagHint = "";
    try {
      const arr = JSON.parse(input.misc_tags ?? "[]") as unknown;
      if (Array.isArray(arr) && arr.length) tagHint = `（含 ${arr.length} 条清单标签）`;
    } catch {
      /* ignore */
    }
    await addEvent(itemId, "杂物堆", `已打包记录「${input.name}」${tagHint}，总价计入资产，不参与精细批次与优先预警。`, database);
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
    }, database);
  }
  if (isWish) {
    await addEvent(itemId, "心愿", `已将「${input.name}」记入心愿清单（尚未真实入仓）。`, database);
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
          : `新补货批次 ${input.name} 已入仓（${quantityTotal}${input.unit_label ?? "件"}）。`,
      database
    );
    if (!isService) {
      await addEvent(itemId, "开封", "已开封，开始计算使用周期与成本。", database);
    }
  } else {
    await addEvent(
      itemId,
      "入仓",
      isService
        ? `服务「${input.name}」已入仓。`
        : !isConsumable
          ? `新伙伴 ${input.name} 已入仓。`
          : `新补货批次 ${input.name} 已入仓（${quantityTotal}${input.unit_label ?? "件"}）。`,
      database
    );
  }
  return itemId;
  });
}

export async function openItem(itemId: number) {
  return withExclusiveTransaction(async (database) => {
    const item = await getItemById(itemId, database);
    if (!item) return;
    if (item.is_durable) {
      const openedDate = new Date().toISOString();
      await updateItemStatus(itemId, "using", openedDate, database);
    } else {
      await openFirstStockBatch(itemId, database);
    }
    await addEvent(itemId, "开封", "已开封，开始计算使用周期与成本。", database);
  });
}

export async function undoServiceUse(itemId: number, amount = 1) {
  return withExclusiveTransaction(async (database) => {
    const item = await getItemById(itemId, database);
    if (!item || getItemTypeCode(item) !== 2) return;
    const dec = Math.max(1, Math.floor(Number(amount) || 1));
    const cur = Math.floor(Number(item.usage_count) || 0);
    if (cur <= 0) return;
    const applied = Math.min(dec, cur);
    await adjustItemUsageCount(itemId, -applied, database);
    const records = await getServiceUsageRecords(itemId, database);
    for (const record of records.slice(0, applied)) {
      await deleteServiceUsageRecord(record.id, database);
    }
    const after = await getItemById(itemId, database);
    const n = Math.floor(Number(after?.usage_count ?? 0));
    await addEvent(itemId, "撤销使用", `已撤销 ${applied} 次服务记录（当前累计 ${n} 次）。`, database);
  });
}

export async function useItem(itemId: number, amount?: number) {
  return withExclusiveTransaction(async (database) => {
    const item = await getItemById(itemId, database);
    if (!item) return;
    const rawAmount = Number(amount);
    const safeRaw = Number.isFinite(rawAmount) && rawAmount > 0 ? rawAmount : 1;
    const consumeAmount = shouldAllowFractionByUnit(item.unit_label)
      ? Math.round(safeRaw * 1000) / 1000
      : Math.floor(safeRaw);
    const result = await consumeConsumableOnce(itemId, consumeAmount, database);
    const typeCode = getItemTypeCode(item);
    if (typeCode === 2) {
      await addServiceUsageRecord(itemId, new Date().toISOString().slice(0, 10), null, database);
      // 服务使用以详情页的打卡记录为唯一明细，避免与时间线重复展示。
    } else if (item.is_durable) {
      await addEvent(itemId, "记录使用", "已记录一次使用，成本正在下降。", database);
    } else {
      await addEvent(itemId, "记录使用", `已记录本次消耗 ${consumeAmount}${item.unit_label ?? "件"}。`, database);
    }
    if (!item.is_durable && result.exhausted) {
      await addEvent(itemId, "耗尽", "当前批次已耗尽，建议及时补货。", database);
    }
  });
}

export async function addServiceCheckIn(itemId: number, usageDate: string, note: string | null) {
  return withExclusiveTransaction(async (database) => {
    const item = await getItemById(itemId, database);
    if (!item || getItemTypeCode(item) !== 2) return;
    await adjustItemUsageCount(itemId, 1, database);
    await addServiceUsageRecord(itemId, usageDate, note, database);
    // 打卡记录即为服务使用的唯一记录，不再重复写入时间线。
  });
}

export async function removeServiceCheckIn(itemId: number, recordId: number) {
  return withExclusiveTransaction(async (database) => {
    const item = await getItemById(itemId, database);
    if (!item || getItemTypeCode(item) !== 2) return;
    await deleteServiceUsageRecord(recordId, database);
    await adjustItemUsageCount(itemId, -1, database);
    // 删除打卡无需额外写一条时间线，否则会和打卡清单重复。
  });
}

/** 编辑物品后保留一条可追溯的时间线记录。 */
export async function updateItemWithEvent(itemId: number, input: Parameters<typeof updateItem>[1]) {
  await updateItem(itemId, input);
  await addEvent(itemId, "编辑物品", "已更新物品资料、分类、日期或图片信息。");
}

/** 修改生命周期日期后保留一条可追溯的时间线记录。 */
export async function patchItemTimestampsWithEvent(
  itemId: number,
  patch: { buy_date?: string; opened_date?: string | null }
) {
  const { patchItemTimestamps } = await import("../db/database");
  await patchItemTimestamps(itemId, patch);
  const fields = [patch.buy_date !== undefined ? "购买日期" : null, patch.opened_date !== undefined ? "使用日期" : null]
    .filter(Boolean)
    .join("、");
  await addEvent(itemId, "编辑日期", `已修改${fields || "生命周期日期"}。`);
}

export async function changeItemStatus(itemId: number, status: ItemStatus) {
  return withExclusiveTransaction(async (database) => {
    const item = await getItemById(itemId, database);
    if (!item) return;
    const wasWish = item.status === "wish";
    await updateItemStatus(itemId, status, undefined, database);
    if (wasWish && status !== "wish") {
      await addEvent(itemId, "心愿达成", `已从心愿清单转为「${statusText[status]}」，纳入库存管理。`, database);
    } else {
      await addEvent(itemId, "状态变更", `状态已变更为：${statusText[status]}`, database);
    }
  });
}

/** 标记已处置并写入闭环字段（回血/备注），时间线含状态变更 + 可选「处置闭环」摘要 */
export async function disposeItemWithClosure(itemId: number, recovery: number | null, note: string | null) {
  return withExclusiveTransaction(async (database) => {
    const item = await getItemById(itemId, database);
    if (!item) return;
    await updateItemStatus(itemId, "disposed", undefined, database);
    await addEvent(itemId, "状态变更", `状态已变更为：${statusText.disposed}`, database);
    await updateItemDisposalClosure(itemId, recovery, note, database);
    const bits: string[] = [];
    if (recovery != null && Number.isFinite(recovery) && recovery > 0) {
      bits.push(`回血 ¥${recovery.toFixed(2)}`);
    }
    if (note?.trim()) bits.push(note.trim());
    if (bits.length) {
      await addEvent(itemId, "处置闭环", bits.join(" · "), database);
    }
  });
}

export async function relocateItem(itemId: number, containerId: number | null) {
  return withExclusiveTransaction(async (database) => {
    await moveItem(itemId, containerId, database);
    await addEvent(itemId, "移动", "物品位置已更新。", database);
  });
}

export async function replenishItemWithEvent(
  itemId: number,
  amount: number,
  purchaseCost?: number | null,
  options?: { buyDate?: string }
) {
  return withExclusiveTransaction(async (database) => {
    const item = await getItemById(itemId, database);
    if (!item || item.is_durable || item.status === "disposed") return;
    const safeAmount = Math.max(1, Math.floor(amount));
    const cost = Number(purchaseCost ?? 0);
    const safeCost = Number.isFinite(cost) && cost > 0 ? cost : 0;
    await replenishItem(itemId, safeAmount, safeCost, options, database);
    await addEvent(
      itemId,
      "补货",
      safeCost > 0
        ? `已补货 +${safeAmount}${item.unit_label ?? "件"}（本次 ¥${safeCost.toFixed(2)}）。`
        : `已补货 +${safeAmount}${item.unit_label ?? "件"}。`,
      database
    );
  });
}
