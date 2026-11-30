import type * as SQLite from "expo-sqlite";
import { AppUser, Batch, BatchSummary, Category, Container, EventLog, Item, ItemStatus, ServiceUsageRecord } from "../types";
import {
  BACKUP_SCHEMA_VERSION,
  normalizeBackupSnapshot,
  type BackupSnapshot,
} from "../domain/backupSnapshot";
import { getDatabase, withExclusiveTransaction } from "../data/local/connection";
import { runMigrations } from "../data/local/migrations";

let initPromise: Promise<void> | null = null;

const getDb = getDatabase;

export async function initDatabase() {
  // 防止重复初始化
  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      const database = await getDb();
      await runMigrations(database);
    } catch (error) {
      console.error("Database initialization failed:", error);
      initPromise = null; // 允许重试
      throw error;
    }
  })();

  return initPromise;
}

export async function getItems() {
  const database = await getDb();
  return database.getAllAsync<Item>("SELECT * FROM ITEMS ORDER BY id DESC");
}

export async function getContainers() {
  const database = await getDb();
  return database.getAllAsync<Container>("SELECT * FROM CONTAINERS ORDER BY id DESC");
}

export async function getCategories() {
  const database = await getDb();
  return database.getAllAsync<Category>("SELECT id, name, icon_name FROM CATEGORIES ORDER BY id ASC");
}

export async function getEvents() {
  const database = await getDb();
  return database.getAllAsync<EventLog>("SELECT * FROM EVENTS ORDER BY created_at DESC");
}

export async function getItemBatches(itemId: number) {
  const database = await getDb();
  return database.getAllAsync<Batch>(
    "SELECT * FROM BATCHES WHERE item_id = ? ORDER BY date(buy_date) ASC, id ASC",
    [itemId]
  );
}

export async function getConsumableBatchSummaries() {
  const database = await getDb();
  const rows = await database.getAllAsync<Batch>(
    "SELECT * FROM BATCHES ORDER BY item_id ASC, date(buy_date) ASC, id ASC"
  );
  const grouped = new Map<number, Batch[]>();
  rows.forEach((row) => {
    const list = grouped.get(row.item_id) ?? [];
    list.push(row);
    grouped.set(row.item_id, list);
  });

  const summaries: BatchSummary[] = [];
  grouped.forEach((list, itemId) => {
    const withRemaining = list.filter((b) => b.quantity_remaining > 0);
    const active =
      withRemaining.find((b) => b.status === "using") ??
      withRemaining.find((b) => b.status === "stock") ??
      null;
    const activeBatchIndex = active ? list.findIndex((b) => b.id === active.id) + 1 : null;
    summaries.push({
      item_id: itemId,
      batch_count: list.length,
      active_batch_label: activeBatchIndex ? `第${activeBatchIndex}批` : null,
      active_batch_index: activeBatchIndex,
      active_batch_remaining: active?.quantity_remaining ?? 0,
      active_batch_total: active?.quantity_total ?? 0,
    });
  });
  return summaries;
}

export async function createContainer(input: {
  name: string;
  type: string;
  capacity_total?: number;
  parent_id?: number | null;
}) {
  const database = await getDb();
  const result = await database.runAsync(
    `INSERT INTO CONTAINERS (user_id, parent_id, name, capacity_total, type)
     VALUES (1, ?, ?, ?, ?)`,
    [input.parent_id ?? null, input.name, input.capacity_total ?? 0, input.type]
  );
  return result.lastInsertRowId;
}

export async function deleteContainer(containerId: number) {
  const database = await getDb();
  await database.execAsync("BEGIN TRANSACTION;");
  try {
    await database.runAsync("UPDATE ITEMS SET container_id = NULL WHERE container_id = ?", [containerId]);
    await database.runAsync("UPDATE BATCHES SET container_id = NULL WHERE container_id = ?", [containerId]);
    await database.runAsync("DELETE FROM CONTAINERS WHERE id = ?", [containerId]);
    await database.execAsync("COMMIT;");
  } catch (e) {
    await database.execAsync("ROLLBACK;");
    throw e;
  }
}

export async function createCategory(input: { name: string; icon_name?: string | null }) {
  const database = await getDb();
  const normalized = input.name.trim();
  if (!normalized) throw new Error("类别名称不能为空");
  const existing = await database.getFirstAsync<{ id: number }>(
    "SELECT id FROM CATEGORIES WHERE lower(name) = lower(?) LIMIT 1",
    [normalized]
  );
  if (existing?.id) return existing.id;

  const result = await database.runAsync(`INSERT INTO CATEGORIES (name, icon_name) VALUES (?, ?)`, [
    normalized,
    input.icon_name ?? null,
  ]);
  return result.lastInsertRowId;
}

