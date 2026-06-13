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
  exportDatabaseZipCompressed,
  parseImportZipFromBase64,
} from "../services/backupZip";
import {
  clearSupabaseConfig,
  getSupabaseConfig,
  setSupabaseConfig,
} from "../services/cloud/supabaseConfig";
import { ensureSignedIn, pullLatestSnapshot, pushSnapshot } from "../services/cloud/sync";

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
    dustDays,
    setDustDays,
    user,
    updateProfile,
  } = useAppData();
  const insets = useSafeAreaInsets();
  const [busy, setBusy] = useState(false);
  const [avatarReviewUri, setAvatarReviewUri] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState(user?.username ?? "");
  const [expiryWindowDraft, setExpiryWindowDraft] = useState(String(expiryWindowDays));
  const [lowStockDraft, setLowStockDraft] = useState(String(lowStockThreshold));
  const [dustDraft, setDustDraft] = useState(String(dustDays));
  const [backupText, setBackupText] = useState<string>("");
  const [showBackup, setShowBackup] = useState(false);
  const [importText, setImportText] = useState<string>("");
  const [showImport, setShowImport] = useState(false);
  const [supabaseUrlDraft, setSupabaseUrlDraft] = useState("");
  const [supabaseAnonDraft, setSupabaseAnonDraft] = useState("");
  const [cloudHint, setCloudHint] = useState<string>("");

  const level = useMemo(() => levelFromItems(items.length), [items.length]);

  useEffect(() => {
    void (async () => {
      const cfg = await getSupabaseConfig();
      if (!cfg) return;
      setSupabaseUrlDraft(cfg.url);
      setSupabaseAnonDraft(cfg.anonKey);
      setCloudHint("已读取本地 Supabase 配置。");
    })();
  }, []);

  useEffect(() => {
    setExpiryWindowDraft(String(expiryWindowDays));
  }, [expiryWindowDays]);

  useEffect(() => {
    setLowStockDraft(String(lowStockThreshold));
  }, [lowStockThreshold]);

  useEffect(() => {
    setDustDraft(String(dustDays));
  }, [dustDays]);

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
      const categories = await db.getCategories();
      const correctionRules = await db.getAllCorrectionRules();
      const payload = {
        version: 2,
        exportedAt: new Date().toISOString(),
        items: snap.items,
        containers: snap.containers,
        events: snap.events,
        batches: snap.batches,
        categories,
        expiryWindowDays,
        lowStockThreshold,
        dustDays,
        correctionRules,
      };
      const json = JSON.stringify(payload, null, 2);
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

  const saveSupabase = async () => {
    const url = (supabaseUrlDraft ?? "").trim();
    const anonKey = (supabaseAnonDraft ?? "").trim();
    if (!url || !anonKey) {
      Alert.alert("配置不完整", "请填写 Supabase Project URL 与 anon key。");
      return;
    }
    try {
      setBusy(true);
      await setSupabaseConfig({ url, anonKey });
      setCloudHint("已保存 Supabase 配置。");
    } catch (e: any) {
      Alert.alert("保存失败", e?.message ?? "未知错误");
    } finally {
      setBusy(false);
    }
  };

  const clearSupabase = async () => {
    Alert.alert("清除云配置", "将清除本机保存的 Supabase URL / anon key。", [
      { text: "取消", style: "cancel" },
      {
        text: "清除",
        style: "destructive",
        onPress: async () => {
          try {
            setBusy(true);
            await clearSupabaseConfig();
            setSupabaseUrlDraft("");
            setSupabaseAnonDraft("");
            setCloudHint("已清除 Supabase 配置。");
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const cloudSignIn = async () => {
    try {
      setBusy(true);
      const r = await ensureSignedIn();
      setCloudHint(`云端已登录（匿名）：${r.userId.slice(0, 8)}…`);
    } catch (e: any) {
      Alert.alert("云登录失败", e?.message ?? "未知错误");
    } finally {
      setBusy(false);
    }
  };

  const cloudPush = async () => {
    try {
      setBusy(true);
      const db = await import("../db/database");
      const snap = await db.exportSnapshot();
      const categories = await db.getCategories();
      const correctionRules = await db.getAllCorrectionRules();
      const payload = {
        version: 3,
        exportedAt: new Date().toISOString(),
        items: snap.items,
        containers: snap.containers,
        events: snap.events,
        batches: snap.batches,
        categories,
        expiryWindowDays,
        lowStockThreshold,
        dustDays,
        correctionRules,
      };
      await pushSnapshot(payload);
      setCloudHint("已上传到云端（生成一条最新快照）。");
      Alert.alert("上传成功", "云端已保存最新快照。");
    } catch (e: any) {
      Alert.alert("上传失败", e?.message ?? "未知错误");
    } finally {
      setBusy(false);
    }
  };

  const cloudPull = async () => {
    try {
      setBusy(true);
      const row = await pullLatestSnapshot();
      if (!row?.payload) {
        Alert.alert("暂无云端快照", "请先在另一台设备/本机上传一次。");
        return;
      }
      setBusy(false);
      Alert.alert(
        "从云端恢复",
        "恢复会清空本地数据并以云端最新快照覆盖。建议先导出 ZIP 备份。",
        [
          { text: "取消", style: "cancel" },
          {
            text: "继续恢复",
            style: "destructive",
            onPress: async () => {
              try {
                setBusy(true);
                const db = await import("../db/database");
                await db.importSnapshot(row.payload);
                await refresh();
                setCloudHint(`已从云端恢复：${new Date(row.created_at).toLocaleString()}`);
                Alert.alert("恢复完成", "已用云端最新快照覆盖本地。");
              } catch (e: any) {
                Alert.alert("恢复失败", e?.message ?? "未知错误");
              } finally {
                setBusy(false);
              }
            },
          },
        ]
      );
    } catch (e: any) {
      Alert.alert("拉取失败", e?.message ?? "未知错误");
    } finally {
      setBusy(false);
    }
  };

  const exportZip = async () => {
    try {
      setBusy(true);
      const db = await import("../db/database");
      const snap = await db.exportSnapshot();
      const categories = await db.getCategories();
      const correctionRules = await db.getAllCorrectionRules();
      const path = await exportDatabaseZip({
        version: 3,
        exportedAt: new Date().toISOString(),
        items: snap.items,
        containers: snap.containers,
        events: snap.events,
        batches: snap.batches,
        categories,
        expiryWindowDays,
        lowStockThreshold,
        dustDays,
        correctionRules,
      });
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

  const exportZipCompressed = async () => {
    try {
      setBusy(true);
      const db = await import("../db/database");
      const snap = await db.exportSnapshot();
      const categories = await db.getCategories();
      const correctionRules = await db.getAllCorrectionRules();
      const path = await exportDatabaseZipCompressed(
        {
          version: 3,
          exportedAt: new Date().toISOString(),
          items: snap.items,
          containers: snap.containers,
          events: snap.events,
          batches: snap.batches,
          categories,
          expiryWindowDays,
          lowStockThreshold,
          dustDays,
          correctionRules,
        },
        { maxWidth: 1280, quality: 0.7 }
      );
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(path);
      }
      Alert.alert(
        "压缩 ZIP 备份已生成",
        "已按 1280px / quality 0.7 压缩图片后打包，通常会明显变小。"
      );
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

  const saveStockDustSettings = async () => {
    const lowRaw = lowStockDraft.replace(/\D/g, "");
    const dustRaw = dustDraft.replace(/\D/g, "");
    const lowN = lowRaw === "" ? 0 : parseInt(lowRaw, 10);
    const dustN = dustRaw === "" ? 0 : parseInt(dustRaw, 10);
    if (!Number.isFinite(lowN) || lowN < 0 || lowN > 999) {
      Alert.alert("无效数值", "低库存阈值请输入 0～999（0 表示关闭）。");
      return;
    }
    if (!Number.isFinite(dustN) || dustN < 0 || dustN > 365) {
      Alert.alert("无效数值", "吃灰天数请输入 0～365（0 表示关闭）。");
      return;
    }
    try {
      setBusy(true);
      const savedLow = await setLowStockThreshold(lowN);
      const savedDust = await setDustDays(dustN);
      setLowStockDraft(String(savedLow));
      setDustDraft(String(savedDust));
      Alert.alert("已保存", "低库存与吃灰阈值已更新，首页与通知重建时会使用新值。");
    } finally {
      setBusy(false);
    }
  };

  const doSchedule = async () => {
    try {
      setBusy(true);
      await scheduleExpiryNotifications(items);
      Alert.alert("提醒已刷新", "已重建：PAO 到期提醒 + 次日 9:00 低库存/吃灰汇总（按当前阈值）。");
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
      if (!parsed?.items || !parsed?.containers || !parsed?.events) {
        throw new Error("备份 JSON 格式不正确：缺少 items/containers/events");
      }
      const { importSnapshot } = await import("../db/database");
      await importSnapshot({
        items: parsed.items,
        containers: parsed.containers,
        events: parsed.events,
        batches: parsed.batches,
        categories: parsed.categories,
        expiryWindowDays: parsed.expiryWindowDays ?? null,
        lowStockThreshold: parsed.lowStockThreshold ?? null,
        dustDays: parsed.dustDays ?? null,
        correctionRules: parsed.correctionRules,
      });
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

  const estimateZip = async () => {
    try {
      setBusy(true);
      const db = await import("../db/database");
      const snap = await db.exportSnapshot();
      const categories = await db.getCategories();
      const correctionRules = await db.getAllCorrectionRules();
      const { estimateZipExportSizeDual } = await import("../services/backupZip");
      const est = await estimateZipExportSizeDual(
        {
          version: 3,
          exportedAt: new Date().toISOString(),
          items: snap.items,
          containers: snap.containers,
          events: snap.events,
          batches: snap.batches,
          categories,
          expiryWindowDays,
          lowStockThreshold,
          dustDays,
          correctionRules,
        },
        { maxWidth: 1280, quality: 0.7 }
      );
      const savedBytes = Math.max(0, est.original.totalBytes - est.compressed.totalBytes);
      const savedPct =
        est.original.totalBytes > 0
          ? Math.round((savedBytes / est.original.totalBytes) * 100)
          : 0;
      Alert.alert(
        "ZIP 导出体积预估",
        [
          `原图 ZIP 约：${prettySize(est.original.totalBytes)}`,
          `- JSON：${prettySize(est.original.jsonBytes)}`,
          `- 图片：${prettySize(est.original.imageBytes)}（${est.original.imageCount} 张）`,
          "",
          `压缩版 ZIP 粗略约：${prettySize(est.compressed.totalBytes)}`,
          `- JSON：${prettySize(est.compressed.jsonBytes)}`,
          `- 图片：${prettySize(est.compressed.imageBytes)}（按 1280px / q0.7 粗估）`,
          "",
          `预计可减少：${prettySize(savedBytes)}（约 ${savedPct}%）`,
          est.original.missingImageCount > 0
            ? `缺失图片：${est.original.missingImageCount} 张（导出会跳过）`
            : "",
          "",
          "说明：压缩版为逐图按 1280px / q0.7 重编码后的估算值，最终 ZIP 体积可能有少量浮动。",
        ]
          .filter(Boolean)
          .join("\n")
      );
    } catch (e: unknown) {
      Alert.alert("预估失败", friendlyExportError(e));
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
        <Text style={styles.heroSub}>本地数据 · 仅保存在本机</Text>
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
            <Text style={styles.avatarHint}>点头像选图 → 可缩放预览 → 点「使用此图」保存</Text>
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
        <Text style={styles.cardDesc}>剩余保质期在多少天内算「临期」（1～365 天）</Text>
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
        <Text style={styles.cardTitle}>低库存 & 吃灰</Text>
        <Text style={styles.cardDesc}>
          低库存：使用中消耗品剩余量 ≤ 阈值时提醒（0 关闭）。吃灰：耐用品已开封但从未「记录使用」，且距开封 ≥
          该天数（0 关闭）。
        </Text>
        <Text style={styles.fieldLabel}>低库存阈值（剩余量）</Text>
        <TextInput
          value={lowStockDraft}
          onChangeText={setLowStockDraft}
          keyboardType="number-pad"
          placeholder="如 3，填 0 关闭"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <Text style={styles.fieldLabel}>吃灰天数（天）</Text>
        <TextInput
          value={dustDraft}
          onChangeText={setDustDraft}
          keyboardType="number-pad"
          placeholder="如 60，填 0 关闭"
          placeholderTextColor={colors.textMuted}
          style={styles.input}
        />
        <Pressable
          disabled={busy}
          onPress={() => void saveStockDustSettings()}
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
            <Text style={styles.menuSub}>PAO 到期 + 次日 9:00 低库存/吃灰汇总</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </View>

      <Text style={styles.sectionHeading}>数据</Text>
      <View style={styles.card}>
        <Pressable
          disabled={busy}
          onPress={() => void estimateZip()}
          style={({ pressed }) => [styles.menuRow, styles.menuRowBorder, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.menuIcon}>📏</Text>
          <View style={styles.menuBody}>
            <Text style={styles.menuTitle}>导出前预估体积</Text>
            <Text style={styles.menuSub}>按当前数据估算 ZIP 总大小与图片占比</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>

        <Pressable
          disabled={busy}
          onPress={() => void exportZip()}
          style={({ pressed }) => [styles.menuRow, styles.menuRowBorder, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.menuIcon}>🗜️</Text>
          <View style={styles.menuBody}>
            <Text style={styles.menuTitle}>导出 ZIP（含图片）</Text>
            <Text style={styles.menuSub}>JSON + media 目录，适合完整迁移</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>

        <Pressable
          disabled={busy}
          onPress={() => void exportZipCompressed()}
          style={({ pressed }) => [styles.menuRow, styles.menuRowBorder, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.menuIcon}>🗜️</Text>
          <View style={styles.menuBody}>
            <Text style={styles.menuTitle}>导出 ZIP（压缩图片版）</Text>
            <Text style={styles.menuSub}>统一压缩到 1280px / quality 0.7 后再打包</Text>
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
            <Text style={styles.menuTitle}>导出 JSON 备份</Text>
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
            <Text style={styles.menuTitle}>从 ZIP 导入（含图片）</Text>
            <Text style={styles.menuSub}>从本地选择 backup.zip 一键恢复</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
      </View>

      <Text style={styles.sectionHeading}>云同步（Supabase · V2.1）</Text>
      <View style={styles.card}>
        <View style={styles.cloudPanel}>
          <Text style={styles.fieldLabel}>SUPABASE PROJECT URL</Text>
          <TextInput
            value={supabaseUrlDraft}
            onChangeText={setSupabaseUrlDraft}
            placeholder="https://xxxxx.supabase.co"
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.cloudInput}
          />
          <Text style={[styles.fieldLabel, { marginTop: 10 }]}>SUPABASE ANON KEY</Text>
          <TextInput
            value={supabaseAnonDraft}
            onChangeText={setSupabaseAnonDraft}
            placeholder="eyJhbGciOi..."
            placeholderTextColor={colors.textMuted}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            style={styles.cloudInput}
          />
          {cloudHint?.trim() ? <Text style={styles.cloudHint}>{cloudHint.trim()}</Text> : null}
          <View style={styles.cloudActions}>
            <Pressable disabled={busy} onPress={() => void saveSupabase()} style={({ pressed }) => [styles.ghostBtn, pressed && { opacity: 0.9 }]}>
              <Text style={styles.ghostBtnText}>保存配置</Text>
            </Pressable>
            <Pressable disabled={busy} onPress={() => void cloudSignIn()} style={({ pressed }) => [styles.primaryBtnSm, pressed && { opacity: 0.9 }]}>
              <Text style={styles.primaryBtnText}>登录</Text>
            </Pressable>
          </View>
          <View style={[styles.cloudActions, { marginTop: 10 }]}>
            <Pressable
              disabled={busy}
              onPress={() => void cloudPush()}
              style={({ pressed }) => [styles.menuRowBtn, pressed && { opacity: 0.9 }]}
            >
              <Text style={styles.menuRowBtnText}>上传到云端（保存快照）</Text>
            </Pressable>
          </View>
          <View style={[styles.cloudActions, { marginTop: 10 }]}>
            <Pressable
              disabled={busy}
              onPress={() => void cloudPull()}
              style={({ pressed }) => [styles.menuRowBtn, pressed && { opacity: 0.9 }]}
            >
              <Text style={styles.menuRowBtnText}>从云端恢复（覆盖本地）</Text>
            </Pressable>
          </View>
          <View style={[styles.cloudActions, { marginTop: 10 }]}>
            <Pressable disabled={busy} onPress={() => void clearSupabase()} style={({ pressed }) => [styles.dangerMiniBtn, pressed && { opacity: 0.9 }]}>
              <Text style={styles.dangerMiniText}>清除云配置</Text>
            </Pressable>
          </View>
          <Text style={styles.cloudFootnote}>
            提示：当前为 V2.1 “快照式同步”（最新一条为准）。增量同步与冲突列表将放到 V2.2。
          </Text>
        </View>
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
