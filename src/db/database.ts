import * as SQLite from "expo-sqlite";
import { AppUser, Batch, BatchSummary, Category, Container, EventLog, Item, ItemStatus } from "../types";

const DB_NAME = "tingstash.db";
let db: SQLite.SQLiteDatabase | null = null;

async function getDb() {
  if (!db) {
    db = await SQLite.openDatabaseAsync(DB_NAME);
  }
  return db;
}

export async function initDatabase() {
  const database = await getDb();
  await database.execAsync(`
    PRAGMA journal_mode = WAL;

    CREATE TABLE IF NOT EXISTS USERS (
      id INTEGER PRIMARY KEY NOT NULL,
      username TEXT NOT NULL,
      password_hash TEXT,
      avatar_path TEXT,
      level INTEGER DEFAULT 1,
      currency TEXT DEFAULT 'CNY'
    );

    CREATE TABLE IF NOT EXISTS CONTAINERS (
      id INTEGER PRIMARY KEY NOT NULL,
      user_id INTEGER NOT NULL,
      parent_id INTEGER,
      name TEXT NOT NULL,
      capacity_total INTEGER DEFAULT 0,
      type TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS CATEGORIES (
      id INTEGER PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      icon_name TEXT
    );

    CREATE TABLE IF NOT EXISTS ITEMS (
      id INTEGER PRIMARY KEY NOT NULL,
      user_id INTEGER NOT NULL,
      category_id INTEGER,
      container_id INTEGER,
      name TEXT NOT NULL,
      image_path TEXT,
      icon_emoji TEXT,
      barcode TEXT,
      manual_rank INTEGER,
      original_price REAL NOT NULL,
      buy_date TEXT NOT NULL,
      usage_count INTEGER DEFAULT 0,
      expected_cpu REAL,
      is_durable INTEGER DEFAULT 1,
      item_type INTEGER DEFAULT 1,
      pao_months INTEGER,
      opened_date TEXT,
      status TEXT NOT NULL DEFAULT 'stock',
      residual_estimate REAL NOT NULL DEFAULT 0,
      quantity_total INTEGER,
      quantity_remaining INTEGER,
      unit_label TEXT
    );

    CREATE TABLE IF NOT EXISTS BATCHES (
      id INTEGER PRIMARY KEY NOT NULL,
      item_id INTEGER NOT NULL,
      container_id INTEGER,
      quantity_total INTEGER NOT NULL,
      quantity_remaining INTEGER NOT NULL,
      buy_date TEXT NOT NULL,
      opened_date TEXT,
      pao_months INTEGER,
      status TEXT NOT NULL DEFAULT 'stock',
      unit_label TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS EVENTS (
      id INTEGER PRIMARY KEY NOT NULL,
      item_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS CORRECTION_RULES (
      rule_type TEXT NOT NULL,
      source_text TEXT NOT NULL,
      target_text TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (rule_type, source_text)
    );

    CREATE TABLE IF NOT EXISTS APP_KV (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
  `);

  await database.runAsync(
    "INSERT OR IGNORE INTO USERS (id, username, level, currency) VALUES (1, ?, 1, 'CNY')",
    ["主理人"]
  );

  // Lightweight migration for existing local databases.
  const itemColumns = await database.getAllAsync<{ name: string }>("PRAGMA table_info(ITEMS)");
  const hasQuantityTotal = itemColumns.some((c) => c.name === "quantity_total");
  const hasQuantityRemaining = itemColumns.some((c) => c.name === "quantity_remaining");
  const hasUnitLabel = itemColumns.some((c) => c.name === "unit_label");
  if (!hasQuantityTotal) {
    await database.execAsync("ALTER TABLE ITEMS ADD COLUMN quantity_total INTEGER;");
  }
  if (!hasQuantityRemaining) {
    await database.execAsync("ALTER TABLE ITEMS ADD COLUMN quantity_remaining INTEGER;");
  }
  if (!hasUnitLabel) {
    await database.execAsync("ALTER TABLE ITEMS ADD COLUMN unit_label TEXT;");
  }
  const hasIconEmoji = itemColumns.some((c) => c.name === "icon_emoji");
  if (!hasIconEmoji) {
    await database.execAsync("ALTER TABLE ITEMS ADD COLUMN icon_emoji TEXT;");
  }
  const hasBarcode = itemColumns.some((c) => c.name === "barcode");
  if (!hasBarcode) {
    await database.execAsync("ALTER TABLE ITEMS ADD COLUMN barcode TEXT;");
  }
  const hasManualRank = itemColumns.some((c) => c.name === "manual_rank");
  if (!hasManualRank) {
    await database.execAsync("ALTER TABLE ITEMS ADD COLUMN manual_rank INTEGER;");
  }

  const itemColsAfter = await database.getAllAsync<{ name: string }>("PRAGMA table_info(ITEMS)");
  const itemColNames = new Set(itemColsAfter.map((c) => c.name));
  if (!itemColNames.has("is_misc_bundle")) {
    await database.execAsync("ALTER TABLE ITEMS ADD COLUMN is_misc_bundle INTEGER NOT NULL DEFAULT 0;");
  }
  if (!itemColNames.has("misc_tags")) {
    await database.execAsync("ALTER TABLE ITEMS ADD COLUMN misc_tags TEXT;");
  }
  if (!itemColNames.has("item_type")) {
    await database.execAsync("ALTER TABLE ITEMS ADD COLUMN item_type INTEGER DEFAULT 1;");
    // 旧数据兼容：按 is_durable 回填三分类（0 易耗 / 1 耐用），服务类型后续由录入设置
    await database.execAsync("UPDATE ITEMS SET item_type = CASE WHEN is_durable = 0 THEN 0 ELSE 1 END WHERE item_type IS NULL;");
  }
  if (!itemColNames.has("disposal_recovery")) {
    await database.execAsync("ALTER TABLE ITEMS ADD COLUMN disposal_recovery REAL;");
  }
  if (!itemColNames.has("disposal_note")) {
    await database.execAsync("ALTER TABLE ITEMS ADD COLUMN disposal_note TEXT;");
  }

  // Backfill for old consumable rows to avoid null-based edge cases.
  await database.execAsync(`
    UPDATE ITEMS
    SET quantity_total = COALESCE(quantity_total, CASE WHEN is_durable = 0 THEN 1 ELSE NULL END),
        quantity_remaining = COALESCE(quantity_remaining, CASE WHEN is_durable = 0 THEN 1 ELSE NULL END)
    WHERE is_durable = 0;
  `);

  // Bootstrap legacy consumables into one batch per item.
  const batchCount = await database.getFirstAsync<{ count: number }>("SELECT COUNT(*) as count FROM BATCHES");
  if (!batchCount?.count) {
    const legacyConsumables = await database.getAllAsync<Item>("SELECT * FROM ITEMS WHERE is_durable = 0");
    for (const item of legacyConsumables) {
      const total = Math.max(1, item.quantity_total ?? 1);
      const remaining = Math.max(0, item.quantity_remaining ?? total);
      await database.runAsync(
        `INSERT INTO BATCHES (
          item_id, container_id, quantity_total, quantity_remaining, buy_date, opened_date, pao_months, status, unit_label, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          item.id,
          item.container_id ?? null,
          total,
          remaining,
          item.buy_date,
          item.opened_date ?? null,
          item.pao_months ?? null,
          item.status,
          item.unit_label ?? null,
          new Date().toISOString(),
        ]
      );
    }
  }

  // 修复旧版逻辑：易耗品库存耗尽时被误标为「已处置」（仅执行一次）。
  const disposedFixDone = await database.getFirstAsync<{ value: string }>(
    "SELECT value FROM APP_KV WHERE key = ?",
    ["migration_disposed_fix_v1"]
  );
  if (!disposedFixDone?.value) {
    await database.execAsync(`
      UPDATE ITEMS
      SET status = 'using'
      WHERE is_durable = 0
        AND status = 'disposed'
        AND id NOT IN (
          SELECT DISTINCT item_id FROM EVENTS
          WHERE event_type IN ('补录处置', '处置闭环')
             OR (event_type = '状态变更' AND note LIKE '%已处置%')
        );
    `);
    await database.runAsync(
      `INSERT INTO APP_KV (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      ["migration_disposed_fix_v1", "1"]
    );
  }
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
}) {
  const database = await getDb();
  const result = await database.runAsync(
    `INSERT INTO ITEMS (
      user_id, category_id, container_id, name, image_path, icon_emoji, barcode, manual_rank, original_price, buy_date,
      usage_count, expected_cpu, is_durable, item_type, pao_months, opened_date, status, residual_estimate,
      quantity_total, quantity_remaining, unit_label, is_misc_bundle, misc_tags, disposal_recovery, disposal_note
    ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
}) {
  const database = await getDb();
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

export async function getItemById(itemId: number) {
  const database = await getDb();
  return database.getFirstAsync<Item>("SELECT * FROM ITEMS WHERE id = ?", [itemId]);
}

export async function updateItemStatus(itemId: number, status: ItemStatus, openedDate?: string | null) {
  const database = await getDb();
  await database.runAsync("UPDATE ITEMS SET status = ?, opened_date = COALESCE(?, opened_date) WHERE id = ?", [
    status,
    openedDate ?? null,
    itemId,
  ]);
}

export async function openFirstStockBatch(itemId: number) {
  const database = await getDb();
  await database.execAsync("BEGIN TRANSACTION;");
  try {
    const existingUsing = await database.getFirstAsync<Batch>(
      "SELECT * FROM BATCHES WHERE item_id = ? AND status = 'using' AND quantity_remaining > 0 ORDER BY date(buy_date) ASC, id ASC LIMIT 1",
      [itemId]
    );
    if (existingUsing) {
      await database.execAsync("COMMIT;");
      return existingUsing.id;
    }
    const next = await database.getFirstAsync<Batch>(
      "SELECT * FROM BATCHES WHERE item_id = ? AND status = 'stock' AND quantity_remaining > 0 ORDER BY date(buy_date) ASC, id ASC LIMIT 1",
      [itemId]
    );
    if (!next) {
      await database.execAsync("COMMIT;");
      return null;
    }
    await database.runAsync(
      "UPDATE BATCHES SET status = 'using', opened_date = COALESCE(opened_date, ?) WHERE id = ?",
      [new Date().toISOString(), next.id]
    );
    await syncConsumableSnapshot(itemId, database);
    await database.execAsync("COMMIT;");
    return next.id;
  } catch (e) {
    await database.execAsync("ROLLBACK;");
    throw e;
  }
}

export async function incrementItemUsage(itemId: number) {
  const database = await getDb();
  await database.runAsync("UPDATE ITEMS SET usage_count = usage_count + 1 WHERE id = ?", [itemId]);
}

/** 调整使用计数（可为负）；结果不会低于 0。用于服务等撤销次数。 */
export async function adjustItemUsageCount(itemId: number, delta: number) {
  const database = await getDb();
  await database.runAsync(
    `UPDATE ITEMS SET usage_count = MAX(0, COALESCE(usage_count, 0) + ?) WHERE id = ?`,
    [delta, itemId]
  );
}

export async function moveItem(itemId: number, containerId: number | null) {
  const database = await getDb();
  await database.execAsync("BEGIN TRANSACTION;");
  try {
    await database.runAsync("UPDATE ITEMS SET container_id = ? WHERE id = ?", [containerId, itemId]);
    await database.runAsync("UPDATE BATCHES SET container_id = ? WHERE item_id = ?", [containerId, itemId]);
    await database.execAsync("COMMIT;");
  } catch (e) {
    await database.execAsync("ROLLBACK;");
    throw e;
  }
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
}) {
  const database = await getDb();
  await database.runAsync(
    `UPDATE ITEMS
     SET name = ?, original_price = ?, buy_date = ?, is_durable = ?, item_type = ?, status = ?,
         image_path = ?, icon_emoji = ?, barcode = ?, manual_rank = ?, category_id = ?, container_id = ?, pao_months = ?, residual_estimate = ?,
         quantity_total = ?, quantity_remaining = ?, unit_label = ?,
         is_misc_bundle = ?, misc_tags = ?, disposal_recovery = ?, disposal_note = ?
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
      itemId,
    ]
  );
}