export async function createItem(input: {
  name: string;
  original_price: number;
  buy_date: string;
  is_durable: number;
  item_type?: number | null;
  status?: ItemStatus;
  category_id?: number | null;
  container_id?: number | null;
  usage_count?: number;
  pao_months?: number | null;
  opened_date?: string | null;
  expected_cpu?: number | null;
  image_path?: string | null;
  icon_emoji?: string | null;
  barcode?: string | null;
  manual_rank?: number | null;
  residual_estimate?: number;
  quantity_total?: number | null;
  quantity_remaining?: number | null;
  unit_label?: string | null;
  is_misc_bundle?: number;
  misc_tags?: string | null;
  disposal_recovery?: number | null;
  disposal_note?: string | null;
  service_start_date?: string | null;
}, databaseOverride?: SQLite.SQLiteDatabase) {
  const database = databaseOverride ?? await getDb();
  const result = await database.runAsync(
    `INSERT INTO ITEMS (
      user_id, category_id, container_id, name, image_path, icon_emoji, barcode, manual_rank, original_price, buy_date,
      usage_count, expected_cpu, is_durable, item_type, pao_months, opened_date, status, residual_estimate,
      quantity_total, quantity_remaining, unit_label, is_misc_bundle, misc_tags, disposal_recovery, disposal_note, service_start_date
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.category_id ?? null,
      input.container_id ?? null,
      input.name,
      input.image_path ?? null,
      input.icon_emoji ?? null,
      input.barcode ?? null,
      input.manual_rank ?? null,
      input.original_price,
      input.buy_date,
      input.usage_count ?? 0,
      input.expected_cpu ?? null,
      input.is_durable,
      input.item_type ?? null,
      input.pao_months ?? null,
      input.opened_date ?? null,
      input.status ?? "stock",
      input.residual_estimate ?? 0,
      input.quantity_total ?? null,
      input.quantity_remaining ?? null,
      input.unit_label ?? null,
      input.is_misc_bundle ?? 0,
      input.misc_tags ?? null,
      input.disposal_recovery ?? null,
      input.disposal_note ?? null,
      input.service_start_date ?? null,
    ]
  );
  return result.lastInsertRowId;
}

export async function createBatch(input: {
  item_id: number;
  container_id?: number | null;
  quantity_total: number;
  quantity_remaining?: number;
  buy_date: string;
  opened_date?: string | null;
  pao_months?: number | null;
  status?: ItemStatus;
  unit_label?: string | null;
}, databaseOverride?: SQLite.SQLiteDatabase) {
  const database = databaseOverride ?? await getDb();
  const total = Math.max(1, Math.floor(input.quantity_total));
  const remaining = Math.min(total, Math.max(0, Math.floor(input.quantity_remaining ?? total)));
  const result = await database.runAsync(
    `INSERT INTO BATCHES (
      item_id, container_id, quantity_total, quantity_remaining, buy_date, opened_date, pao_months, status, unit_label, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.item_id,
      input.container_id ?? null,
      total,
      remaining,
      input.buy_date,
      input.opened_date ?? null,
      input.pao_months ?? null,
      input.status ?? "stock",
      input.unit_label ?? null,
      new Date().toISOString(),
    ]
  );
  await syncConsumableSnapshot(input.item_id, database);
  return result.lastInsertRowId;
}

/** 心愿消耗品改为在库/使用中后若尚无批次，补一条首批次（与 `createBatch` 一致会同步快照）。 */
export async function ensureConsumableStockBatchIfNeeded(
  itemId: number,
  input: {
    quantity_total: number;
    buy_date: string;
    container_id: number | null;
    pao_months: number | null;
    unit_label: string | null;
    status: ItemStatus;
  }
) {
  const database = await getDb();
  const row = await database.getFirstAsync<{ c: number }>("SELECT COUNT(*) as c FROM BATCHES WHERE item_id = ?", [
    itemId,
  ]);
  if ((row?.c ?? 0) > 0) return;
  const total = Math.max(1, Math.floor(input.quantity_total));
  const using = input.status === "using";
  await createBatch({
    item_id: itemId,
    container_id: input.container_id,
    quantity_total: total,
    quantity_remaining: total,
    buy_date: input.buy_date,
    opened_date: using ? new Date().toISOString() : null,
    pao_months: input.pao_months,
    status: using ? "using" : "stock",
    unit_label: input.unit_label,
  });
}

export async function getItemById(itemId: number, databaseOverride?: SQLite.SQLiteDatabase) {
  const database = databaseOverride ?? await getDb();
  return database.getFirstAsync<Item>("SELECT * FROM ITEMS WHERE id = ?", [itemId]);
}

export async function updateItemStatus(
  itemId: number,
  status: ItemStatus,
  openedDate?: string | null,
  databaseOverride?: SQLite.SQLiteDatabase
) {
  const database = databaseOverride ?? await getDb();
  await database.runAsync("UPDATE ITEMS SET status = ?, opened_date = COALESCE(?, opened_date) WHERE id = ?", [
    status,
    openedDate ?? null,
    itemId,
  ]);
}

