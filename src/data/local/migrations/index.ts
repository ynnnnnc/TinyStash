import type * as SQLite from "expo-sqlite";
import type { Item } from "../../../types";

export const CURRENT_SCHEMA_VERSION = 4;

export type LocalMigration = {
  version: number;
  name: string;
  up: (database: SQLite.SQLiteDatabase) => Promise<void>;
};

async function getColumnNames(database: SQLite.SQLiteDatabase, table: string): Promise<Set<string>> {
  const rows = await database.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  return new Set(rows.map((row) => row.name));
}

async function addColumnIfMissing(
  database: SQLite.SQLiteDatabase,
  table: string,
  columns: Set<string>,
  column: string,
  declaration: string
): Promise<void> {
  if (columns.has(column)) return;
  await database.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${declaration};`);
  columns.add(column);
}

const migrations: LocalMigration[] = [
  {
    version: 1,
    name: "create_core_tables",
    up: async (database) => {
      await database.execAsync(`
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
          original_price REAL NOT NULL,
          buy_date TEXT NOT NULL,
          usage_count INTEGER DEFAULT 0,
          expected_cpu REAL,
          is_durable INTEGER DEFAULT 1,
          pao_months INTEGER,
          opened_date TEXT,
          status TEXT NOT NULL DEFAULT 'stock',
          residual_estimate REAL NOT NULL DEFAULT 0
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
    },
  },
  {
    version: 2,
    name: "add_inventory_batch_fields",
    up: async (database) => {
      const columns = await getColumnNames(database, "ITEMS");
      await addColumnIfMissing(database, "ITEMS", columns, "quantity_total", "INTEGER");
      await addColumnIfMissing(database, "ITEMS", columns, "quantity_remaining", "INTEGER");
      await addColumnIfMissing(database, "ITEMS", columns, "unit_label", "TEXT");
      await addColumnIfMissing(database, "ITEMS", columns, "icon_emoji", "TEXT");
      await addColumnIfMissing(database, "ITEMS", columns, "barcode", "TEXT");
      await addColumnIfMissing(database, "ITEMS", columns, "manual_rank", "INTEGER");

      await database.execAsync(`
        UPDATE ITEMS
        SET quantity_total = COALESCE(quantity_total, CASE WHEN is_durable = 0 THEN 1 ELSE NULL END),
            quantity_remaining = COALESCE(quantity_remaining, CASE WHEN is_durable = 0 THEN 1 ELSE NULL END)
        WHERE is_durable = 0;
      `);

      const batchCount = await database.getFirstAsync<{ count: number }>("SELECT COUNT(*) as count FROM BATCHES");
      if (batchCount?.count) return;
      const legacyConsumables = await database.getAllAsync<Item>("SELECT * FROM ITEMS WHERE is_durable = 0");
      for (const item of legacyConsumables) {
        const total = Math.max(1, item.quantity_total ?? 1);
        const remaining = Math.max(0, item.quantity_remaining ?? total);
        await database.runAsync(
          `INSERT INTO BATCHES (
            item_id, container_id, quantity_total, quantity_remaining, buy_date, opened_date,
            pao_months, status, unit_label, created_at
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
    },
  },
  {
    version: 3,
    name: "add_item_types_and_disposal",
    up: async (database) => {
      const columns = await getColumnNames(database, "ITEMS");
      await addColumnIfMissing(database, "ITEMS", columns, "is_misc_bundle", "INTEGER NOT NULL DEFAULT 0");
      await addColumnIfMissing(database, "ITEMS", columns, "misc_tags", "TEXT");
      const hadItemType = columns.has("item_type");
      await addColumnIfMissing(database, "ITEMS", columns, "item_type", "INTEGER DEFAULT 1");
      if (!hadItemType) {
        await database.execAsync(
          "UPDATE ITEMS SET item_type = CASE WHEN is_durable = 0 THEN 0 ELSE 1 END WHERE item_type IS NULL;"
        );
      }
      await addColumnIfMissing(database, "ITEMS", columns, "disposal_recovery", "REAL");
      await addColumnIfMissing(database, "ITEMS", columns, "disposal_note", "TEXT");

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
    },
  },
  {
    version: 4,
    name: "add_service_usage_and_indexes",
    up: async (database) => {
      const columns = await getColumnNames(database, "ITEMS");
      await addColumnIfMissing(database, "ITEMS", columns, "service_start_date", "TEXT");
      await database.execAsync(`
        CREATE TABLE IF NOT EXISTS SERVICE_USAGE_RECORDS (
          id INTEGER PRIMARY KEY NOT NULL,
          item_id INTEGER NOT NULL,
          usage_date TEXT NOT NULL,
          note TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS batches_item_idx ON BATCHES (item_id);
        CREATE INDEX IF NOT EXISTS events_item_created_idx ON EVENTS (item_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS service_usage_item_date_idx
          ON SERVICE_USAGE_RECORDS (item_id, usage_date DESC);
        CREATE INDEX IF NOT EXISTS items_container_idx ON ITEMS (container_id);
        CREATE INDEX IF NOT EXISTS items_category_idx ON ITEMS (category_id);
      `);
    },
  },
];

export function getPendingMigrations(currentVersion: number): LocalMigration[] {
  if (!Number.isInteger(currentVersion) || currentVersion < 0) {
    throw new Error(`无效数据库版本：${currentVersion}`);
  }
  if (currentVersion > CURRENT_SCHEMA_VERSION) {
    throw new Error(`数据库版本 ${currentVersion} 高于当前应用支持的 ${CURRENT_SCHEMA_VERSION}`);
  }
  return migrations.filter((migration) => migration.version > currentVersion);
}

export async function runMigrations(database: SQLite.SQLiteDatabase): Promise<void> {
  await database.execAsync("PRAGMA journal_mode = WAL;");
  const row = await database.getFirstAsync<{ user_version: number }>("PRAGMA user_version");
  const currentVersion = Number(row?.user_version ?? 0);

  for (const migration of getPendingMigrations(currentVersion)) {
    await database.withExclusiveTransactionAsync(async (transaction) => {
      await migration.up(transaction);
      await transaction.execAsync(`PRAGMA user_version = ${migration.version};`);
    });
  }
}
