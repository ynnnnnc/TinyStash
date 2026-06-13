import { useEffect, useState } from "react";
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as SecureStore from "expo-secure-store";
import { useNavigation } from "@react-navigation/native";
import {
  billingModeToItemTypes,
  normalizeStatus,
  parseItemFromImage,
  type ParsedItemDraft,
} from "../services/ai/zhipuVision";
import { applyLocalCorrections } from "../services/ai/localCorrections";
import { colors } from "../theme/colors";
import { ScreenBackBar } from "../components/ScreenBackBar";
import { getMonthlyAiUsageCount, incrementMonthlyAiUsageCount } from "../db/database";
import { inferIconEmojiFromName } from "../utils/iconEmoji";
import { useAppData } from "../state/AppDataContext";
import type { Category } from "../types";

function resolveCategoryId(categories: Category[], hint?: string): number | null {
  const raw = hint?.trim();
  if (!raw) return null;
  const compact = raw.replace(/\s+/g, "");
  const exact = categories.find((c) => c.name.trim() === raw);
  if (exact) return exact.id;
  const loose = categories.find(
    (c) => raw.includes(c.name) || c.name.includes(raw) || compact.includes(c.name.replace(/\s+/g, ""))
  );
  return loose?.id ?? null;
}

/** 将智谱解析结果转为手动填单 initial；`raw` 用于本地纠错学习 */
function initialFromAiDraft(corrected: ParsedItemDraft, raw: ParsedItemDraft, categories: Category[]) {
  const fixedName = corrected.name?.trim() || "未命名物品";
  const fixedPrice = Number.isFinite(corrected.original_price) ? Number(corrected.original_price) : 0;
  const fixedDate = corrected.buy_date?.trim() || new Date().toISOString().slice(0, 10);
  const iconEmoji = corrected.icon_emoji ?? inferIconEmojiFromName(fixedName);
  const { item_type, is_durable } = billingModeToItemTypes(corrected.billing_mode);
  const status = normalizeStatus(corrected.status) ?? "stock";
  const category_id = resolveCategoryId(categories, corrected.category_name);
  return {
    name: fixedName,
    original_price: fixedPrice,
    buy_date: fixedDate,
    icon_emoji: iconEmoji ?? null,
    item_type,
    is_durable,
    status,
    category_id,
    __ai_raw: raw,
  };
}

type AiNavInitial = ReturnType<typeof initialFromAiDraft>;

const ZHIPU_API_KEY_STORE_KEY = "zhipu_api_key";