export async function openFirstStockBatch(itemId: number, databaseOverride?: SQLite.SQLiteDatabase) {
  const operation = async (database: SQLite.SQLiteDatabase) => {
    const existingUsing = await database.getFirstAsync<Batch>(
      "SELECT * FROM BATCHES WHERE item_id = ? AND status = 'using' AND quantity_remaining > 0 ORDER BY date(buy_date) ASC, id ASC LIMIT 1",
      [itemId]
    );
    if (existingUsing) {
      return existingUsing.id;
    }
    const next = await database.getFirstAsync<Batch>(
      "SELECT * FROM BATCHES WHERE item_id = ? AND status = 'stock' AND quantity_remaining > 0 ORDER BY date(buy_date) ASC, id ASC LIMIT 1",
      [itemId]
    );
    if (!next) {
      return null;
    }
    await database.runAsync(
      "UPDATE BATCHES SET status = 'using', opened_date = COALESCE(opened_date, ?) WHERE id = ?",
      [new Date().toISOString(), next.id]
    );
    await syncConsumableSnapshot(itemId, database);
    return next.id;
  };
  return databaseOverride ? operation(databaseOverride) : withExclusiveTransaction(operation);
}

export async function incrementItemUsage(itemId: number) {
  const database = await getDb();
  await database.runAsync("UPDATE ITEMS SET usage_count = usage_count + 1 WHERE id = ?", [itemId]);
}

/** 调整使用计数（可为负）；结果不会低于 0。用于服务等撤销次数。 */
export async function adjustItemUsageCount(
  itemId: number,
  delta: number,
  databaseOverride?: SQLite.SQLiteDatabase
) {
  const database = databaseOverride ?? await getDb();
  await database.runAsync(
    `UPDATE ITEMS SET usage_count = MAX(0, COALESCE(usage_count, 0) + ?) WHERE id = ?`,
    [delta, itemId]
  );
}

export async function moveItem(
  itemId: number,
  containerId: number | null,
  databaseOverride?: SQLite.SQLiteDatabase
) {
  const operation = async (database: SQLite.SQLiteDatabase) => {
    await database.runAsync("UPDATE ITEMS SET container_id = ? WHERE id = ?", [containerId, itemId]);
    await database.runAsync("UPDATE BATCHES SET container_id = ? WHERE item_id = ?", [containerId, itemId]);
  };
  return databaseOverride ? operation(databaseOverride) : withExclusiveTransaction(operation);
}

export async function updateItemExpectedCpu(itemId: number, expectedCpu: number | null) {
  const database = await getDb();
  await database.runAsync("UPDATE ITEMS SET expected_cpu = ? WHERE id = ?", [expectedCpu, itemId]);
}

export async function updateItem(itemId: number, input: {
  name: string;
  original_price: number;
  buy_date: string;
  is_durable: number;
  item_type?: number | null;
  status: ItemStatus;
  image_path?: string | null;
  icon_emoji?: string | null;
  barcode?: string | null;
  manual_rank?: number | null;
  category_id?: number | null;
  container_id?: number | null;
  pao_months?: number | null;
  residual_estimate?: number;
  quantity_total?: number | null;
  quantity_remaining?: number | null;
  unit_label?: string | null;
  is_misc_bundle?: number;
  misc_tags?: string | null;
  disposal_recovery?: number | null;
  disposal_note?: string | null;
  service_start_date?: string | null;
}) {
  const database = await getDb();
  await database.runAsync(
    `UPDATE ITEMS
     SET name = ?, original_price = ?, buy_date = ?, is_durable = ?, item_type = ?, status = ?,
         image_path = ?, icon_emoji = ?, barcode = ?, manual_rank = ?, category_id = ?, container_id = ?, pao_months = ?, residual_estimate = ?,
         quantity_total = ?, quantity_remaining = ?, unit_label = ?,
         is_misc_bundle = ?, misc_tags = ?, disposal_recovery = ?, disposal_note = ?, service_start_date = ?
     WHERE id = ?`,
    [
      input.name,
      input.original_price,
      input.buy_date,
      input.is_durable,
      input.item_type ?? null,
      input.status,
      input.image_path ?? null,
      input.icon_emoji ?? null,
      input.barcode ?? null,
      input.manual_rank ?? null,
      input.category_id ?? null,
      input.container_id ?? null,
      input.pao_months ?? null,
      input.residual_estimate ?? 0,
      input.quantity_total ?? null,
      input.quantity_remaining ?? null,
      input.unit_label ?? null,
      input.is_misc_bundle ?? 0,
      input.misc_tags ?? null,
      input.disposal_recovery ?? null,
      input.disposal_note ?? null,
      input.service_start_date ?? null,
      itemId,
    ]
  );
}

export async function updateItemDisposalClosure(
  itemId: number,
  disposal_recovery: number | null,
  disposal_note: string | null,
  databaseOverride?: SQLite.SQLiteDatabase
) {
  const database = databaseOverride ?? await getDb();
  await database.runAsync("UPDATE ITEMS SET disposal_recovery = ?, disposal_note = ? WHERE id = ?", [
    disposal_recovery,
    disposal_note,
    itemId,
  ]);
}

/** 修正购买日期 / 启用（开封）日期（服务按次、耐用品等） */
export async function patchItemTimestamps(
  itemId: number,
  patch: { buy_date?: string; opened_date?: string | null }
) {
  const database = await getDb();
  const sets: string[] = [];
  const args: unknown[] = [];
  if (patch.buy_date !== undefined) {
    sets.push("buy_date = ?");
    args.push(patch.buy_date);
  }
  if (patch.opened_date !== undefined) {
    sets.push("opened_date = ?");
    args.push(patch.opened_date);
  }
  if (sets.length === 0) return;
  args.push(itemId);
  await database.runAsync(`UPDATE ITEMS SET ${sets.join(", ")} WHERE id = ?`, args as any[]);
}

