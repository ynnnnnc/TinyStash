import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import * as ImagePicker from "expo-image-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import * as DocumentPicker from "expo-document-picker";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppData } from "../state/AppDataContext";
import { colors } from "../theme/colors";
import { ImageReviewModal } from "../components/ImageReviewModal";
import { scheduleExpiryNotifications } from "../services/notifications/expiry";
import {
  exportDatabaseZip,
  parseImportZipFromBase64,
} from "../services/backupZip";

function levelFromItems(count: number): { lv: string; tag: string } {
  if (count >= 61) return { lv: "LV.5", tag: "仓主" };
  if (count >= 31) return { lv: "LV.4", tag: "进阶者" };
  if (count >= 11) return { lv: "LV.3", tag: "熟练收纳" };
  if (count >= 1) return { lv: "LV.2", tag: "见习管家" };
  return { lv: "LV.1", tag: "入门" };
}

const EXPIRY_PRESETS = [7, 30, 60, 90];

function friendlyExportError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e ?? "");
  if (raw.includes("Could not load bundle")) {
    return "无法连接到开发打包服务（Metro）。请在本机运行 npx expo start 并保证设备与电脑在同一网络；若使用独立安装包，请忽略此提示。详情：" + raw;
  }
  return raw || "未知错误";
}

function prettySize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