export function EntryAiScreen() {
  const navigation = useNavigation<any>();
  const { categories } = useAppData();

  const [apiKey, setApiKey] = useState("");
  /** 可多选，批量识图时依次请求模型 */
  const [pickedQueue, setPickedQueue] = useState<Array<{ base64: string; hint: string }>>([]);
  const [batchResults, setBatchResults] = useState<Array<{ draft?: AiNavInitial; error?: string }>>([]);
  const [busy, setBusy] = useState(false);
  const [monthlyUsage, setMonthlyUsage] = useState(0);

  const MONTHLY_SOFT_LIMIT = 120;

  useEffect(() => {
    void (async () => {
      const count = await getMonthlyAiUsageCount();
      setMonthlyUsage(count);
      const storedKey = await SecureStore.getItemAsync(ZHIPU_API_KEY_STORE_KEY);
      if (storedKey) {
        setApiKey(storedKey);
      }
    })();
  }, []);

  const compressToBase64 = async (uri: string) => {
    const manipulated = await ImageManipulator.manipulateAsync(
      uri,
      [{ resize: { width: 1280 } }],
      { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG }
    );
    const info = await FileSystem.getInfoAsync(manipulated.uri);
    const kb = Math.round(((info as { size?: number }).size ?? 0) / 1024);
    const b64 = await FileSystem.readAsStringAsync(manipulated.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    return { base64: b64, hint: `约 ${kb} KB` };
  };

  const selectImages = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("权限不足", "需要访问照片权限以完成截图解析。");
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
      selectionLimit: 12,
      allowsEditing: false,
      quality: 0.9,
    });

    if (result.canceled) return;
    const assets = result.assets ?? [];
    if (assets.length === 0) {
      Alert.alert("选择失败", "未获取到图片。");
      return;
    }

    try {
      setBusy(true);
      setBatchResults([]);
      const next: Array<{ base64: string; hint: string }> = [];
      for (let i = 0; i < assets.length; i++) {
        const uri = assets[i]?.uri;
        if (!uri) continue;
        const { base64, hint } = await compressToBase64(uri);
        next.push({ base64, hint: `第 ${i + 1} 张 ${hint}` });
      }
      setPickedQueue(next);
    } catch {
      Alert.alert("转码失败", "可能是图片太大。可尝试减少张数或截更小图。");
      setPickedQueue([]);
    } finally {
      setBusy(false);
    }
  };

  const runParse = async () => {
    if (pickedQueue.length === 0) {
      Alert.alert("还没有选择图片", "请先选择一张或多张购物截图/小票。");
      return;
    }
    if (!apiKey.trim()) {
      Alert.alert("缺少 API Key", "未配置智谱 API Key，将直接进入可编辑手动填单。");
      navigation.navigate("EntryManual", { initial: undefined });
      return;
    }
    if (monthlyUsage + pickedQueue.length > MONTHLY_SOFT_LIMIT) {
      Alert.alert("本月调用较多", `本月已调用 ${monthlyUsage} 次，本次将用 ${pickedQueue.length} 次，建议分批或改手动录入。`);
    }

    try {
      setBusy(true);
      await SecureStore.setItemAsync(ZHIPU_API_KEY_STORE_KEY, apiKey.trim());

      if (pickedQueue.length === 1) {
        const nextCount = await incrementMonthlyAiUsageCount();
        setMonthlyUsage(nextCount);
        const rawDraft = await parseItemFromImage({ imageBase64: pickedQueue[0].base64, apiKey: apiKey.trim() });
        const draft = await applyLocalCorrections(rawDraft);
        navigation.navigate("EntryManual", {
          initial: initialFromAiDraft(draft, rawDraft, categories),
        });
        setBatchResults([]);
        return;
      }

      const results: Array<{ draft?: AiNavInitial; error?: string }> = [];
      for (const slot of pickedQueue) {
        try {
          const nextCount = await incrementMonthlyAiUsageCount();
          setMonthlyUsage(nextCount);
          const rawDraft = await parseItemFromImage({ imageBase64: slot.base64, apiKey: apiKey.trim() });
          const draft = await applyLocalCorrections(rawDraft);
          results.push({
            draft: initialFromAiDraft(draft, rawDraft, categories),
          });
        } catch {
          results.push({ error: "解析失败，可点「手动填单」补救。" });
        }
      }
      setBatchResults(results);
    } catch {
      Alert.alert("AI 解析失败", "部分或全部未成功，可手动填单。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.container, { paddingTop: 0, paddingBottom: 120, flexGrow: 1 }]}
    >
      <ScreenBackBar />
      <Text style={styles.title}>AI 拍照归仓（薄实现）</Text>

      <View style={styles.card}>
        <Text style={styles.label}>步骤 1：选择图片（支持多选批量识图）</Text>
        <Pressable style={styles.btn} onPress={() => void selectImages()} disabled={busy}>
          <Text style={styles.btnText}>{busy ? "处理中..." : "选择购物截图/小票（可多选）"}</Text>
        </Pressable>
        <Text style={styles.meta}>
          {pickedQueue.length > 0
            ? `已准备 ${pickedQueue.length} 张：${pickedQueue.map((p) => p.hint).join(" · ")}`
            : "尚未选择图片"}
        </Text>
        {pickedQueue.length > 0 ? (
          <Pressable
            style={styles.secondary}
            onPress={() => {
              setPickedQueue([]);
              setBatchResults([]);
            }}
            disabled={busy}
          >
            <Text style={styles.secondaryText}>清空已选</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.label}>步骤 2：输入智谱 API Key（可选）</Text>
        <TextInput
          style={styles.input}
          value={apiKey}
          onChangeText={setApiKey}
          placeholder="留空将直接进入手动填单"
          autoCapitalize="none"
          secureTextEntry
        />
        <Text style={styles.hint}>注意：API Key 必须保密，不要上传到公共仓库。</Text>
        <Text style={styles.hint}>本月 AI 调用：{monthlyUsage} 次（建议控制在 {MONTHLY_SOFT_LIMIT} 次以内）</Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Pressable
            style={styles.secondary}
            onPress={() => {
              void (async () => {
                if (!apiKey.trim()) {
                  Alert.alert("无可保存内容", "请输入 API Key 后再保存。");
                  return;
                }
                await SecureStore.setItemAsync(ZHIPU_API_KEY_STORE_KEY, apiKey.trim());
                Alert.alert("已保存", "API Key 已安全保存到本机，下次无需重复输入。");
              })();
            }}
            disabled={busy}
          >
            <Text style={styles.secondaryText}>保存 Key</Text>
          </Pressable>
          <Pressable
            style={styles.secondary}
            onPress={() => {
              void (async () => {
                await SecureStore.deleteItemAsync(ZHIPU_API_KEY_STORE_KEY);
                setApiKey("");
                Alert.alert("已清除", "本机已删除 API Key。");
              })();
            }}
            disabled={busy}
          >
            <Text style={styles.secondaryText}>清除 Key</Text>
          </Pressable>
        </View>
      </View>

      <Pressable
        style={({ pressed }) => [styles.primary, (busy || pickedQueue.length === 0) && { opacity: 0.6 }, pressed ? { opacity: 0.85 } : null]}
        onPress={() => void runParse()}
        disabled={pickedQueue.length === 0 || busy}
      >
        <Text style={styles.primaryText}>
          {busy ? "解析中..." : pickedQueue.length > 1 ? `批量识别（${pickedQueue.length} 张）` : "识别并预填表单"}
        </Text>
      </Pressable>

      {batchResults.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.label}>批量结果 · 逐条点「编辑并入仓」</Text>
          {batchResults.map((row, idx) => (
            <View key={idx} style={styles.batchRow}>
              {row.error ? (
                <Text style={styles.batchErr}>{row.error}</Text>
              ) : row.draft ? (
                <>
                  <Text style={styles.batchName} numberOfLines={2}>
                    {idx + 1}. {row.draft.name}
                  </Text>
                  <Text style={styles.batchMeta}>¥{row.draft.original_price.toFixed(2)} · {row.draft.buy_date}</Text>
                  <Pressable
                    style={styles.batchBtn}
                    onPress={() =>
                      navigation.navigate("EntryManual", {
                        initial: { ...row.draft },
                      })
                    }
                  >
                    <Text style={styles.batchBtnText}>编辑并入仓</Text>
                  </Pressable>
                </>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}

      <Pressable
        style={styles.secondary}
        onPress={() => navigation.navigate("EntryManual", { initial: undefined })}
        disabled={busy}
      >
        <Text style={styles.secondaryText}>直接手动填单</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { backgroundColor: colors.background },
  container: { padding: 16, gap: 12, backgroundColor: colors.background },
  title: { fontSize: 24, fontWeight: "800", color: colors.text, marginBottom: 4 },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    padding: 14,
    gap: 10,
  },
  label: { fontWeight: "700", color: colors.text },
  btn: { backgroundColor: "#DBEAFE", borderRadius: 14, paddingVertical: 12, alignItems: "center" },
  btnText: { color: colors.primaryBlue, fontWeight: "800" },
  meta: { color: colors.textMuted },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  hint: { color: colors.textMuted, fontSize: 12 },
  primary: { backgroundColor: colors.primaryBlue, borderRadius: 14, paddingVertical: 14, alignItems: "center" },
  primaryText: { color: "white", fontWeight: "900" },
  secondary: { borderRadius: 14, paddingVertical: 12, alignItems: "center", backgroundColor: "#F8FAFC", borderWidth: 1, borderColor: colors.border },
  secondaryText: { color: colors.text, fontWeight: "800" },
  batchRow: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    gap: 6,
    marginBottom: 8,
    backgroundColor: "#F8FAFC",
  },
  batchName: { fontWeight: "800", color: colors.text, fontSize: 15 },
  batchMeta: { color: colors.textMuted, fontSize: 12 },
  batchErr: { color: "#B91C1C", fontSize: 13 },
  batchBtn: { alignSelf: "flex-start", backgroundColor: "#DBEAFE", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  batchBtnText: { color: colors.primaryBlue, fontWeight: "800", fontSize: 13 },
});