export async function setItemsManualRank(pairs: { itemId: number; manual_rank: number | null }[]) {
  const database = await getDb();
  await database.execAsync("BEGIN TRANSACTION;");
  try {
    for (const p of pairs) {
      await database.runAsync("UPDATE ITEMS SET manual_rank = ? WHERE id = ?", [p.manual_rank, p.itemId]);
    }
    await database.execAsync("COMMIT;");
  } catch (e) {
    await database.execAsync("ROLLBACK;");
    throw e;
  }
}

export async function clearAllManualRanks() {
  const database = await getDb();
  await database.runAsync("UPDATE ITEMS SET manual_rank = NULL");
}

export async function consumeConsumableOnce(
  itemId: number,
  amount = 1,
  databaseOverride?: SQLite.SQLiteDatabase
) {
  const operation = async (database: SQLite.SQLiteDatabase) => {
    const item = await database.getFirstAsync<Item>("SELECT * FROM ITEMS WHERE id = ?", [itemId]);
    if (!item) throw new Error("Item not found");
    if (item.is_durable) {
      await database.runAsync("UPDATE ITEMS SET usage_count = usage_count + 1 WHERE id = ?", [itemId]);
      return { exhausted: false };
    }

    const consumeAmount = Math.max(0.01, Number(amount) || 1);
    const activeBatch =
      (await database.getFirstAsync<Batch>(
        "SELECT * FROM BATCHES WHERE item_id = ? AND status = 'using' AND quantity_remaining > 0 ORDER BY date(buy_date) ASC, id ASC LIMIT 1",
        [itemId]
      )) ??
      (await database.getFirstAsync<Batch>(
        "SELECT * FROM BATCHES WHERE item_id = ? AND status = 'stock' AND quantity_remaining > 0 ORDER BY date(buy_date) ASC, id ASC LIMIT 1",
        [itemId]
      ));

    if (!activeBatch) {
      return { exhausted: true, batchId: null };
    }

    if (activeBatch.status === "stock") {
      await database.runAsync("UPDATE BATCHES SET status = 'using', opened_date = COALESCE(opened_date, ?) WHERE id = ?", [
        new Date().toISOString(),
        activeBatch.id,
      ]);
    }

    const nextRemaining = Math.max(0, activeBatch.quantity_remaining - consumeAmount);
    const nextBatchStatus: ItemStatus = nextRemaining <= 0 ? "disposed" : "using";
    await database.runAsync("UPDATE BATCHES SET quantity_remaining = ?, status = ? WHERE id = ?", [
      nextRemaining,
      nextBatchStatus,
      activeBatch.id,
    ]);
    await database.runAsync("UPDATE ITEMS SET usage_count = usage_count + ? WHERE id = ?", [consumeAmount, itemId]);
    await syncConsumableSnapshot(itemId, database);
    return {
      exhausted: nextRemaining <= 0,
      batchId: activeBatch.id,
      consumed: consumeAmount,
      nextRemaining,
      batchTotal: activeBatch.quantity_total,
    };
  };
  return databaseOverride ? operation(databaseOverride) : withExclusiveTransaction(operation);
}

