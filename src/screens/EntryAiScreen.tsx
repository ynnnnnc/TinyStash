import { useEffect, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  Platform,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import * as ImageManipulator from "expo-image-manipulator";
import * as SecureStore from "expo-secure-store";
import Constants from "expo-constants";
import { useNavigation } from "@react-navigation/native";
import {
  billingModeToItemTypes,
  normalizeStatus,
  parseItemFromImage,
  type ParsedItemDraft,
} from "../services/ai/zhipuVision";
import { DEFAULT_OLLAMA_MODEL, parseItemFromOllama } from "../services/ai/ollamaVision";
import { applyLocalCorrections } from "../services/ai/localCorrections";
import { colors } from "../theme/colors";
import { ScreenBackBar } from "../components/ScreenBackBar";
import {
  getMonthlyAiUsageCount,
  incrementMonthlyAiUsageCount,
} from "../db/database";
import { inferIconEmojiFromName } from "../utils/iconEmoji";
import { useAppData } from "../state/AppDataContext";
import type { Category } from "../types";

function resolveCategoryId(
  categories: Category[],
  hint?: string,
): number | null {
  const raw = hint?.trim();
  if (!raw) return null;
  const compact = raw.replace(/\s+/g, "");
  const exact = categories.find((c) => c.name.trim() === raw);
  if (exact) return exact.id;
  const loose = categories.find(
    (c) =>
      raw.includes(c.name) ||
      c.name.includes(raw) ||
      compact.includes(c.name.replace(/\s+/g, "")),
  );
  return loose?.id ?? null;
}

/** 将智谱解析结果转为手动填单 initial；`raw` 用于本地纠错学习 */
function initialFromAiDraft(
  corrected: ParsedItemDraft,
  raw: ParsedItemDraft,
  categories: Category[],
) {
  const fixedName = corrected.name?.trim() || "未命名物品";
  const fixedPrice = Number.isFinite(corrected.original_price)
    ? Number(corrected.original_price)
    : 0;
  const fixedDate =
    corrected.buy_date?.trim() || new Date().toISOString().slice(0, 10);
  const iconEmoji = corrected.icon_emoji ?? inferIconEmojiFromName(fixedName);
  const { item_type, is_durable } = billingModeToItemTypes(
    corrected.billing_mode,
  );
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

const ZHIPU_API_KEY_STORE_KEY = "zhipu_api_key";
const OLLAMA_ENDPOINT_STORE_KEY = "ollama_endpoint";

function normalizeImageBase64(value?: string | null): string {
  return (value ?? "")
    .trim()
    .replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "")
    .replace(/\s/g, "");
}

function isModelReadableImage(value: string): boolean {
  // Ollama 可稳定解码 JPEG、PNG、GIF；iPhone 原始 HEIC 不能直接作为 Base64 发送。
  return /^(?:\/9j\/|iVBORw0KGgo|R0lGOD)/.test(value);
}

function getDefaultOllamaEndpoint(): string {
  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants.expoGoConfig as { debuggerHost?: string } | null)?.debuggerHost;
  const host = hostUri?.split(":")[0];
  return host ? `http://${host}:11434` : "http://192.168.1.2:11434";
}

function getAiFailureMessage(
  error: unknown,
  provider: "ollama" | "zhipu",
): { title: string; message: string } {
  const raw = error instanceof Error ? error.message : String(error ?? "");
  if (provider === "ollama") {
    if (/Local model request failed \(404\)/i.test(raw) && !/not found|不存在/i.test(raw)) {
      return {
        title: "本机模型地址不正确",
        message: "地址只填写 http://电脑IP:11434，不要包含 /api/tags 或 /api/chat。",
      };
    }
    if (/model.*not found|模型.*不存在/i.test(raw)) {
      return {
        title: "本机视觉模型未就绪",
        message: "请确认电脑已下载并保留 qwen3-vl:4b，然后重试。",
      };
    }
    if (/Local model endpoint|Local model request|localhost|11434|network|fetch|timeout|网络|连接/i.test(raw)) {
      return {
        title: "无法连接本机模型",
        message: "请确认电脑已启动 Ollama，手机与电脑在同一 Wi-Fi，并检查本机模型地址。",
      };
    }
  }
  if (/401|403|api.?key|authentication|鉴权|密钥/i.test(raw)) {
    return { title: "API Key 无效或无权限", message: "请重新粘贴智谱 API Key，确认该 Key 已开通视觉模型权限。" };
  }
  if (/429|quota|balance|余额|限流|rate.?limit/i.test(raw)) {
    return { title: "调用额度不足或请求过快", message: "请检查智谱账户额度，稍后再试。" };
  }
  if (/404|model|模型/i.test(raw)) {
    return { title: "视觉模型暂不可用", message: "当前请求的视觉模型不可用，请稍后重试。" };
  }
  if (/network|fetch|timeout|网络|连接/i.test(raw)) {
    return { title: "无法连接智谱服务", message: "请检查 iPhone 网络后重试。" };
  }
  if (/missing content/i.test(raw)) {
    return { title: "模型没有返回识别结果", message: "这张图可能不是订单或小票，请换一张更清晰的交易截图。" };
  }
  if (/JSON format/i.test(raw)) {
    return { title: "模型返回格式异常", message: "已收到模型回复，但格式不符合填单要求，请重试。" };
  }
  return { title: "AI 解析失败", message: "请求未完成。请重试；若仍失败，请检查 API Key 与智谱账户状态。" };
}

