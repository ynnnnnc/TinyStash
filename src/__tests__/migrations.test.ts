import { CURRENT_SCHEMA_VERSION, getPendingMigrations } from "../data/local/migrations";

describe("local database migration plan", () => {
  it("upgrades a legacy version zero database through every migration", () => {
    expect(getPendingMigrations(0).map((migration) => migration.version)).toEqual([1, 2, 3, 4]);
  });

  it("does nothing for the current schema", () => {
    expect(getPendingMigrations(CURRENT_SCHEMA_VERSION)).toEqual([]);
  });

  it("rejects databases created by a newer unsupported app", () => {
    expect(() => getPendingMigrations(CURRENT_SCHEMA_VERSION + 1)).toThrow("高于当前应用支持");
  });
});