export async function replenishItem(
  itemId: number,
  amount: number,
  purchaseCost?: number | null,
  options?: { buyDate?: string },
  databaseOverride?: SQLite.SQLiteDatabase
) {
  const operation = async (database: SQLite.SQLiteDatabase) => {
    const item = await getItemById(itemId, database);
    if (!item || item.is_durable) return null;
    if (item.status === "disposed") return null;
    const safeAmount = Math.max(1, Math.floor(amount));
    const cost = Number(purchaseCost ?? 0);
    const safeCost = Number.isFinite(cost) && cost > 0 ? cost : 0;
    const buyDate = options?.buyDate?.trim() || new Date().toISOString().slice(0, 10);
    await database.runAsync(
      `INSERT INTO BATCHES (
        item_id, container_id, quantity_total, quantity_remaining, buy_date, opened_date, pao_months, status, unit_label, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        itemId,
        item.container_id ?? null,
        safeAmount,
        safeAmount,
        buyDate,
        null,
        item.pao_months ?? null,
        "stock",
        item.unit_label ?? null,
        new Date().toISOString(),
      ]
    );

    if (safeCost > 0) {
      await database.runAsync("UPDATE ITEMS SET original_price = original_price + ? WHERE id = ?", [safeCost, itemId]);
    }

    await syncConsumableSnapshot(itemId, database);
    return true;
  };
  return databaseOverride ? operation(databaseOverride) : withExclusiveTransaction(operation);
}

export async function addEvent(
  itemId: number,
  eventType: string,
  note: string,
  databaseOverride?: SQLite.SQLiteDatabase
) {
  const database = databaseOverride ?? await getDb();
  await database.runAsync(
    `INSERT INTO EVENTS (item_id, event_type, note, created_at) VALUES (?, ?, ?, ?)`,
    [itemId, eventType, note, new Date().toISOString()]
  );
}

export async function deleteItem(itemId: number) {
  const database = await getDb();
  await database.execAsync("BEGIN TRANSACTION;");
  try {
    await database.runAsync("DELETE FROM SERVICE_USAGE_RECORDS WHERE item_id = ?", [itemId]);
    await database.runAsync("DELETE FROM EVENTS WHERE item_id = ?", [itemId]);
    await database.runAsync("DELETE FROM BATCHES WHERE item_id = ?", [itemId]);
    await database.runAsync("DELETE FROM ITEMS WHERE id = ?", [itemId]);
    await database.execAsync("COMMIT;");
  } catch (e) {
    await database.execAsync("ROLLBACK;");
    throw e;
  }
}

export async function clearAllData() {
  const database = await getDb();
  await database.withExclusiveTransactionAsync(async (txn) => {
    await txn.execAsync(`
      DELETE FROM SERVICE_USAGE_RECORDS;
      DELETE FROM EVENTS;
      DELETE FROM BATCHES;
      DELETE FROM ITEMS;
      DELETE FROM CONTAINERS;
    `);
  });
}

export async function seedBaseData() {
  const database = await getDb();
  await database.runAsync(
    `INSERT OR IGNORE INTO CONTAINERS (id, user_id, parent_id, name, capacity_total, type)
     VALUES (1, 1, NULL, '主卧', 100, 'room')`
  );

  const catCount = await database.getFirstAsync<{ c: number }>("SELECT COUNT(*) as c FROM CATEGORIES");
  if ((catCount?.c ?? 0) > 0) return;

  const defaults = ["耳机", "相机", "手机", "电脑", "平板", "护肤", "清洁", "个护"];
  for (const name of defaults) {
    await database.runAsync("INSERT INTO CATEGORIES (name, icon_name) VALUES (?, NULL)", [name]);
  }
}

export type CorrectionRule = {
  rule_type: string;
  source_text: string;
  target_text: string;
  updated_at: string;
};

export async function getAllBatches() {
  const database = await getDb();
  return database.getAllAsync<Batch>("SELECT * FROM BATCHES ORDER BY id ASC");
}

export async function getAllCorrectionRules() {
  const database = await getDb();
  return database.getAllAsync<CorrectionRule>(
    "SELECT rule_type, source_text, target_text, updated_at FROM CORRECTION_RULES ORDER BY updated_at DESC"
  );
}

export async function exportSnapshot(): Promise<BackupSnapshot> {
  const database = await getDb();
  const [
    items,
    containers,
    events,
    batches,
    categories,
    serviceUsageRecords,
    correctionRules,
    appKv,
    user,
    expiryWindowDays,
    lowStockThreshold,
    dustDays,
  ] = await Promise.all([
    getItems(),
    getContainers(),
    getEvents(),
    database.getAllAsync<Batch>("SELECT * FROM BATCHES ORDER BY id ASC"),
    getCategories(),
    database.getAllAsync<ServiceUsageRecord>(
      "SELECT id, item_id, usage_date, note, created_at FROM SERVICE_USAGE_RECORDS ORDER BY id ASC"
    ),
    getAllCorrectionRules(),
    database.getAllAsync<{ key: string; value: string }>("SELECT key, value FROM APP_KV ORDER BY key ASC"),
    getUser(),
    getExpiryWindowDays(),
    getLowStockThreshold(),
    getDustDays(),
  ]);
  const exportedAt = new Date().toISOString();
  return {
    version: BACKUP_SCHEMA_VERSION,
    exportedAt,
    backupId: `device-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    scope: "single-device",
    items,
    containers,
    events,
    batches,
    categories,
    serviceUsageRecords,
    correctionRules,
    appKv,
    user,
    expiryWindowDays,
    lowStockThreshold,
    dustDays,
  };
}

export async function importSnapshot(payload: unknown) {
  await initDatabase();
  const snapshot = normalizeBackupSnapshot(payload);
  const database = await getDb();

  await database.withExclusiveTransactionAsync(async (txn) => {
    await txn.execAsync(`
      DELETE FROM SERVICE_USAGE_RECORDS;
      DELETE FROM EVENTS;
      DELETE FROM BATCHES;
      DELETE FROM ITEMS;
      DELETE FROM CONTAINERS;
      DELETE FROM CATEGORIES;
      DELETE FROM CORRECTION_RULES;
      DELETE FROM APP_KV;
    `);

  // Restore containers (keep given ids for stable timeline)
  for (const c of snapshot.containers) {
    await txn.runAsync(
      `INSERT INTO CONTAINERS (id, user_id, parent_id, name, capacity_total, type)
       VALUES (?, 1, ?, ?, ?, ?)`,
      [c.id, c.parent_id ?? null, c.name, c.capacity_total ?? 0, c.type]
    );
  }

  // Restore categories (if provided)
  for (const c of snapshot.categories) {
    await txn.runAsync(`INSERT INTO CATEGORIES (id, name, icon_name) VALUES (?, ?, ?)`, [
      c.id,
      c.name,
      c.icon_name ?? null,
    ]);
  }

  // Restore items
  for (const it of snapshot.items) {
    await txn.runAsync(
      `INSERT INTO ITEMS (
        id, user_id, category_id, container_id, name, image_path, icon_emoji, barcode, manual_rank, original_price, buy_date,
        usage_count, expected_cpu, is_durable, item_type, pao_months, opened_date, status, residual_estimate,
        quantity_total, quantity_remaining, unit_label, is_misc_bundle, misc_tags, disposal_recovery, disposal_note,
        service_start_date
      ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)` ,
      [
        it.id,
        it.category_id ?? null,
        it.container_id ?? null,
        it.name,
        it.image_path ?? null,
        it.icon_emoji ?? null,
        it.barcode ?? null,
        it.manual_rank ?? null,
        it.original_price,
        it.buy_date,
        it.usage_count ?? 0,
        it.expected_cpu ?? null,
        it.is_durable,
        (it as any).item_type ?? null,
        it.pao_months ?? null,
        it.opened_date ?? null,
        it.status,
        it.residual_estimate ?? 0,
        it.quantity_total ?? null,
        it.quantity_remaining ?? null,
        it.unit_label ?? null,
        it.is_misc_bundle ?? 0,
        it.misc_tags ?? null,
        it.disposal_recovery ?? null,
        it.disposal_note ?? null,
        it.service_start_date ?? null,
      ]
    );
  }

  for (const b of snapshot.batches) {
    await txn.runAsync(
      `INSERT INTO BATCHES (
        id, item_id, container_id, quantity_total, quantity_remaining, buy_date, opened_date, pao_months, status, unit_label, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        b.id,
        b.item_id,
        b.container_id ?? null,
        b.quantity_total,
        b.quantity_remaining,
        b.buy_date,
        b.opened_date ?? null,
        b.pao_months ?? null,
        b.status,
        b.unit_label ?? null,
        b.created_at,
      ]
    );
  }

  if (!snapshot.batches.length) {
    const consumables = await txn.getAllAsync<Item>("SELECT * FROM ITEMS WHERE is_durable = 0");
    for (const it of consumables) {
      const total = Math.max(1, it.quantity_total ?? 1);
      const remaining = Math.max(0, it.quantity_remaining ?? total);
      await txn.runAsync(
        `INSERT INTO BATCHES (
          item_id, container_id, quantity_total, quantity_remaining, buy_date, opened_date, pao_months, status, unit_label, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          it.id,
          it.container_id ?? null,
          total,
          remaining,
          it.buy_date,
          it.opened_date ?? null,
          it.pao_months ?? null,
          it.status,
          it.unit_label ?? null,
          new Date().toISOString(),
        ]
      );
    }
  }

  // Restore events
  for (const ev of snapshot.events) {
    await txn.runAsync(
      `INSERT INTO EVENTS (id, item_id, event_type, note, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [ev.id, ev.item_id, ev.event_type, ev.note ?? null, ev.created_at]
    );
  }

  for (const record of snapshot.serviceUsageRecords) {
    await txn.runAsync(
      `INSERT INTO SERVICE_USAGE_RECORDS (id, item_id, usage_date, note, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [record.id, record.item_id, record.usage_date, record.note ?? null, record.created_at]
    );
  }

  for (const row of snapshot.appKv) {
    await txn.runAsync("INSERT INTO APP_KV (key, value) VALUES (?, ?)", [row.key, row.value]);
  }

  const legacySettings: Array<[string, number | null | undefined]> = [
    [EXPIRY_WINDOW_DAYS_KEY, snapshot.expiryWindowDays],
    [LOW_STOCK_THRESHOLD_KEY, snapshot.lowStockThreshold],
    [DUST_DAYS_KEY, snapshot.dustDays],
  ];
  for (const [key, value] of legacySettings) {
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    await txn.runAsync(
      `INSERT INTO APP_KV (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [key, String(value)]
    );
  }

  // Restore correction rules (optional)
  if (snapshot.correctionRules.length) {
    for (const r of snapshot.correctionRules) {
      await txn.runAsync(
        `INSERT INTO CORRECTION_RULES (rule_type, source_text, target_text, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(rule_type, source_text)
         DO UPDATE SET target_text = excluded.target_text, updated_at = excluded.updated_at`,
        [r.rule_type, r.source_text, r.target_text, r.updated_at]
      );
    }
  }

  if (snapshot.user) {
    await txn.runAsync("UPDATE USERS SET username = ?, avatar_path = ? WHERE id = 1", [
      snapshot.user.username?.trim() || "主理人",
      snapshot.user.avatar_path ?? null,
    ]);
  }

  // Re-seed base data if categories/containers are missing (safety)
  const [containerCount, categoryCount] = await Promise.all([
    txn.getFirstAsync<{ count: number }>("SELECT COUNT(*) as count FROM CONTAINERS"),
    txn.getFirstAsync<{ count: number }>("SELECT COUNT(*) as count FROM CATEGORIES"),
  ]);
  if (!containerCount?.count) {
    await txn.runAsync(
      `INSERT OR IGNORE INTO CONTAINERS (id, user_id, parent_id, name, capacity_total, type)
       VALUES (1, 1, NULL, '主卧', 100, 'room')`
    );
  }
  if (!categoryCount?.count) {
    for (const name of ["耳机", "相机", "手机", "电脑", "平板", "护肤", "清洁", "个护"]) {
      await txn.runAsync("INSERT INTO CATEGORIES (name, icon_name) VALUES (?, NULL)", [name]);
    }
  }
  });
}

async function syncConsumableSnapshot(itemId: number, database: SQLite.SQLiteDatabase) {
  const item = await database.getFirstAsync<Pick<Item, "status">>("SELECT status FROM ITEMS WHERE id = ?", [itemId]);
  const stats = await database.getFirstAsync<{
    total: number;
    remaining: number;
    using_count: number;
    stock_count: number;
  }>(
    `SELECT
      COALESCE(SUM(quantity_total), 0) as total,
      COALESCE(SUM(quantity_remaining), 0) as remaining,
      COALESCE(SUM(CASE WHEN status = 'using' THEN 1 ELSE 0 END), 0) as using_count,
      COALESCE(SUM(CASE WHEN status = 'stock' THEN 1 ELSE 0 END), 0) as stock_count
     FROM BATCHES WHERE item_id = ?`,
    [itemId]
  );
  let nextStatus: ItemStatus;
  if (item?.status === "disposed") {
    nextStatus = "disposed";
  } else if ((stats?.remaining ?? 0) <= 0) {
    // 库存耗尽 ≠ 已处置，保持为在用状态以便补货
    nextStatus = "using";
  } else if ((stats?.using_count ?? 0) > 0) {
    nextStatus = "using";
  } else {
    nextStatus = "stock";
  }
  await database.runAsync(
    "UPDATE ITEMS SET quantity_total = ?, quantity_remaining = ?, status = ? WHERE id = ?",
    [stats?.total ?? 0, stats?.remaining ?? 0, nextStatus, itemId]
  );
}

function normalizeText(input: string) {
  return input.trim().toLowerCase();
}

export async function upsertCorrectionRule(ruleType: "name" | "date", sourceText: string, targetText: string) {
  const database = await getDb();
  const source = normalizeText(sourceText);
  const target = targetText.trim();
  if (!source || !target) return;

  await database.runAsync(
    `INSERT INTO CORRECTION_RULES (rule_type, source_text, target_text, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(rule_type, source_text)
     DO UPDATE SET target_text = excluded.target_text, updated_at = excluded.updated_at`,
    [ruleType, source, target, new Date().toISOString()]
  );
}

export async function getCorrectionRule(ruleType: "name" | "date", sourceText: string) {
  const database = await getDb();
  const source = normalizeText(sourceText);
  if (!source) return null;
  const row = await database.getFirstAsync<{ target_text: string }>(
    "SELECT target_text FROM CORRECTION_RULES WHERE rule_type = ? AND source_text = ?",
    [ruleType, source]
  );
  return row?.target_text ?? null;
}

function usageMonthKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `ai_usage_${y}-${m}`;
}

export async function getMonthlyAiUsageCount() {
  const database = await getDb();
  const key = usageMonthKey();
  const row = await database.getFirstAsync<{ value: string }>("SELECT value FROM APP_KV WHERE key = ?", [key]);
  return row ? Number(row.value) || 0 : 0;
}

export async function incrementMonthlyAiUsageCount() {
  const database = await getDb();
  const key = usageMonthKey();
  const current = await getMonthlyAiUsageCount();
  const next = current + 1;
  await database.runAsync(
    `INSERT INTO APP_KV (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, String(next)]
  );
  return next;
}

const EXPIRY_WINDOW_DAYS_KEY = "expiry_window_days";
export const DEFAULT_EXPIRY_WINDOW_DAYS = 60;

/** 开封消耗品剩余天数 ≤ 该值时，计入首页「临期」与相关统计。范围 1–365。 */
export async function getExpiryWindowDays(): Promise<number> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ value: string }>("SELECT value FROM APP_KV WHERE key = ?", [
    EXPIRY_WINDOW_DAYS_KEY,
  ]);
  if (!row) return DEFAULT_EXPIRY_WINDOW_DAYS;
  const n = parseInt(row.value, 10);
  if (!Number.isFinite(n)) return DEFAULT_EXPIRY_WINDOW_DAYS;
  return Math.min(365, Math.max(1, Math.round(n)));
}

export async function setExpiryWindowDays(days: number): Promise<number> {
  const database = await getDb();
  const n = Math.min(365, Math.max(1, Math.round(Number(days))));
  await database.runAsync(
    `INSERT INTO APP_KV (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [EXPIRY_WINDOW_DAYS_KEY, String(n)]
  );
  return n;
}

const LOW_STOCK_THRESHOLD_KEY = "low_stock_threshold";
/** 使用中消耗品 remaining ≤ 该值视为低库存；0 表示关闭提醒与首页区块。 */
export const DEFAULT_LOW_STOCK_THRESHOLD = 3;

export async function getLowStockThreshold(): Promise<number> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ value: string }>("SELECT value FROM APP_KV WHERE key = ?", [
    LOW_STOCK_THRESHOLD_KEY,
  ]);
  if (!row) return DEFAULT_LOW_STOCK_THRESHOLD;
  const n = parseInt(row.value, 10);
  if (!Number.isFinite(n)) return DEFAULT_LOW_STOCK_THRESHOLD;
  return Math.min(999, Math.max(0, Math.round(n)));
}

export async function setLowStockThreshold(value: number): Promise<number> {
  const database = await getDb();
  const n = Math.min(999, Math.max(0, Math.round(Number(value))));
  await database.runAsync(
    `INSERT INTO APP_KV (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [LOW_STOCK_THRESHOLD_KEY, String(n)]
  );
  return n;
}

const DUST_DAYS_KEY = "dust_days";
/** 耐用品已开封但从未「记录使用」，且距开封 ≥ 该天数 → 吃灰关注；0 表示关闭。 */
export const DEFAULT_DUST_DAYS = 60;

export async function getDustDays(): Promise<number> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ value: string }>("SELECT value FROM APP_KV WHERE key = ?", [DUST_DAYS_KEY]);
  if (!row) return DEFAULT_DUST_DAYS;
  const n = parseInt(row.value, 10);
  if (!Number.isFinite(n)) return DEFAULT_DUST_DAYS;
  return Math.min(365, Math.max(0, Math.round(n)));
}

export async function setDustDays(value: number): Promise<number> {
  const database = await getDb();
  const n = Math.min(365, Math.max(0, Math.round(Number(value))));
  await database.runAsync(
    `INSERT INTO APP_KV (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [DUST_DAYS_KEY, String(n)]
  );
  return n;
}

export async function getUser(): Promise<AppUser | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<{
    id: number;
    username: string;
    avatar_path: string | null;
  }>("SELECT id, username, avatar_path FROM USERS WHERE id = 1");
  return row ?? null;
}

export async function updateUserProfile(username: string, avatar_path: string | null): Promise<void> {
  const database = await getDb();
  const name = username.trim().length > 0 ? username.trim() : "主理人";
  await database.runAsync("UPDATE USERS SET username = ?, avatar_path = ? WHERE id = 1", [name, avatar_path]);
}

const ACHIEVEMENTS_UNLOCKED_KEY = "achievements_unlocked_v1";

export async function getAchievementsUnlocked(): Promise<string[]> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ value: string }>("SELECT value FROM APP_KV WHERE key = ?", [
    ACHIEVEMENTS_UNLOCKED_KEY,
  ]);
  if (!row?.value) return [];
  try {
    const arr = JSON.parse(row.value) as unknown;
    return Array.isArray(arr) ? arr.map(String) : [];
  } catch {
    return [];
  }
}

/** 与 eligible 合并后写回（只增不减） */
export async function mergeAchievementsUnlocked(eligibleIds: string[]): Promise<void> {
  const prev = await getAchievementsUnlocked();
  const merged = [...new Set([...prev, ...eligibleIds])];
  if (merged.length === prev.length) return;
  const database = await getDb();
  await database.runAsync(
    `INSERT INTO APP_KV (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [ACHIEVEMENTS_UNLOCKED_KEY, JSON.stringify(merged)]
  );
}

// Service usage records functions
export async function getServiceUsageRecords(
  itemId: number,
  databaseOverride?: SQLite.SQLiteDatabase
): Promise<ServiceUsageRecord[]> {
  const database = databaseOverride ?? await getDb();
  const rows = await database.getAllAsync<{
    id: number;
    item_id: number;
    usage_date: string;
    note: string | null;
    created_at: string;
  }>("SELECT id, item_id, usage_date, note, created_at FROM SERVICE_USAGE_RECORDS WHERE item_id = ? ORDER BY usage_date DESC", [itemId]);
  return rows.map(row => ({
    id: row.id,
    item_id: row.item_id,
    usage_date: row.usage_date,
    note: row.note,
    created_at: row.created_at,
  }));
}

export async function addServiceUsageRecord(
  itemId: number,
  usageDate: string,
  note: string | null,
  databaseOverride?: SQLite.SQLiteDatabase
): Promise<void> {
  const database = databaseOverride ?? await getDb();
  const now = new Date().toISOString();
  await database.runAsync(
    "INSERT INTO SERVICE_USAGE_RECORDS (item_id, usage_date, note, created_at) VALUES (?, ?, ?, ?)",
    [itemId, usageDate, note, now]
  );
}

export async function deleteServiceUsageRecord(
  recordId: number,
  databaseOverride?: SQLite.SQLiteDatabase
): Promise<void> {
  const database = databaseOverride ?? await getDb();
  await database.runAsync("DELETE FROM SERVICE_USAGE_RECORDS WHERE id = ?", [recordId]);
}

export async function updateServiceUsageRecord(recordId: number, usageDate: string, note: string | null): Promise<void> {
  const database = await getDb();
  await database.runAsync(
    "UPDATE SERVICE_USAGE_RECORDS SET usage_date = ?, note = ? WHERE id = ?",
    [usageDate, note, recordId]
  );
}

export async function getLastInsertedItemId(): Promise<number | null> {
  const database = await getDb();
  const row = await database.getFirstAsync<{ id: number }>("SELECT last_insert_rowid() as id");
  return row?.id ?? null;
}
