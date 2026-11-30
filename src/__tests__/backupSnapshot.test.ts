import { BACKUP_SCHEMA_VERSION, normalizeBackupSnapshot, summarizeSnapshot } from "../domain/backupSnapshot";

const baseSnapshot = {
  version: BACKUP_SCHEMA_VERSION,
  exportedAt: "2026-08-01T00:00:00.000Z",
  backupId: "test-backup",
  scope: "single-device",
  items: [
    {
      id: 1,
      user_id: 1,
      category_id: null,
      container_id: 1,
      name: "测试物品",
      image_path: null,
      original_price: 10,
      buy_date: "2026-08-01",
      usage_count: 0,
      expected_cpu: null,
      is_durable: 1,
      item_type: 2,
      pao_months: null,
      opened_date: null,
      status: "using",
      residual_estimate: 0,
      service_start_date: "2026-08-01",
    },
  ],
  containers: [{ id: 1, user_id: 1, parent_id: null, name: "主卧", capacity_total: 100, type: "room" }],
  categories: [],
  events: [{ id: 1, item_id: 1, event_type: "入仓", note: "测试", created_at: "2026-08-01T00:00:00.000Z" }],
  batches: [],
  serviceUsageRecords: [
    { id: 1, item_id: 1, usage_date: "2026-08-01", note: null, created_at: "2026-08-01T00:00:00.000Z" },
  ],
  correctionRules: [],
  appKv: [{ key: "dust_days", value: "60" }],
  user: { id: 1, username: "主理人", avatar_path: null },
};

describe("backup snapshot contract", () => {
  it("keeps service fields and settings in a v4 snapshot", () => {
    const snapshot = normalizeBackupSnapshot(baseSnapshot);
    expect(snapshot.version).toBe(BACKUP_SCHEMA_VERSION);
    expect(snapshot.items[0].service_start_date).toBe("2026-08-01");
    expect(snapshot.serviceUsageRecords).toHaveLength(1);
    expect(snapshot.appKv).toEqual([{ key: "dust_days", value: "60" }]);
  });

  it("normalizes a legacy snapshot without optional collections", () => {
    const snapshot = normalizeBackupSnapshot({
      items: baseSnapshot.items,
      containers: baseSnapshot.containers,
      events: baseSnapshot.events,
      exportedAt: baseSnapshot.exportedAt,
    });
    expect(snapshot.version).toBe(1);
    expect(snapshot.batches).toEqual([]);
    expect(snapshot.serviceUsageRecords).toEqual([]);
    expect(snapshot.scope).toBe("single-device");
  });

  it("rejects orphan event references before destructive restore", () => {
    expect(() =>
      normalizeBackupSnapshot({
        ...baseSnapshot,
        events: [{ ...baseSnapshot.events[0], item_id: 999 }],
      })
    ).toThrow("引用了不存在的物品 999");
  });

  it("returns a user-facing restore summary", () => {
    expect(summarizeSnapshot(baseSnapshot)).toMatchObject({
      items: 1,
      containers: 1,
      events: 1,
      serviceUsageRecords: 1,
    });
  });
});