// 跨平台存储函数
const getApiKey = async (): Promise<string | null> => {
  if (Platform.OS === "web") {
    return localStorage.getItem(ZHIPU_API_KEY_STORE_KEY);
  } else {
    return await SecureStore.getItemAsync(ZHIPU_API_KEY_STORE_KEY);
  }
};

const setApiKeyStorage = async (key: string): Promise<void> => {
  if (Platform.OS === "web") {
    try {
      localStorage.setItem(ZHIPU_API_KEY_STORE_KEY, key);
    } catch (error) {
      throw error;
    }
  } else {
    await SecureStore.setItemAsync(ZHIPU_API_KEY_STORE_KEY, key);
  }
};

const deleteApiKeyStorage = async (): Promise<void> => {
  if (Platform.OS === "web") {
    localStorage.removeItem(ZHIPU_API_KEY_STORE_KEY);
  } else {
    await SecureStore.deleteItemAsync(ZHIPU_API_KEY_STORE_KEY);
  }
};

export function EntryAiScreen() {
  const navigation = useNavigation<any>();
  const { categories } = useAppData();

  const [apiKey, setApiKey] = useState("");
  const [provider, setProvider] = useState<"ollama" | "zhipu">("ollama");
  const [ollamaEndpoint, setOllamaEndpoint] = useState(getDefaultOllamaEndpoint());
  /** 可多选，批量识图时依次请求模型 */
  const [pickedQueue, setPickedQueue] = useState<
    Array<{ base64: string; hint: string }>
  >([]);
  const [busy, setBusy] = useState(false);
  const [monthlyUsage, setMonthlyUsage] = useState(0);

  const MONTHLY_SOFT_LIMIT = 120;

  useEffect(() => {
    void (async () => {
      const count = await getMonthlyAiUsageCount();
      setMonthlyUsage(count);
      const storedKey = await getApiKey();
      if (storedKey) {
        setApiKey(storedKey);
      }
      const storedEndpoint = await SecureStore.getItemAsync(OLLAMA_ENDPOINT_STORE_KEY);
      if (storedEndpoint) setOllamaEndpoint(storedEndpoint);
    })();
  }, []);

  /** 将 iPhone 相册资源统一转为可被本机视觉模型读取的 JPEG Base64。 */
  const compressToBase64 = async (uri: string, pickerBase64?: string | null) => {
    // iOS 相册在要求 base64 时会直接提供 JPEG。优先使用它，避免部分
    // HEIC/云端相册 URI 再经 ImageManipulator 转换时丢失或变成损坏数据。
    const original = normalizeImageBase64(pickerBase64);
    if (isModelReadableImage(original)) {
      const kb = Math.round((original.length * 0.75) / 1024);
      return { base64: original, hint: `约 ${kb} KB` };
    }

    try {
      const manipulated = await ImageManipulator.manipulateAsync(
        uri,
        [{ resize: { height: 1024 } }],
        { compress: 0.5, format: ImageManipulator.SaveFormat.JPEG, base64: true },
      );
      const b64 = normalizeImageBase64(manipulated.base64);
      if (!isModelReadableImage(b64)) throw new Error("Converted image is not readable");
      const kb = Math.round((b64.length * 0.75) / 1024);
      return { base64: b64, hint: `约 ${kb} KB` };
    } catch (compressionError) {
      throw compressionError;
    }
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
      selectionLimit: 4,
      allowsEditing: false,
      quality: 0.9,
      base64: true,
      // 让 iOS 先提供可兼容的图片表示，避免把 HEIC/云端原始资源直接交给模型。
      preferredAssetRepresentationMode:
        Platform.OS === "ios"
          ? ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible
          : undefined,
    });

    if (result.canceled) return;
    const assets = result.assets ?? [];
    if (assets.length === 0) {
      Alert.alert("选择失败", "未获取到图片。");
      return;
    }

    try {
      setBusy(true);
      const next: Array<{ base64: string; hint: string }> = [];
      for (let i = 0; i < assets.length; i++) {
        const asset = assets[i];
        const uri = asset?.uri;
        if (!uri) continue;
        const { base64, hint } = await compressToBase64(uri, asset.base64);
        next.push({ base64, hint: `第 ${i + 1} 张 ${hint}` });
      }
      setPickedQueue((previous) => [...previous, ...next].slice(0, 4));
    } catch {
      Alert.alert("图片处理失败", "请重新选择图片后再试。");
    } finally {
      setBusy(false);
    }
  };

  const takePhoto = async () => {
    if (Platform.OS === "web") {
      Alert.alert("功能不可用", "网页端不支持相机功能，请使用文件选择功能。");
      return;
    }

    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("权限不足", "需要相机权限以拍照归仓。");
      return;
    }

    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      quality: 0.9,
      base64: true,
    });

    if (result.canceled) return;
    const assets = result.assets ?? [];
    if (assets.length === 0) {
      Alert.alert("拍照失败", "未获取到图片。");
      return;
    }

    try {
      setBusy(true);
      const asset = assets[0];
      const uri = asset?.uri;
      if (!uri) {
        Alert.alert("拍照失败", "未获取到图片。");
        setBusy(false);
        return;
      }
      const { base64, hint } = await compressToBase64(uri, asset.base64);
      setPickedQueue((previous) => [...previous, { base64, hint: `拍照 ${hint}` }].slice(0, 4));
    } catch {
      Alert.alert("图片处理失败", "请重新拍照后再试。");
    } finally {
      setBusy(false);
    }
  };

  const runParse = async () => {
    if (pickedQueue.length === 0) {
      Alert.alert("还没有选择图片", "请先选择一张或多张购物截图/小票。");
      return;
    }
    if (provider === "zhipu" && !apiKey.trim()) {
      Alert.alert(
        "缺少 API Key",
        "未配置智谱 API Key，将直接进入可编辑手动填单。",
      );
      navigation.navigate("EntryManual", { initial: undefined });
      return;
    }
    if (monthlyUsage + pickedQueue.length > MONTHLY_SOFT_LIMIT) {
      Alert.alert(
        "本月调用较多",
        `本月已调用 ${monthlyUsage} 次，本次将用 ${pickedQueue.length} 次，建议分批或改手动录入。`,
      );
    }

    try {
      setBusy(true);
      const imageBase64List = pickedQueue.map((slot) => slot.base64);
      const rawDraft = provider === "ollama"
        ? await (async () => {
            const endpoint = ollamaEndpoint.trim();
            await SecureStore.setItemAsync(OLLAMA_ENDPOINT_STORE_KEY, endpoint);
            try {
              return await parseItemFromOllama({
                endpoint,
                imageBase64List,
                model: DEFAULT_OLLAMA_MODEL,
              });
            } catch (firstError) {
              // iPhone 换 Wi-Fi 后可能保留了旧电脑 IP；自动改用当前 Expo 开发机地址重试一次。
              const currentEndpoint = getDefaultOllamaEndpoint();
              if (currentEndpoint === endpoint) throw firstError;
              setOllamaEndpoint(currentEndpoint);
              await SecureStore.setItemAsync(OLLAMA_ENDPOINT_STORE_KEY, currentEndpoint);
              return parseItemFromOllama({
                endpoint: currentEndpoint,
                imageBase64List,
                model: DEFAULT_OLLAMA_MODEL,
              });
            }
          })()
        : await (async () => {
            await setApiKeyStorage(apiKey.trim());
            return parseItemFromImage({ imageBase64List, apiKey: apiKey.trim() });
          })();
      const draft = await applyLocalCorrections(rawDraft);
      const nextCount = await incrementMonthlyAiUsageCount();
      setMonthlyUsage(nextCount);
      navigation.navigate("EntryManual", {
        initial: initialFromAiDraft(draft, rawDraft, categories),
      });
    } catch (error) {
      const failure = getAiFailureMessage(error, provider);
      Alert.alert(failure.title, failure.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.container,
        { paddingTop: 0, paddingBottom: 120, flexGrow: 1 },
      ]}
    >
      <ScreenBackBar />
      <Text style={styles.title}>AI 单据识别</Text>

      <View style={styles.card}>
        <View style={styles.buttonRow}>
          <Pressable
            style={[styles.btn, styles.btnFlex]}
            onPress={() => void takePhoto()}
            disabled={busy}
          >
            <Text style={styles.btnText}>
              {busy ? "处理中..." : "📷 拍一张单据"}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.btn, styles.btnFlex]}
            onPress={() => void selectImages()}
            disabled={busy}
          >
            <Text style={styles.btnText}>
              {busy ? "处理中..." : pickedQueue.length > 0 ? "🖼️ 继续添加" : "🖼️ 从相册选择"}
            </Text>
          </Pressable>
        </View>
        <Text style={styles.meta}>
          {pickedQueue.length > 0 ? `已选 ${pickedQueue.length}/4 张` : ""}
        </Text>
        {pickedQueue.length > 0 ? (
          <Pressable
            style={styles.secondary}
            onPress={() => {
              setPickedQueue([]);
            }}
            disabled={busy}
          >
            <Text style={styles.secondaryText}>清空已选</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.card}>
        <View style={styles.providerRow}>
          <Pressable
            style={[styles.providerBtn, provider === "ollama" && styles.providerBtnActive]}
            onPress={() => setProvider("ollama")}
          >
            <Text style={[styles.providerText, provider === "ollama" && styles.providerTextActive]}>本机模型</Text>
          </Pressable>
          <Pressable
            style={[styles.providerBtn, provider === "zhipu" && styles.providerBtnActive]}
            onPress={() => setProvider("zhipu")}
          >
            <Text style={[styles.providerText, provider === "zhipu" && styles.providerTextActive]}>智谱</Text>
          </Pressable>
        </View>
        {provider === "ollama" ? (
          <>
            <Text style={styles.label}>本机模型地址</Text>
            <TextInput
              style={styles.input}
              value={ollamaEndpoint}
              onChangeText={setOllamaEndpoint}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            <Text style={styles.hint}>{DEFAULT_OLLAMA_MODEL}</Text>
          </>
        ) : (
          <>
            <Text style={styles.label}>智谱 API Key</Text>
            <TextInput
              style={styles.input}
              value={apiKey}
              onChangeText={setApiKey}
              placeholder="留空将直接进入手动填单"
              autoCapitalize="none"
              secureTextEntry
            />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable
                style={styles.secondary}
                onPress={() => {
                  void (async () => {
                    if (!apiKey.trim()) {
                      Alert.alert("无可保存内容", "请输入 API Key 后再保存。");
                      return;
                    }
                    try {
                      await setApiKeyStorage(apiKey.trim());
                      Alert.alert("已保存", "API Key 已保存到本机。");
                    } catch {
                      Alert.alert("保存失败", "无法保存 API Key。 ");
                    }
                  })();
                }}
                disabled={busy}
              >
                <Text style={styles.secondaryText}>保存 Key</Text>
              </Pressable>
              <Pressable
                style={styles.secondary}
                onPress={() => {
                  void deleteApiKeyStorage();
                  setApiKey("");
                }}
                disabled={busy}
              >
                <Text style={styles.secondaryText}>清除 Key</Text>
              </Pressable>
            </View>
          </>
        )}
      </View>

      <Pressable
        style={({ pressed }) => [
          styles.primary,
          (busy || pickedQueue.length === 0) && { opacity: 0.6 },
          pressed ? { opacity: 0.85 } : null,
        ]}
        onPress={() => void runParse()}
        disabled={pickedQueue.length === 0 || busy}
      >
        <Text style={styles.primaryText}>
          {busy
            ? "解析中..."
            : pickedQueue.length > 1
              ? `合并识别 ${pickedQueue.length} 张单据`
              : "识别并预填表单"}
        </Text>
      </Pressable>

      <Pressable
        style={styles.secondary}
        onPress={() =>
          navigation.navigate("EntryManual", { initial: undefined })
        }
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
  title: {
    fontSize: 24,
    fontWeight: "800",
    color: colors.text,
    marginBottom: 4,
  },
  card: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    padding: 14,
    gap: 10,
  },
  label: { fontWeight: "700", color: colors.text },
  providerRow: { flexDirection: "row", gap: 8 },
  providerBtn: { flex: 1, borderRadius: 14, paddingVertical: 11, alignItems: "center", backgroundColor: "#F1F5F9" },
  providerBtnActive: { backgroundColor: "#DBEAFE", borderWidth: 1, borderColor: colors.primaryBlue },
  providerText: { color: colors.textMuted, fontWeight: "800" },
  providerTextActive: { color: colors.primaryBlue },
  btn: {
    backgroundColor: "#DBEAFE",
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: "center",
  },
  btnFlex: { flex: 1 },
  buttonRow: { flexDirection: "row", gap: 8 },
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
  primary: {
    backgroundColor: colors.primaryBlue,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
  },
  primaryText: { color: "white", fontWeight: "900" },
  secondary: {
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: colors.border,
  },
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
  batchBtn: {
    alignSelf: "flex-start",
    backgroundColor: "#DBEAFE",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  batchBtnText: { color: colors.primaryBlue, fontWeight: "800", fontSize: 13 },
});
