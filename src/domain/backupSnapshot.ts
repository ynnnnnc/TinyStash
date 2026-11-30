import type {
  AppUser,
  Batch,
  Category,
  Container,
  EventLog,
  Item,
  ServiceUsageRecord,
} from "../types";

export const BACKUP_SCHEMA_VERSION = 4;

export type CorrectionRuleSnapshot = {
  rule_type: string;
  source_text: string;
  target_text: string;
  updated_at: string;
};

export type AppKvSnapshot = {
  key: string;
  value: string;
};

export type BackupSnapshot = {
  version: number;
  exportedAt: string;
  backupId: string;
  scope: "single-device";
  items: Item[];
  containers: Container[];
  events: EventLog[];
  batches: Batch[];
  categories: Category[];
  serviceUsageRecords: ServiceUsageRecord[];
  correctionRules: CorrectionRuleSnapshot[];
  appKv: AppKvSnapshot[];
  user: AppUser | null;
  expiryWindowDays?: number | null;
  lowStockThreshold?: number | null;
  dustDays?: number | null;
};

export type SnapshotSummary = {
  items: number;
  containers: number;
  events: number;
  batches: number;
  serviceUsageRecords: number;
  exportedAt: string;
};

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireArray(value: unknown, field: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`备份格式无效：${field} 必须是数组`);
  return value;
}

function optionalArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function assertRowIds(rows: unknown[], field: string): void {
  const seen = new Set<number>();
  for (const row of rows) {
    if (!isRecord(row) || !Number.isFinite(Number(row.id))) {
      throw new Error(`备份格式无效：${field} 存在无效 id`);
    }
    const id = Number(row.id);
    if (seen.has(id)) throw new Error(`备份格式无效：${field} 存在重复 id ${id}`);
    seen.add(id);
  }
}

function assertItemReferences(rows: unknown[], itemIds: Set<number>, field: string): void {
  for (const row of rows) {
    if (!isRecord(row) || !Number.isFinite(Number(row.item_id))) {
      throw new Error(`备份格式无效：${field} 存在无效 item_id`);
    }
    const itemId = Number(row.item_id);
    if (!itemIds.has(itemId)) {
      throw new Error(`备份格式无效：${field} 引用了不存在的物品 ${itemId}`);
    }
  }
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

/**
 * 接受旧版 JSON/ZIP 快照并归一化为当前契约。所有破坏性导入都必须先调用此函数。
 */
export function normalizeBackupSnapshot(input: unknown): BackupSnapshot {
  if (!isRecord(input)) throw new Error("备份格式无效：根节点必须是对象");

  const items = requireArray(input.items, "items");
  const containers = requireArray(input.containers, "containers");
  const events = requireArray(input.events, "events");
  const batches = optionalArray(input.batches);
  const categories = optionalArray(input.categories);
  const serviceUsageRecords = optionalArray(input.serviceUsageRecords);
  const correctionRules = optionalArray(input.correctionRules);
  const appKv = optionalArray(input.appKv);

  assertRowIds(items, "items");
  assertRowIds(containers, "containers");
  assertRowIds(events, "events");
  assertRowIds(batches, "batches");
  assertRowIds(categories, "categories");
  assertRowIds(serviceUsageRecords, "serviceUsageRecords");

  for (const item of items) {
    if (!isRecord(item) || typeof item.name !== "string" || !item.name.trim()) {
      throw new Error("备份格式无效：物品名称不能为空");
    }
  }

  const itemIds = new Set(items.map((row) => Number((row as UnknownRecord).id)));
  assertItemReferences(events, itemIds, "events");
  assertItemReferences(batches, itemIds, "batches");
  assertItemReferences(serviceUsageRecords, itemIds, "serviceUsageRecords");

  const exportedAt = typeof input.exportedAt === "string" && input.exportedAt.trim()
    ? input.exportedAt
    : new Date().toISOString();
  if (!Number.isFinite(new Date(exportedAt).getTime())) {
    throw new Error("备份格式无效：exportedAt 不是有效时间");
  }

  const user = isRecord(input.user) && Number.isFinite(Number(input.user.id))
    ? (input.user as unknown as AppUser)
    : null;

  return {
    version: Number.isFinite(Number(input.version)) ? Number(input.version) : 1,
    exportedAt,
    backupId:
      typeof input.backupId === "string" && input.backupId.trim()
        ? input.backupId
        : `legacy-${new Date(exportedAt).getTime()}`,
    scope: "single-device",
    items: items as Item[],
    containers: containers as Container[],
    events: events as EventLog[],
    batches: batches as Batch[],
    categories: categories as Category[],
    serviceUsageRecords: serviceUsageRecords as ServiceUsageRecord[],
    correctionRules: correctionRules as CorrectionRuleSnapshot[],
    appKv: appKv as AppKvSnapshot[],
    user,
    expiryWindowDays: numberOrNull(input.expiryWindowDays),
    lowStockThreshold: numberOrNull(input.lowStockThreshold),
    dustDays: numberOrNull(input.dustDays),
  };
}

export function summarizeSnapshot(input: unknown): SnapshotSummary {
  const snapshot = normalizeBackupSnapshot(input);
  return {
    items: snapshot.items.length,
    containers: snapshot.containers.length,
    events: snapshot.events.length,
    batches: snapshot.batches.length,
    serviceUsageRecords: snapshot.serviceUsageRecords.length,
    exportedAt: snapshot.exportedAt,
  };
}
