import { exportSnapshot, importSnapshot } from "../../db/database";
import {
  normalizeBackupSnapshot,
  summarizeSnapshot,
  type BackupSnapshot,
  type SnapshotSummary,
} from "../../domain/backupSnapshot";
import { pullLatestSnapshot, pushSnapshot, type CloudSnapshotRow } from "./sync";
import { getSupabaseConfig } from "./supabaseConfig";

/**
 * 历史文件名保留以避免破坏现有导入路径。
 * 当前能力仅为用户显式触发的单设备云端快照备份，不执行自动同步或数据合并。
 */

export type CloudBackupPreview = {
  row: CloudSnapshotRow;
  snapshot: BackupSnapshot;
  summary: SnapshotSummary;
};

export async function isCloudConfigured(): Promise<boolean> {
  return (await getSupabaseConfig()) !== null;
}

export async function uploadCloudBackup(): Promise<SnapshotSummary> {
  const snapshot = await exportSnapshot();
  await pushSnapshot(snapshot);
  return summarizeSnapshot(snapshot);
}

export async function getLatestCloudBackup(): Promise<CloudBackupPreview | null> {
  const row = await pullLatestSnapshot();
  if (!row?.payload) return null;
  const snapshot = normalizeBackupSnapshot(row.payload);
  return {
    row,
    snapshot,
    summary: summarizeSnapshot(snapshot),
  };
}

export async function restoreCloudBackup(preview: CloudBackupPreview): Promise<void> {
  await importSnapshot(preview.snapshot);
}