export function ProfileScreen() {
  const navigation = useNavigation<any>();
  const {
    items,
    containers,
    events,
    refresh,
    expiryWindowDays,
    setExpiryWindowDays,
    lowStockThreshold,
    setLowStockThreshold,
    user,
    updateProfile,
  } = useAppData();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [avatarReviewUri, setAvatarReviewUri] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState(user?.username ?? "");
  const [expiryWindowDraft, setExpiryWindowDraft] = useState(String(expiryWindowDays));
  const [lowStockDraft, setLowStockDraft] = useState(String(lowStockThreshold));
  const [backupText, setBackupText] = useState<string>("");
  const [showBackup, setShowBackup] = useState(false);
  const [importText, setImportText] = useState<string>("");
  const [showImport, setShowImport] = useState(false);

  const level = useMemo(() => levelFromItems(items.length), [items.length]);


  useEffect(() => {
    setExpiryWindowDraft(String(expiryWindowDays));
  }, [expiryWindowDays]);

  useEffect(() => {
    setLowStockDraft(String(lowStockThreshold));
  }, [lowStockThreshold]);


  useEffect(() => {
    if (user?.username != null) setNameDraft(user.username);
  }, [user?.username]);

  const saveDisplayName = async () => {
    try {
      setBusy(true);
      await updateProfile({ username: nameDraft });
    } finally {
      setBusy(false);
    }
  };

  const pickAvatar = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("权限不足", "需要相册权限以设置头像。");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      quality: 0.9,
    });
    if (result.canceled) return;
    const uri = result.assets[0]?.uri;
    if (uri) setAvatarReviewUri(uri);
  };

  const confirmRemoveAvatar = () => {
    if (!user?.avatar_path) return;
    Alert.alert("移除头像", "恢复为默认图标？", [
      { text: "取消", style: "cancel" },
      {
        text: "移除",
        onPress: async () => {
          try {
            setBusy(true);
            await updateProfile({ clearAvatar: true });
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const exportJson = async () => {
    try {
      setBusy(true);
      const db = await import("../db/database");
      const snap = await db.exportSnapshot();
      const json = JSON.stringify(snap, null, 2);
      const path = FileSystem.documentDirectory + "tingstash-backup.json";
      await FileSystem.writeAsStringAsync(path, json, { encoding: FileSystem.EncodingType.UTF8 });
      setBackupText(json);
      setShowBackup(true);
      Alert.alert("备份已生成", "请在下方复制 JSON，或保存到备忘录 / 网盘。");
      return path;
    } catch (e: unknown) {
      Alert.alert("导出失败", friendlyExportError(e));
    } finally {
      setBusy(false);
    }
  };


  const exportZip = async () => {
    try {
      setBusy(true);
      const db = await import("../db/database");
      const snap = await db.exportSnapshot();
      const path = await exportDatabaseZip(snap);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path);
      }
      Alert.alert("ZIP 备份已生成", "已写入本地并触发系统分享（若可用）。");
      return path;
    } catch (e: unknown) {
      Alert.alert("导出失败", friendlyExportError(e));
    } finally {
      setBusy(false);
    }
  };


  const clear = () => {
    Alert.alert("确认清空", "这会删除本地所有物品与事件。", [
      { text: "取消", style: "cancel" },
      {
        text: "清空",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          try {
            const { clearAllData } = await import("../db/database");
            await clearAllData();
            await refresh();
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const saveExpiryWindow = async () => {
    const raw = expiryWindowDraft.replace(/\D/g, "");
    const n = parseInt(raw, 10);
    if (!Number.isFinite(n) || n < 1) {
      Alert.alert("无效数值", "请输入 1～365 之间的整数天数。");
      return;
    }
    try {
      setBusy(true);
      const saved = await setExpiryWindowDays(n);
      setExpiryWindowDraft(String(saved));
      Alert.alert("已保存", `剩余 ≤ ${saved} 天将视为临期（首页与摘要同步）。`);
    } finally {
      setBusy(false);
    }
  };

  const applyPreset = (days: number) => {
    setExpiryWindowDraft(String(days));
  };

  const saveLowStockSettings = async () => {
    const lowRaw = lowStockDraft.replace(/\D/g, "");
    const lowN = lowRaw === "" ? 0 : parseInt(lowRaw, 10);
    if (!Number.isFinite(lowN) || lowN < 0 || lowN > 999) {
      Alert.alert("无效数值", "低库存阈值请输入 0～999（0 表示关闭）。");
      return;
    }
    try {
      setBusy(true);
      const savedLow = await setLowStockThreshold(lowN);
      setLowStockDraft(String(savedLow));
      Alert.alert("已保存", "低库存阈值已更新，首页与通知重建时会使用新值。");
    } finally {
      setBusy(false);
    }
  };

  const doSchedule = async () => {
    try {
      setBusy(true);
      await scheduleExpiryNotifications(items);
      Alert.alert("提醒已刷新", "已重建：PAO 到期提醒 + 次日 9:00 低库存汇总（按当前阈值）。");
    } catch (e: unknown) {
      Alert.alert("提醒创建失败", friendlyExportError(e));
    } finally {
      setBusy(false);
    }
  };

  const doImport = async () => {
    try {
      setBusy(true);
      const parsed = JSON.parse(importText);
      const { importSnapshot } = await import("../db/database");
      await importSnapshot(parsed);
      setShowImport(false);
      setImportText("");
      await refresh();
      Alert.alert("导入成功", "已尽量恢复物品、空间、时间线与相关配置。");
    } catch (e: any) {
      Alert.alert("导入失败", e?.message ?? "未知错误");
    } finally {
      setBusy(false);
    }
  };

  const doImportZip = async () => {
    try {
      setBusy(true);
      const pick = await DocumentPicker.getDocumentAsync({
        copyToCacheDirectory: true,
        type: ["application/zip", "application/x-zip-compressed"],
      });
      if (pick.canceled) return;
      const file = pick.assets?.[0];
      if (!file?.uri) return;
      const b64 = await FileSystem.readAsStringAsync(file.uri, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const parsed = await parseImportZipFromBase64(b64);
      const { importSnapshot } = await import("../db/database");
      await importSnapshot(parsed);
      await refresh();
      Alert.alert("ZIP 导入成功", "已恢复数据与图片文件映射。");
    } catch (e: any) {
      Alert.alert("ZIP 导入失败", e?.message ?? "未知错误");
    } finally {
      setBusy(false);
    }
  };


  return (
    <>
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + 12, paddingBottom: 120, flexGrow: 1 }]}
    >
      <View style={styles.hero}>
        <Text style={styles.heroTitle}>管家设置</Text>
      </View>

      <View style={styles.identityCard}>
        <View style={styles.identityTop}>
          <Pressable
            onPress={() => void pickAvatar()}
            disabled={busy}
            style={({ pressed }) => [styles.avatarRing, pressed && { opacity: 0.9 }]}
            accessibilityRole="button"
            accessibilityLabel="更换头像"
          >
            {user?.avatar_path ? (
              <Image source={{ uri: user.avatar_path }} style={styles.avatarImage} resizeMode="cover" />
            ) : (
              <Text style={styles.avatarEmoji}>👤</Text>
            )}
          </Pressable>
          <View style={styles.identityText}>
            <Text style={styles.fieldLabel}>昵称</Text>
            <View style={styles.nameRow}>
              <TextInput
                value={nameDraft}
                onChangeText={setNameDraft}
                placeholder="怎么称呼你"
                placeholderTextColor={colors.textMuted}
                style={styles.nameInput}
                maxLength={24}
                editable={!busy}
              />
              <Pressable
                onPress={() => void saveDisplayName()}
                disabled={busy || nameDraft.trim() === (user?.username ?? "").trim()}
                style={({ pressed }) => [
                  styles.nameSaveBtn,
                  (busy || nameDraft.trim() === (user?.username ?? "").trim()) && styles.nameSaveBtnDisabled,
                  pressed && !(busy || nameDraft.trim() === (user?.username ?? "").trim()) && styles.nameSaveBtnPressed,
                ]}
              >
                <Text
                  style={[
                    styles.nameSaveText,
                    (busy || nameDraft.trim() === (user?.username ?? "").trim()) && styles.nameSaveTextDisabled,
                  ]}
                >
                  保存
                </Text>
              </Pressable>
            </View>
            {user?.avatar_path ? (
              <Pressable onPress={confirmRemoveAvatar} style={styles.removeAvatarHit}>
                <Text style={styles.removeAvatarText}>移除当前头像</Text>
              </Pressable>
            ) : null}
            <View style={styles.badgeRow}>
              <Text style={styles.levelBadge}>{level.lv}</Text>
              <Text style={styles.tagBadge}>{level.tag}</Text>
            </View>
          </View>
        </View>
        <View style={styles.statRow}>
          <Pressable
            style={({ pressed }) => [styles.statCell, pressed && { opacity: 0.88 }]}
            onPress={() => navigation.navigate("Tabs", { screen: "Warehouse", params: { focusSection: "items" } })}
            accessibilityRole="button"
            accessibilityLabel="前往仓库物品"
          >
            <Text style={styles.statNum}>{items.length}</Text>
            <Text style={styles.statLabel}>物品</Text>
          </Pressable>
          <View style={styles.statDivider} />
          <Pressable
            style={({ pressed }) => [styles.statCell, pressed && { opacity: 0.88 }]}
            onPress={() => navigation.navigate("Tabs", { screen: "Warehouse", params: { focusSection: "containers" } })}
            accessibilityRole="button"
            accessibilityLabel="前往仓库空间"
          >
            <Text style={styles.statNum}>{containers.length}</Text>
            <Text style={styles.statLabel}>空间</Text>
          </Pressable>
          <View style={styles.statDivider} />
          <Pressable
            style={({ pressed }) => [styles.statCell, pressed && { opacity: 0.88 }]}
            onPress={() => navigation.navigate("Timeline")}
            accessibilityRole="button"
            accessibilityLabel="打开时间线事件"
          >
            <Text style={styles.statNum}>{events.length}</Text>
            <Text style={styles.statLabel}>事件</Text>
          </Pressable>
        </View>
      </View>

      <Text style={styles.sectionHeading}>提醒与临期</Text>
      <View style={styles.card}>
        <Text style={styles.cardTitle}>临期关注窗口</Text>
        <View style={styles.presetRow}>
          {EXPIRY_PRESETS.map((d) => (
            <Pressable
              key={d}
              onPress={() => applyPreset(d)}
              style={({ pressed }) => [
                styles.presetChip,
                Number(expiryWindowDraft) === d && styles.presetChipActive,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text
                style={[
                  styles.presetChipText,
                  Number(expiryWindowDraft) === d && styles.presetChipTextActive,
                ]}
              >
                {d} 天
              </Text>
            </Pressable>
          ))}
        </View>
        <TextInput
          value={expiryWindowDraft}
          onChangeText={setExpiryWindowDraft}
          keyboardType="number-pad"
          placeholder="自定义天数"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <Pressable
          disabled={busy}
          onPress={() => void saveExpiryWindow()}
          style={({ pressed }) => [styles.primaryBtn, busy && { opacity: 0.6 }, pressed && !busy && { opacity: 0.9 }]}
        >
          {busy ? (
            <ActivityIndicator color="white" size="small" />
          ) : (
            <Text style={styles.primaryBtnText}>保存窗口</Text>
          )}
        </Pressable>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>低库存</Text>
        <Text style={styles.fieldLabel}>低库存阈值（剩余量）</Text>
        <TextInput
          value={lowStockDraft}
          onChangeText={setLowStockDraft}
          keyboardType="number-pad"
          placeholder="如 3，填 0 关闭"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <Pressable
          disabled={busy}
          onPress={() => void saveLowStockSettings()}
          style={({ pressed }) => [styles.primaryBtn, busy && { opacity: 0.6 }, pressed && !busy && { opacity: 0.9 }]}
        >
          {busy ? (
            <ActivityIndicator color="white" size="small" />
          ) : (
            <Text style={styles.primaryBtnText}>保存阈值</Text>
          )}
        </Pressable>
      </View>

      <View style={styles.card}>
        <Pressable
          disabled={busy}
          onPress={() => navigation.navigate("Achievements")}
          style={({ pressed }) => [styles.menuRow, styles.menuRowBorder, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.menuIcon}>🏅</Text>
          <View style={styles.menuBody}>
            <Text style={styles.menuTitle}>成就与里程碑</Text>
            <Text style={styles.menuSub}>查看已解锁勋章与目标（本地记录）</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>

        <Pressable
          disabled={busy}
          onPress={() => void doSchedule()}
          style={({ pressed }) => [styles.menuRow, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.menuIcon}>🔔</Text>
          <View style={styles.menuBody}>
            <Text style={styles.menuTitle}>重建本地提醒</Text>
            <Text style={styles.menuSub}>PAO 到期 + 次日 9:00 低库存汇总</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </View>

      <Text style={styles.sectionHeading}>数据</Text>
      <View style={styles.card}>
        <Pressable
          disabled={busy}
          onPress={() => void exportZip()}
          style={({ pressed }) => [styles.menuRow, styles.menuRowBorder, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.menuIcon}>🗜️</Text>
          <View style={styles.menuBody}>
            <Text style={styles.menuTitle}>导出 ZIP</Text>
            <Text style={styles.menuSub}>JSON + media 目录，适合完整迁移</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>

        <Pressable
          disabled={busy}
          onPress={() => void exportJson()}
          style={({ pressed }) => [styles.menuRow, styles.menuRowBorder, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.menuIcon}>💾</Text>
          <View style={styles.menuBody}>
            <Text style={styles.menuTitle}>导出 JSON</Text>
            <Text style={styles.menuSub}>含物品、空间、事件（图片为路径）</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>

        {showBackup && (
          <View style={styles.embedPanel}>
            <Text style={styles.embedLabel}>可复制备份</Text>
            <TextInput
              value={backupText}
              onChangeText={setBackupText}
              multiline
              style={styles.textArea}
            />
            <Pressable onPress={() => setShowBackup(false)} style={styles.ghostBtn}>
              <Text style={styles.ghostBtnText}>收起</Text>
            </Pressable>
          </View>
        )}

        <Pressable
          onPress={() => (showImport ? setShowImport(false) : setShowImport(true))}
          style={({ pressed }) => [styles.menuRow, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.menuIcon}>📥</Text>
          <View style={styles.menuBody}>
            <Text style={styles.menuTitle}>从 JSON 导入</Text>
            <Text style={styles.menuSub}>粘贴备份恢复数据</Text>
          </View>
          <Text style={styles.chevron}>{showImport ? "⌄" : "›"}</Text>
        </Pressable>

        {showImport && (
          <View style={styles.embedPanel}>
            <TextInput
              value={importText}
              onChangeText={setImportText}
              multiline
              placeholder="粘贴 JSON…"
              placeholderTextColor={colors.textMuted}
              style={[styles.textArea, { minHeight: 120 }]}
            />
            <View style={styles.importActions}>
              <Pressable onPress={() => setShowImport(false)} style={styles.ghostBtn}>
                <Text style={styles.ghostBtnText}>取消</Text>
              </Pressable>
              <Pressable
                disabled={busy || !importText.trim()}
                onPress={() => void doImport()}
                style={({ pressed }) => [
                  styles.primaryBtnSm,
                  (busy || !importText.trim()) && { opacity: 0.5 },
                  pressed && !(busy || !importText.trim()) && { opacity: 0.9 },
                ]}
              >
                <Text style={styles.primaryBtnText}>导入</Text>
              </Pressable>
            </View>
          </View>
        )}

        <Pressable
          disabled={busy}
          onPress={() => void doImportZip()}
          style={({ pressed }) => [styles.menuRow, styles.menuRowBorder, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.menuIcon}>📦</Text>
          <View style={styles.menuBody}>
            <Text style={styles.menuTitle}>从 ZIP 导入</Text>
            <Text style={styles.menuSub}>从本地选择 backup.zip 一键恢复</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </View>


      <Text style={styles.sectionHeading}>危险操作</Text>
      <View style={[styles.card, styles.dangerCard]}>
        <Pressable
          disabled={busy}
          onPress={clear}
          style={({ pressed }) => [styles.dangerRow, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.menuIcon}>🗑️</Text>
          <View style={styles.menuBody}>
            <Text style={styles.dangerTitle}>清空本地数据</Text>
            <Text style={styles.menuSub}>删除全部物品与事件，不可恢复</Text>
          </View>
        </Pressable>
      </View>
    </ScrollView>
    <ImageReviewModal
      visible={!!avatarReviewUri}
      uri={avatarReviewUri}
      title="确认头像"
      onCancel={() => setAvatarReviewUri(null)}
      onConfirm={async (u) => {
        try {
          setBusy(true);
          await updateProfile({ pickedImageUri: u });
          setAvatarReviewUri(null);
        } catch (e: any) {
          Alert.alert("头像保存失败", e?.message ?? "请重试");
        } finally {
          setBusy(false);
        }
      }}
    />
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.background },
  content: { paddingHorizontal: 16, gap: 14 },
  hero: { marginBottom: 2 },
  heroTitle: { fontSize: 28, fontWeight: "900", color: colors.text, letterSpacing: -0.5 },
  heroSub: { color: colors.textMuted, marginTop: 6, fontSize: 14, fontWeight: "600" },

  identityCard: {
    borderRadius: 24,
    backgroundColor: "rgba(238,242,255,0.95)",
    borderWidth: 1,
    borderColor: "#C7D2FE",
    padding: 18,
    gap: 16,
  },
  identityTop: { flexDirection: "row", alignItems: "flex-start", gap: 16 },
  avatarRing: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "#E0E7FF",
    borderWidth: 3,
    borderColor: "white",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: colors.primaryBlue,
    shadowOpacity: 0.15,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
  },
  avatarImage: { width: 72, height: 72 },
  avatarEmoji: { fontSize: 34 },
  identityText: { flex: 1, gap: 6 },
  fieldLabel: { fontSize: 11, fontWeight: "800", color: colors.textMuted, letterSpacing: 0.5 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  nameInput: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    fontWeight: "700",
    color: colors.text,
    backgroundColor: "white",
  },
  cloudPanel: { paddingVertical: 14 },
  cloudInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    fontWeight: "700",
    color: colors.text,
    backgroundColor: "rgba(255,255,255,0.7)",
  },
  cloudHint: { marginTop: 10, color: colors.textMuted, fontSize: 12, fontWeight: "600" },
  cloudActions: { flexDirection: "row", gap: 10, alignItems: "center", justifyContent: "flex-start", marginTop: 12 },
  menuRowBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#C7D2FE",
    backgroundColor: "rgba(238,242,255,0.75)",
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: "center",
  },
  menuRowBtnText: { color: colors.text, fontWeight: "800" },
  dangerMiniBtn: {
    borderWidth: 1,
    borderColor: "rgba(239,68,68,0.35)",
    backgroundColor: "rgba(254,242,242,0.9)",
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  dangerMiniText: { color: "#B91C1C", fontWeight: "900" },
  cloudFootnote: { marginTop: 12, color: colors.textMuted, fontSize: 12, lineHeight: 16, fontWeight: "600" },
  syncStatusRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 4 },
  syncStatusLabel: { fontSize: 12, fontWeight: "700", color: colors.textMuted },
  syncStatusValue: { fontSize: 12, fontWeight: "800", color: colors.text },
  syncStatusSyncing: { color: colors.primaryBlue },
  syncStatusSuccess: { color: colors.growthGreen },
  syncStatusError: { color: "#B91C1C" },
  lastSyncTime: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  syncError: { fontSize: 11, color: "#B91C1C", marginTop: 2 },
  menuRowBtnDisabled: { opacity: 0.5 },
  /** 昵称旁保存：弱化为次要操作，避免与输入框抢视觉焦点 */
  nameSaveBtn: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: "rgba(255,255,255,0.9)",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  nameSaveBtnDisabled: { opacity: 0.42 },
  nameSaveBtnPressed: { backgroundColor: "#F1F5F9" },
  nameSaveText: { color: "#64748B", fontWeight: "600", fontSize: 13 },
  nameSaveTextDisabled: { color: "#94A3B8" },
  avatarHint: { fontSize: 11, color: colors.textMuted },
  removeAvatarHit: { alignSelf: "flex-start", paddingVertical: 2 },
  removeAvatarText: { fontSize: 12, fontWeight: "700", color: colors.primaryBlue },
  badgeRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  levelBadge: {
    fontSize: 12,
    fontWeight: "900",
    color: colors.primaryBlue,
    backgroundColor: "white",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: "hidden",
  },
  tagBadge: {
    fontSize: 12,
    fontWeight: "800",
    color: colors.growthGreen,
    backgroundColor: "#DCFCE7",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    overflow: "hidden",
  },
  statRow: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.7)",
    borderRadius: 16,
    paddingVertical: 12,
  },
  statCell: { flex: 1, alignItems: "center", gap: 4 },
  statNum: { fontSize: 20, fontWeight: "900", color: colors.text },
  statLabel: { fontSize: 12, fontWeight: "600", color: colors.textMuted },
  statDivider: { width: StyleSheet.hairlineWidth, alignSelf: "stretch", backgroundColor: colors.border },

  sectionHeading: {
    fontSize: 13,
    fontWeight: "800",
    color: colors.textMuted,
    letterSpacing: 0.6,
    marginTop: 4,
    marginBottom: -4,
  },
  card: {
    borderRadius: 22,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 10,
  },
  cardTitle: { fontSize: 15, fontWeight: "800", color: colors.text },
  cardDesc: { fontSize: 12, color: colors.textMuted, lineHeight: 18, marginTop: -4 },
  presetRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: colors.border,
  },
  presetChipActive: {
    backgroundColor: "#E0E7FF",
    borderColor: colors.primaryBlue,
  },
  presetChipText: { fontSize: 13, fontWeight: "700", color: colors.textMuted },
  presetChipTextActive: { color: colors.primaryBlue },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.text,
    backgroundColor: "#F8FAFC",
    marginTop: 4,
  },
  primaryBtn: {
    backgroundColor: colors.primaryBlue,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  primaryBtnSm: {
    backgroundColor: colors.primaryBlue,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 20,
    alignItems: "center",
  },
  primaryBtnText: { color: "white", fontWeight: "900", fontSize: 15 },
  menuRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 4,
  },
  menuRowBorder: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    paddingBottom: 14,
    marginBottom: 4,
  },
  menuIcon: { fontSize: 22, width: 32, textAlign: "center" },
  menuBody: { flex: 1, gap: 2 },
  menuTitle: { fontSize: 16, fontWeight: "800", color: colors.text },
  menuSub: { fontSize: 12, color: colors.textMuted, lineHeight: 17 },
  chevron: { fontSize: 22, color: colors.textMuted, fontWeight: "300" },

  embedPanel: { gap: 10, marginTop: 8 },
  embedLabel: { fontSize: 12, fontWeight: "700", color: colors.textMuted },
  textArea: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 140,
    fontSize: 12,
    color: colors.text,
  },
  ghostBtn: { alignSelf: "flex-start", paddingVertical: 8, paddingHorizontal: 4 },
  ghostBtnText: { color: colors.primaryBlue, fontWeight: "800", fontSize: 14 },
  importActions: { flexDirection: "row", gap: 12, alignItems: "center", justifyContent: "flex-end" },

  dangerCard: { borderColor: "#FECACA", backgroundColor: "#FFFBEB" },
  dangerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  dangerTitle: { fontSize: 16, fontWeight: "800", color: "#B91C1C" },
});
