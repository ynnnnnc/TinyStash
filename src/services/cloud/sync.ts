import { getSupabaseClient, type Json } from "./supabaseClient";
import { normalizeBackupSnapshot, type BackupSnapshot } from "../../domain/backupSnapshot";

export type CloudSnapshotRow = {
  id: string;
  user_id: string;
  created_at: string;
  payload: unknown;
};

const SNAP_TABLE = "tingstash_snapshots";

export async function ensureSignedIn(): Promise<{ userId: string }> {
  const supabase = await getSupabaseClient();
  if (!supabase) throw new Error("Supabase 未配置");
  const { data: sess } = await supabase.auth.getSession();
  if (sess.session?.user?.id) return { userId: sess.session.user.id };
  const { data, error } = await supabase.auth.signInAnonymously();
  if (error) throw error;
  if (!data.user?.id) throw new Error("匿名登录失败：缺少 user id");
  return { userId: data.user.id };
}

/** 上传当前本地快照（全量覆盖式：以“最新一条”为准） */
export async function pushSnapshot(payload: BackupSnapshot): Promise<void> {
  const supabase = await getSupabaseClient();
  if (!supabase) throw new Error("Supabase 未配置");
  const { userId } = await ensureSignedIn();
  const checkedPayload = normalizeBackupSnapshot(payload);
  const { error } = await supabase.from(SNAP_TABLE).insert({
    user_id: userId,
    payload: checkedPayload as unknown as Json,
  });
  if (error) throw error;

  // 单设备备份只保留最近 10 份，避免每次手动上传无限累积。
  const { data: rows, error: listError } = await supabase
    .from(SNAP_TABLE)
    .select("id")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .range(10, 99);
  if (listError) throw listError;
  const staleIds = (rows ?? []).map((row) => String(row.id)).filter(Boolean);
  if (staleIds.length > 0) {
    const { error: deleteError } = await supabase
      .from(SNAP_TABLE)
      .delete()
      .eq("user_id", userId)
      .in("id", staleIds);
    if (deleteError) throw deleteError;
  }
}

/** 拉取云端最新一条快照 */
export async function pullLatestSnapshot(): Promise<CloudSnapshotRow | null> {
  const supabase = await getSupabaseClient();
  if (!supabase) throw new Error("Supabase 未配置");
  const { userId } = await ensureSignedIn();
  const { data, error } = await supabase
    .from(SNAP_TABLE)
    .select("id,user_id,created_at,payload")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw error;
  const row = (data?.[0] as CloudSnapshotRow | undefined) ?? null;
  return row;
}

/** 云端条码池（只读建议） */
export async function lookupBarcodeSuggestion(barcode: string): Promise<{
  barcode: string;
  name: string | null;
  category_hint: string | null;
  unit_hint: string | null;
  confidence: number | null;
} | null> {
  const supabase = await getSupabaseClient();
  if (!supabase) return null;
  const { error, data } = await supabase
    .from("barcode_pool")
    .select("barcode,name,category_hint,unit_hint,confidence")
    .eq("barcode", barcode)
    .limit(1);
  if (error) return null;
  return (data?.[0] as {
    barcode: string;
    name: string | null;
    category_hint: string | null;
    unit_hint: string | null;
    confidence: number | null;
  } | undefined) ?? null;
}