export async function updateItemDisposalClosure(itemId: number, disposal_recovery: number | null, disposal_note: string | null) {
  const database = await getDb();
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

export async function consumeConsumableOnce(itemId: number, amount = 1) {
  const database = await getDb();
  await database.execAsync("BEGIN TRANSACTION;");
  try {
    const item = await database.getFirstAsync<Item>("SELECT * FROM ITEMS WHERE id = ?", [itemId]);
    if (!item) throw new Error("Item not found");
    if (item.is_durable) {
      await database.runAsync("UPDATE ITEMS SET usage_count = usage_count + 1 WHERE id = ?", [itemId]);
      await database.execAsync("COMMIT;");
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
      await database.execAsync("COMMIT;");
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
    await database.execAsync("COMMIT;");
    return {
      exhausted: nextRemaining <= 0,
      batchId: activeBatch.id,
      consumed: consumeAmount,
      nextRemaining,
      batchTotal: activeBatch.quantity_total,
    };
  } catch (e) {
    await database.execAsync("ROLLBACK;");
    throw e;
  }
}

export async function replenishItem(
  itemId: number,
  amount: number,
  purchaseCost?: number | null,
  options?: { buyDate?: string }
) {
  const database = await getDb();
  const item = await getItemById(itemId);
  if (!item || item.is_durable) return null;
  if (item.status === "disposed") return null;
  const safeAmount = Math.max(1, Math.floor(amount));
  const cost = Number(purchaseCost ?? 0);
  const safeCost = Number.isFinite(cost) && cost > 0 ? cost : 0;

  await database.execAsync("BEGIN TRANSACTION;");
  try {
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
    await database.execAsync("COMMIT;");
  } catch (e) {
    await database.execAsync("ROLLBACK;");
    throw e;
  }
  return true;
}

export async function addEvent(itemId: number, eventType: string, note: string) {
  const database = await getDb();
  await database.runAsync(
    `INSERT INTO EVENTS (item_id, event_type, note, created_at) VALUES (?, ?, ?, ?)`,
    [itemId, eventType, note, new Date().toISOString()]
  );
}

export async function deleteItem(itemId: number) {
  const database = await getDb();
  await database.execAsync("BEGIN TRANSACTION;");
  try {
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
  await database.execAsync(`
    DELETE FROM EVENTS;
    DELETE FROM BATCHES;
    DELETE FROM ITEMS;
    DELETE FROM CONTAINERS;
  `);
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

export async function exportSnapshot() {
  const database = await getDb();
  const [items, containers, events, batches] = await Promise.all([
    getItems(),
    getContainers(),
    getEvents(),
    database.getAllAsync<Batch>("SELECT * FROM BATCHES ORDER BY id ASC"),
  ]);
  return { items, containers, events, batches };
}

export async function importSnapshot(payload: {
  items: Item[];
  containers: Container[];
  events: EventLog[];
  batches?: Batch[];
  categories?: Category[];
  expiryWindowDays?: number | null;
  lowStockThreshold?: number | null;
  dustDays?: number | null;
  correctionRules?: Array<{
    rule_type: string;
    source_text: string;
    target_text: string;
    updated_at: string;
  }>;
}) {
  const database = await getDb();
  await initDatabase();
  await clearAllData();

  // Backup 还原：尽量做“全量恢复”，清掉旧的类目/纠错/配置。
  await database.execAsync(`
    DELETE FROM CATEGORIES;
    DELETE FROM CORRECTION_RULES;
    DELETE FROM APP_KV;
  `);

  // Restore containers (keep given ids for stable timeline)
  for (const c of payload.containers) {
    await database.runAsync(
      `INSERT INTO CONTAINERS (id, user_id, parent_id, name, capacity_total, type)
       VALUES (?, 1, ?, ?, ?, ?)`,
      [c.id, c.parent_id ?? null, c.name, c.capacity_total ?? 0, c.type]
    );
  }

  // Restore categories (if provided)
  for (const c of payload.categories ?? []) {
    await database.runAsync(`INSERT INTO CATEGORIES (id, name, icon_name) VALUES (?, ?, ?)`, [
      c.id,
      c.name,
      c.icon_name ?? null,
    ]);
  }

  // Restore items
  for (const it of payload.items) {
    await database.runAsync(
      `INSERT INTO ITEMS (
        id, user_id, category_id, container_id, name, image_path, icon_emoji, barcode, manual_rank, original_price, buy_date,
        usage_count, expected_cpu, is_durable, item_type, pao_months, opened_date, status, residual_estimate,
        quantity_total, quantity_remaining, unit_label, is_misc_bundle, misc_tags, disposal_recovery, disposal_note
      ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)` ,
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
      ]
    );
  }

  for (const b of payload.batches ?? []) {
    await database.runAsync(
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

  if (!payload.batches?.length) {
    const consumables = await database.getAllAsync<Item>("SELECT * FROM ITEMS WHERE is_durable = 0");
    for (const it of consumables) {
      const total = Math.max(1, it.quantity_total ?? 1);
      const remaining = Math.max(0, it.quantity_remaining ?? total);
      await database.runAsync(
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
  for (const ev of payload.events) {
    await database.runAsync(
      `INSERT INTO EVENTS (id, item_id, event_type, note, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [ev.id, ev.item_id, ev.event_type, ev.note ?? null, ev.created_at]
    );
  }

  // Restore expiry window (optional)
  if (typeof payload.expiryWindowDays === "number" && Number.isFinite(payload.expiryWindowDays)) {
    await setExpiryWindowDays(payload.expiryWindowDays);
  }

  if (typeof payload.lowStockThreshold === "number" && Number.isFinite(payload.lowStockThreshold)) {
    await setLowStockThreshold(payload.lowStockThreshold);
  }

  if (typeof payload.dustDays === "number" && Number.isFinite(payload.dustDays)) {
    await setDustDays(payload.dustDays);
  }

  // Restore correction rules (optional)
  if (payload.correctionRules?.length) {
    for (const r of payload.correctionRules) {
      await database.runAsync(
        `INSERT INTO CORRECTION_RULES (rule_type, source_text, target_text, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(rule_type, source_text)
         DO UPDATE SET target_text = excluded.target_text, updated_at = excluded.updated_at`,
        [r.rule_type, r.source_text, r.target_text, r.updated_at]
      );
    }
  }

  // Re-seed base data if categories/containers are missing (safety)
  const [containerCount, categoryCount] = await Promise.all([
    database.getFirstAsync<{ count: number }>("SELECT COUNT(*) as count FROM CONTAINERS"),
    database.getFirstAsync<{ count: number }>("SELECT COUNT(*) as count FROM CATEGORIES"),
  ]);
  if (!containerCount?.count || !categoryCount?.count) {
    await seedBaseData();
  }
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
