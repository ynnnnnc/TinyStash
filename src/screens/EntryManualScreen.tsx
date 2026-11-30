import { useEffect, useMemo, useState } from "react";
import { Alert, Image, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View, Platform } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import * as ImagePicker from "expo-image-picker";
import { useAppData } from "../state/AppDataContext";
import { colors } from "../theme/colors";
import type { Item, ItemStatus } from "../types";
import { canReplenishDuplicate, findDuplicateCandidates } from "../utils/duplicateItemMatch";
import { getItemTypeCode } from "../utils/itemType";
import { CommonActions, useNavigation, useRoute } from "@react-navigation/native";
import { learnFromManualFix } from "../services/ai/localCorrections";
import { ScreenBackBar } from "../components/ScreenBackBar";
import { ImageReviewModal } from "../components/ImageReviewModal";
import { ReplenishSheet } from "../components/ReplenishSheet";
import { addEvent } from "../db/database";
import { statusText } from "../state/status";
import { persistItemImage, deletePersistedItemImage } from "../utils/persistAvatar";
import { clearEntryDraft, loadEntryDraft, saveEntryDraft } from "../features/entry/draftStorage";

function miscTagsToMultiline(raw: string | null | undefined): string {
  if (!raw?.trim()) return "";
  try {
    const j = JSON.parse(raw) as unknown;
    if (Array.isArray(j)) return j.map(String).join("\n");
  } catch {
    /* ignore */
  }
  return raw;
}

/** 入仓可选的代表图标（与实物图二选一）；单行横向滑动可浏览全部 */
const PRESET_ITEM_ICONS = [
  "📱",
  "💻",
  "🖥️",
  "⌚",
  "📷",
  "📹",
  "🎥",
  "🎧",
  "🎮",
  "🕹️",
  "⌨️",
  "🖱️",
  "🖲️",
  "💾",
  "💿",
  "📀",
  "📺",
  "📻",
  "🔌",
  "🔋",
  "💡",
  "🔦",
  "🖨️",
  "📠",
  "☎️",
  "📟",
  "🧭",
  "⏱️",
  "⌛",
  "🛋️",
  "🛏️",
  "🪑",
  "🚪",
  "🪟",
  "🧹",
  "🧽",
  "🧴",
  "🧼",
  "🪥",
  "🧻",
  "🪒",
  "☕",
  "🍵",
  "🍳",
  "🫖",
  "🍶",
  "🥛",
  "🍷",
  "🧊",
  "👕",
  "👔",
  "👗",
  "👟",
  "🧢",
  "👒",
  "👓",
  "🕶️",
  "👜",
  "🧳",
  "💊",
  "🩹",
  "🩺",
  "🧬",
  "⚽",
  "🏀",
  "🎾",
  "🏃",
  "🚴",
  "🛹",
  "🚗",
  "🛵",
  "🛴",
  "🚲",
  "📚",
  "📦",
  "📎",
  "✂️",
  "🔑",
  "📝",
  "📋",
  "🎁",
  "🪴",
  "🧸",
  "🍼",
  "🐕",
  "🐈",
  "🔧",
  "🔨",
  "🪛",
  "⚙️",
];

type EmojiCategoryKey =
  | "digital"
  | "home"
  | "clean"
  | "drink"
  | "wear"
  | "health"
  | "sport"
  | "travel"
  | "office"
  | "tools"
  | "pet"
  | "other";

const EMOJI_CATEGORIES: { key: EmojiCategoryKey; label: string; items: string[] }[] = [
  { key: "digital", label: "数码设备", items: ["📱", "💻", "🖥️", "⌚", "📷", "📹", "🎥", "🎧", "🎮", "🕹️", "⌨️", "🖱️", "🖲️", "🖨️", "📺"] },
  { key: "home", label: "家具家居", items: ["🛋️", "🛏️", "🪑", "🚪", "🪟", "🪴"] },
  { key: "clean", label: "清洁个护", items: ["🧴", "🧼", "🧽", "🧻", "🪥", "🪒"] },
  { key: "drink", label: "餐厨杯具", items: ["☕", "🍵", "🫖", "🍶", "🥛", "🍷", "🍳"] },
  { key: "wear", label: "穿搭配饰", items: ["👕", "👔", "👗", "👟", "🧢", "👒", "👓", "🕶️", "👜"] },
  { key: "health", label: "健康药品", items: ["💊", "🩹", "🩺", "🧬", "🍼"] },
  { key: "sport", label: "运动户外", items: ["⚽", "🏀", "🎾", "🏃", "🚴", "🛹"] },
  { key: "travel", label: "出行交通", items: ["🧳", "🚗", "🛵", "🛴", "🚲"] },
  { key: "office", label: "办公文具", items: ["📚", "📦", "📎", "✂️", "🔑", "📝", "📋"] },
  { key: "tools", label: "工具配件", items: ["🔧", "🔨", "🪛", "⚙️", "🔋", "🔌", "💡", "🔦"] },
  { key: "pet", label: "宠物用品", items: ["🐕", "🐈", "🦴", "🦮"] },
  { key: "other", label: "其他物品", items: ["🎁", "🧸"] },
];

type ManualEntryDraft = {
  name: string;
  price: string;
  buyDate: string;
  itemType: 0 | 1 | 2;
  status: ItemStatus;
  paoMonths: string;
  residualEstimate: string;
  quantityTotal: string;
  serviceValidDays: string;
  unitLabel: string;
  iconEmoji: string | null;
  barcode: string;
  selectedCategoryId: number | null;
  selectedContainerId: number | null;
  emojiCategory: EmojiCategoryKey;
  miscBundle: boolean;
  miscTagsText: string;
  serviceStartDate: string;
};

function todayIsoDate() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function EntryManualScreen() {
  const {
    containers,
    categories,
    items,
    addContainer,
    addCategory,
    addItem,
    updateExistingItem,
    refresh,
    replenishItem,
  } = useAppData();
  const navigation = useNavigation<any>();
  const defaultContainerId = containers[0]?.id ?? null;

  const route = useRoute<any>();
  const afterSaveFocus = route.params?.afterSaveFocus as "items" | "containers" | "wish" | "disposed" | undefined;
  // `?? {}` directly in render creates a new object every time and retriggers the
  // draft-loading effect, which repeatedly resets TextInput state while typing.
  const initial = useMemo(() => route.params?.initial ?? {}, [route.params?.initial]);
  const editItemId: number | undefined = route.params?.itemId;

  const goWarehouseAfterSave = () => {
    const whParams = { focusSection: afterSaveFocus ?? "items" };
    navigation.dispatch(
      CommonActions.reset({
        index: 0,
        routes: [
          {
            name: "Tabs",
            state: {
              routes: [
                { name: "Home" },
                { name: "Warehouse", params: whParams },
                { name: "AddPlaceholder" },
                { name: "Insights" },
                { name: "Me" },
              ],
              index: 1,
            },
          },
        ],
      })
    );
  };
  const aiRaw = initial.__ai_raw;
  const voiceMemoUri = (initial as { __voice_memo_uri?: string }).__voice_memo_uri;

  const [name, setName] = useState<string>(initial.name ?? "");
  const [price, setPrice] = useState<string>(initial.original_price != null ? String(initial.original_price) : "0");
  const [buyDate, setBuyDate] = useState<string>(initial.buy_date ?? todayIsoDate());
  const [itemType, setItemType] = useState<0 | 1 | 2>(() => {
    const v = Number(initial.item_type);
    if (v === 0 || v === 1 || v === 2) return v;
    return initial.is_durable === 0 ? 0 : 1;
  });
  const [status, setStatus] = useState<ItemStatus>((initial.status as ItemStatus) ?? "stock");
  const [paoMonths, setPaoMonths] = useState<string>(
    initial.pao_months != null ? String(initial.pao_months) : "12"
  );
  const [residualEstimate, setResidualEstimate] = useState<string>(
    initial.residual_estimate != null ? String(initial.residual_estimate) : "0"
  );
  const [quantityTotal, setQuantityTotal] = useState<string>(() => {
    const initStatus = initial.status as ItemStatus | undefined;
    const consumableWish = initStatus === "wish" && initial.is_durable === 0;
    if (consumableWish) return "1";
    const initType = Number(initial.item_type);
    const isServiceInit = initType === 2;
    if (!isServiceInit && initial.quantity_total != null) return String(initial.quantity_total);
    return "1";
  });
  /** 服务模式：权益有效总天数（写入 quantity_total） */
  const [serviceValidDays, setServiceValidDays] = useState(() => {
    const initType = Number(initial.item_type);
    if (initType === 2 && initial.quantity_total != null && initial.quantity_total > 0) {
      return String(initial.quantity_total);
    }
    return "";
  });
  const [unitLabel, setUnitLabel] = useState<string>(initial.unit_label ?? "");
  const [imagePath, setImagePath] = useState<string | null>(initial.image_path ?? null);
  /** 选图后进入自由比例裁剪，避免 iOS 系统裁剪强制输出正方形。 */
  const [imageReview, setImageReview] = useState<{
    uri: string;
    width: number;
    height: number;
  } | null>(null);
  const [iconEmoji, setIconEmoji] = useState<string | null>(initial.icon_emoji ?? null);
  const [mediaMode, setMediaMode] = useState<"image" | "preset" | "custom">(
    initial.image_path ? "image" : "preset"
  );
  const [barcode, setBarcode] = useState<string>(initial.barcode ?? "");
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(initial.category_id ?? null);
  const [customCategoryName, setCustomCategoryName] = useState<string>("");
  const [useCustomCategory, setUseCustomCategory] = useState(false);
  const [selectedContainerId, setSelectedContainerId] = useState<number | null>(
    initial.container_id ?? defaultContainerId
  );
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [sheetMode, setSheetMode] = useState<null | "container" | "category">(null);
  const [showCreateSpaceModal, setShowCreateSpaceModal] = useState(false);
  const [showCreateCategoryModal, setShowCreateCategoryModal] = useState(false);
  const [newSpaceName, setNewSpaceName] = useState("");
  const [saving, setSaving] = useState(false);
  const [emojiCategory, setEmojiCategory] = useState<EmojiCategoryKey>("digital");
  const [customEmoji, setCustomEmoji] = useState<string>("");
  const [miscBundle, setMiscBundle] = useState(() => (initial.is_misc_bundle ?? 0) === 1);
  const [miscTagsText, setMiscTagsText] = useState(() => miscTagsToMultiline(initial.misc_tags as string | undefined));
  const [dupModalVisible, setDupModalVisible] = useState(false);
  const [dupTarget, setDupTarget] = useState<Item | null>(null);
  const [disposalRecoveryDraft, setDisposalRecoveryDraft] = useState("");
  const [disposalNoteDraft, setDisposalNoteDraft] = useState("");
  const [serviceStartDate, setServiceStartDate] = useState<string>(initial.service_start_date ?? todayIsoDate());
  const [showServiceDatePicker, setShowServiceDatePicker] = useState(false);

  const existingItem = editItemId ? items.find((i) => i.id === editItemId) : undefined;

  useEffect(() => {
    if (!existingItem || existingItem.status !== "disposed") return;
    setDisposalRecoveryDraft(
      existingItem.disposal_recovery != null && Number.isFinite(Number(existingItem.disposal_recovery))
        ? String(existingItem.disposal_recovery)
        : ""
    );
    setDisposalNoteDraft(existingItem.disposal_note ?? "");
  }, [existingItem?.id, existingItem?.status]);

  useEffect(() => {
    if (!existingItem) return;
    if (getItemTypeCode(existingItem as Item) !== 2) return;
    const d = existingItem.quantity_total;
    if (d != null && Number(d) > 0) setServiceValidDays(String(Math.floor(Number(d))));
    if (existingItem.service_start_date) {
      setServiceStartDate(existingItem.service_start_date);
    }
  }, [existingItem?.id]);

  // Load cached form data on mount (only for new entries without initial data)
  useEffect(() => {
    if (editItemId || Object.keys(initial).length > 0) return;
    void (async () => {
      const cached = await loadEntryDraft<ManualEntryDraft>();
      if (cached) {
        setName(cached.name ?? "");
        setPrice(cached.price ?? "0");
        setBuyDate(cached.buyDate ?? todayIsoDate());
        setItemType(cached.itemType ?? 1);
        setStatus(cached.status ?? "stock");
        setPaoMonths(cached.paoMonths ?? "12");
        setResidualEstimate(cached.residualEstimate ?? "0");
        setQuantityTotal(cached.quantityTotal ?? "1");
        setServiceValidDays(cached.serviceValidDays ?? "");
        setUnitLabel(cached.unitLabel ?? "");
        setIconEmoji(cached.iconEmoji ?? null);
        setBarcode(cached.barcode ?? "");
        setSelectedCategoryId(cached.selectedCategoryId ?? null);
        setSelectedContainerId(cached.selectedContainerId ?? defaultContainerId);
        setEmojiCategory(cached.emojiCategory ?? "digital");
        setMiscBundle(cached.miscBundle ?? false);
        setMiscTagsText(cached.miscTagsText ?? "");
        setServiceStartDate(cached.serviceStartDate ?? todayIsoDate());
      }
    })();
  }, [editItemId, initial, defaultContainerId]);

  // Save form data to cache whenever it changes (only for new entries)
  useEffect(() => {
    if (editItemId || Object.keys(initial).length > 0) return;
    const formData = {
      name,
      price,
      buyDate,
      itemType,
      status,
      paoMonths,
      residualEstimate,
      quantityTotal,
      serviceValidDays,
      unitLabel,
      iconEmoji,
      barcode,
      selectedCategoryId,
      selectedContainerId,
      emojiCategory,
      miscBundle,
      miscTagsText,
      serviceStartDate,
    };
    void saveEntryDraft(formData).catch(() => undefined);
  }, [
    name,
    price,
    buyDate,
    itemType,
    status,
    paoMonths,
    residualEstimate,
    quantityTotal,
    serviceValidDays,
    unitLabel,
    iconEmoji,
    barcode,
    selectedCategoryId,
    selectedContainerId,
    emojiCategory,
    miscBundle,
    miscTagsText,
    serviceStartDate,
    editItemId,
    initial,
  ]);

  const canSave = useMemo(() => name.trim().length > 0 && Number(price) > 0, [name, price]);
  const qtyNum = Math.floor(Number(quantityTotal));
  const unitPreview = unitLabel.trim() || "件";
  const safeQtyNum = Number.isFinite(qtyNum) && qtyNum > 0 ? qtyNum : 0;
  const safePriceNum = Number(price);
  const unitCostPreview =
    safeQtyNum > 0 && Number.isFinite(safePriceNum) && safePriceNum > 0 ? safePriceNum / safeQtyNum : 0;
  const serviceDaysPreview = Math.floor(Number(serviceValidDays.trim()));
  const serviceDailyPreview =
    Number.isFinite(serviceDaysPreview) &&
    serviceDaysPreview > 0 &&
    Number.isFinite(safePriceNum) &&
    safePriceNum > 0
      ? safePriceNum / serviceDaysPreview
      : null;

  const resetNewEntryForm = () => {
    setName("");
    setPrice("0");
    setBuyDate(todayIsoDate());
    setItemType(1);
    setStatus("stock");
    setPaoMonths("12");
    setResidualEstimate("0");
    setQuantityTotal("1");
    setServiceValidDays("");
    setUnitLabel("");
    setImagePath(null);
    setIconEmoji(null);
    setBarcode("");
    setSelectedCategoryId(null);
    setCustomCategoryName("");
    setUseCustomCategory(false);
    setSelectedContainerId(null);
    setMiscBundle(false);
    setMiscTagsText("");
    setDisposalRecoveryDraft("");
    setDisposalNoteDraft("");
  };

  const onSave = async () => {
    if (!canSave) {
      const trimmedName = name.trim();
      if (!trimmedName) {
        Alert.alert("无法保存", "物品名称不能为空。");
        return;
      }
      const parsedPrice = Number(price);
      if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
        Alert.alert("无法保存", "实付价格必须是大于 0 的数字。");
        return;
      }
      Alert.alert("无法保存", "请检查输入是否完整。");
      return;
    }
    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      Alert.alert("输入有误", "价格必须是大于 0 的数字。");
      return;
    }
    const parsedQty = Math.floor(Number(quantityTotal));
    const effectiveType: 0 | 1 | 2 = miscBundle ? 1 : itemType;
    const effectiveDurable: 0 | 1 = effectiveType === 0 ? 0 : 1;
    if (effectiveDurable === 0 && status !== "wish" && status !== "disposed" && (!Number.isFinite(parsedQty) || parsedQty <= 0)) {
      Alert.alert("输入有误", "消耗品数量必须是大于 0 的整数。");
      return;
    }

    const parsedServiceDays = Math.floor(Number(serviceValidDays.trim()));
    if (
      effectiveType === 2 &&
      serviceValidDays.trim() !== "" &&
      (!Number.isFinite(parsedServiceDays) || parsedServiceDays <= 0)
    ) {
      Alert.alert("输入有误", "权益有效天数请填写大于 0 的整数，或留空表示不计算日均平摊。");
      return;
    }

    if (status === "disposed") {
      const recRaw = disposalRecoveryDraft.trim();
      if (recRaw) {
        const recN = Number(recRaw);
        if (!Number.isFinite(recN) || recN < 0) {
          Alert.alert("回血金额无效", "请输入 ≥ 0 的数字，或留空。");
          return;
        }
      }
    }

    const miscTagsJson =
      miscBundle
        ? JSON.stringify(
            miscTagsText
              .split("\n")
              .map((s) => s.trim())
              .filter(Boolean)
          )
        : null;

    const runCreateNewItem = async (categoryId: number | null) => {
      try {
        setSaving(true);
        await addItem({
          name: name.trim(),
          original_price: parsedPrice,
          buy_date: buyDate,
          is_durable: effectiveDurable,
          item_type: effectiveType,
          status,
          image_path: imagePath,
          icon_emoji: imagePath ? null : iconEmoji?.trim() || null,
          barcode: barcode.trim() || null,
          category_id: categoryId,
          container_id: selectedContainerId,
          expected_cpu: null,
          residual_estimate: Number(residualEstimate) || 0,
          pao_months: effectiveType === 0 ? Number(paoMonths) || 12 : null,
          quantity_total:
            effectiveType === 0
              ? status === "wish" || status === "disposed"
                ? 0
                : parsedQty
              : effectiveType === 2
                ? parsedServiceDays > 0
                  ? parsedServiceDays
                  : null
                : null,
          unit_label:
            effectiveType === 0 ? unitLabel.trim() || null : effectiveType === 2 ? unitLabel.trim() || "次" : null,
          is_misc_bundle: miscBundle ? 1 : 0,
          misc_tags: miscTagsJson,
          service_start_date: effectiveType === 2 ? serviceStartDate : null,
          disposal_recovery:
            status === "disposed"
              ? (() => {
                  const t = disposalRecoveryDraft.trim();
                  if (!t) return null;
                  const n = Number(t);
                  return Number.isFinite(n) && n >= 0 ? n : null;
                })()
              : null,
          disposal_note: status === "disposed" ? disposalNoteDraft.trim() || null : null,
        });
        await learnFromManualFix(aiRaw, {
          name: name.trim(),
          buy_date: buyDate,
        });
        await clearEntryDraft();
        resetNewEntryForm();
        goWarehouseAfterSave();

      } catch (e: any) {
        Alert.alert("保存失败", e?.message ?? "未知错误");
      } finally {
        setSaving(false);
      }
    };

    try {
      setSaving(true);
      let categoryId: number | null = selectedCategoryId;
      if (useCustomCategory && customCategoryName.trim()) {
        categoryId = await addCategory(customCategoryName.trim());
      }
      if (editItemId) {
        const qtyForSave =
          effectiveType === 0
            ? status === "wish" || status === "disposed"
              ? 0
              : parsedQty
            : effectiveType === 2
              ? parsedServiceDays > 0
                ? parsedServiceDays
                : null
              : null;
        const wasWish = (initial.status as ItemStatus) === "wish";
        const remForSave =
          effectiveType !== 0
            ? null
            : status === "wish" || status === "disposed"
              ? 0
              : wasWish
                ? Math.max(0, parsedQty)
                : Math.max(0, initial.quantity_remaining ?? parsedQty);
        await updateExistingItem(editItemId, {
          name: name.trim(),
          original_price: parsedPrice,
          buy_date: buyDate,
          is_durable: effectiveDurable,
          item_type: effectiveType,
          status,
          image_path: imagePath,
          icon_emoji: imagePath ? null : iconEmoji?.trim() || null,
          barcode: barcode.trim() || null,
          category_id: categoryId,
          container_id: selectedContainerId,
          residual_estimate: Number(residualEstimate) || 0,
          pao_months: effectiveType === 0 ? Number(paoMonths) || 12 : null,
          quantity_total: qtyForSave,
          quantity_remaining: remForSave,
          unit_label:
            effectiveType === 0 ? unitLabel.trim() || null : effectiveType === 2 ? unitLabel.trim() || "次" : null,
          is_misc_bundle: miscBundle ? 1 : 0,
          misc_tags: miscTagsJson,
          service_start_date: effectiveType === 2 ? serviceStartDate : null,
          disposal_recovery:
            status === "disposed"
              ? (() => {
                  const t = disposalRecoveryDraft.trim();
                  if (!t) return null;
                  const n = Number(t);
                  return Number.isFinite(n) && n >= 0 ? n : null;
                })()
              : (existingItem?.disposal_recovery ?? null),
          disposal_note: status === "disposed" ? disposalNoteDraft.trim() || null : (existingItem?.disposal_note ?? null),
        });
        if (effectiveType === 0 && status !== "wish" && status !== "disposed" && !miscBundle) {
          const db = await import("../db/database");
          await db.ensureConsumableStockBatchIfNeeded(editItemId, {
            quantity_total: parsedQty,
            buy_date: buyDate,
            container_id: selectedContainerId,
            pao_months: Number(paoMonths) || 12,
            unit_label: unitLabel.trim() || null,
            status,
          });
        }
        if (wasWish && status !== "wish") {
          await addEvent(editItemId, "心愿达成", `已从心愿清单转为「${statusText[status]}」，纳入库存管理。`);
        }


        await refresh();
        await learnFromManualFix(aiRaw, {
          name: name.trim(),
          buy_date: buyDate,
        });
        setSaving(false);
        Alert.alert("已更新", "物品信息已更新。");
        navigation.goBack();
        return;
      }

      const shouldCheckDup = !miscBundle && status !== "wish" && status !== "disposed";
      if (shouldCheckDup) {
        const dups = findDuplicateCandidates(items, {
          name: name.trim(),
          barcode: barcode.trim() || null,
        });
        if (dups.length > 1) {
          setSaving(false);
          Alert.alert(
            "多件疑似同款",
            `根据条码或名称匹配到 ${dups.length} 条记录，请核对。也可强制新建独立档案。`,
            [
              { text: "取消", style: "cancel" },
              { text: "仍新建", onPress: () => void runCreateNewItem(categoryId) },
            ]
          );
          return;
        }
        if (dups.length === 1) {
          const only = dups[0];
          const barcodeHint = barcode.trim() ? "（条码一致）" : "（名称相近）";
          if (canReplenishDuplicate(only)) {
            setSaving(false);
            Alert.alert(
              "仓库里已有同款",
              `已存在「${only.name}」${barcodeHint}。这次买回的是给它的补货，还是单独记一件新品？`,
              [
                { text: "取消", style: "cancel" },
                { text: "新建独立物品", onPress: () => void runCreateNewItem(categoryId) },
                {
                  text: "给已有物品补货",
                  onPress: () => {
                    setDupTarget(only);
                    setDupModalVisible(true);
                  },
                },
              ]
            );
            return;
          }
          setSaving(false);
          Alert.alert(
            "已存在类似记录",
            `已有「${only.name}」。仍要再建一条独立档案吗？`,
            [
              { text: "取消", style: "cancel" },
              { text: "仍新建", onPress: () => void runCreateNewItem(categoryId) },
              { text: "查看已有", onPress: () => navigation.navigate("ItemDetail", { itemId: only.id }) },
            ]
          );
          return;
        }
      }

      setSaving(false);
      await runCreateNewItem(categoryId);
    } catch (e: any) {
      Alert.alert("保存失败", e?.message ?? "未知错误");
      setSaving(false);
    }
  };

  const confirmDupReplenish = async (input: { amount: number; finalCost: number | null }) => {
    if (!dupTarget) return;
    try {
      setSaving(true);
      await replenishItem(dupTarget.id, input.amount, input.finalCost, { buyDate: buyDate });
      await learnFromManualFix(aiRaw, {
        name: name.trim(),
        buy_date: buyDate,
      });
      const targetId = dupTarget.id;
      const targetName = dupTarget.name;
      setDupModalVisible(false);
      setDupTarget(null);
      resetNewEntryForm();
      Alert.alert("已补货", `已为「${targetName}」补货 +${input.amount}。`);
      navigation.navigate("ItemDetail", { itemId: targetId });
    } catch (e: any) {
      Alert.alert("补货失败", e?.message ?? "未知错误");
    } finally {
      setSaving(false);
    }
  };

  const selectedCategory = categories.find((c) => c.id === selectedCategoryId);
  const selectedContainer = containers.find((c) => c.id === selectedContainerId);
  const openCategoryPicker = () => setSheetMode("category");

  const pickItemImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("权限不足", "需要相册权限以添加实物图。");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: false,
      quality: 0.9,
    });
    if (result.canceled) return;
    const asset = result.assets[0];
    if (asset?.uri) {
      setImageReview({
        uri: asset.uri,
        width: asset.width || 1,
        height: asset.height || 1,
      });
    }
  };

  const openContainerPicker = () => {
    setSheetMode("container");
  };

  return (
    <>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.container,
          { paddingTop: 0, paddingBottom: Platform.OS === "web" ? 220 : 120, flexGrow: 1 },
        ]}
      >
        <ScreenBackBar />
        <Text style={styles.title}>{editItemId ? "编辑物品" : "手动填单（MVP）"}</Text>
        {voiceMemoUri ? (
          <View style={styles.voiceBanner}>
            <Text style={styles.voiceBannerText}>
              已从「语音记一笔」带入一条本地录音，请补全品名与价格后再保存（当前版本需自行听写转文字）。
            </Text>
          </View>
        ) : null}
        <View style={styles.card}>
        <Text style={styles.label}>物品名称</Text>
        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="如：iPad Pro 2024" />

        <Text style={styles.label}>物品图示（三选一）</Text>
        <View style={styles.mediaModeRow}>
          {(["image", "preset", "custom"] as const).map((mode) => (
            <Pressable
              key={mode}
              style={[styles.mediaModeBtn, mediaMode === mode && styles.mediaModeBtnActive]}
              onPress={() => {
                setMediaMode(mode);
                if (mode === "image") setIconEmoji(null);
                if (mode !== "image") setImagePath(null);
              }}
            >
              <Text style={[styles.mediaModeText, mediaMode === mode && styles.mediaModeTextActive]}>
                {mode === "image" ? "实物图" : mode === "preset" ? "代表图标" : "自定义图标"}
              </Text>
            </Pressable>
          ))}
        </View>
        {imagePath ? (
          <View style={styles.imageWrap}>
            <Image source={{ uri: imagePath }} style={styles.itemImage} resizeMode="contain" />
          </View>
        ) : iconEmoji ? (
          <View style={styles.emojiPreviewBox}>
            <Text style={styles.emojiPreviewText}>{iconEmoji}</Text>
          </View>
        ) : (
          <Text style={styles.imageHint}>可选相册实物图，或下方选一个代表图标（如手机、相机）</Text>
        )}
        {mediaMode === "image" ? (
          <View style={styles.imageActionRow}>
            <Pressable style={styles.imageBtn} onPress={() => void pickItemImage()}>
              <Text style={styles.imageBtnText}>{imagePath ? "更换图片" : "选择图片"}</Text>
            </Pressable>
            {imagePath ? (
            <Pressable style={styles.imageBtnGhost} onPress={async () => {
              await deletePersistedItemImage(imagePath);
              setImagePath(null);
            }}>
              <Text style={styles.imageBtnGhostText}>移除图片</Text>
            </Pressable>
            ) : null}
          </View>
        ) : mediaMode === "preset" ? (
          <>
            <Text style={styles.emojiRowLabel}>代表图标</Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.emojiCategoryRow}
                >
                  {EMOJI_CATEGORIES.map((cat) => {
                    const active = emojiCategory === cat.key;
                    return (
                      <Pressable
                        key={cat.key}
                        style={[styles.emojiCatChip, active ? styles.emojiCatChipActive : null]}
                        onPress={() => setEmojiCategory(cat.key)}
                      >
                        <Text style={[styles.emojiCatText, active ? styles.emojiCatTextActive : null]}>
                          {cat.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
                <View style={styles.emojiGrid}>
                  {EMOJI_CATEGORIES.find((c) => c.key === emojiCategory)?.items.map((emo) => {
                    const active = iconEmoji === emo && !imagePath;
                    return (
                      <Pressable
                        key={`${emojiCategory}-${emo}`}
                        style={[styles.emojiChip, active ? styles.emojiChipActive : null]}
                        onPress={() => {
                          setIconEmoji(emo);
                          setImagePath(null);
                        }}
                      >
                        <Text style={styles.emojiChipText}>{emo}</Text>
                      </Pressable>
                    );
                  })}
                </View>
          </>
        ) : (
          <>
            <Text style={styles.emojiMoreHint}>
              支持输入任意 emoji（如 🍣、🏕️、🪑）。
            </Text>
            <View style={styles.customEmojiRow}>
              <TextInput
                style={styles.customEmojiInput}
                value={customEmoji}
                onChangeText={(text) => {
                  setCustomEmoji(text);
                  const trimmed = text.trim();
                  if (trimmed) {
                    setIconEmoji(trimmed);
                    setImagePath(null);
                  }
                }}
                placeholder="自定义 emoji，如：🍣 / 🏕️ / 🪑"
              />
              {customEmoji.trim().length > 0 ? (
                <Pressable
                  style={styles.customEmojiClear}
                  onPress={() => {
                    setCustomEmoji("");
                setIconEmoji(null);
              }}
            >
              <Text style={styles.customEmojiClearText}>清空</Text>
            </Pressable>
          ) : null}
            </View>
          </>
        )}

        <Text style={styles.label}>实付价格（¥）</Text>
        <TextInput
          style={styles.input}
          value={price}
          onChangeText={setPrice}
          keyboardType="decimal-pad"
          placeholder="如：5999"
        />

        <Text style={styles.label}>条码（可选）</Text>
        <TextInput
          style={styles.input}
          value={barcode}
          onChangeText={setBarcode}
          placeholder="手动输入条码，或通过拍照识别（如商品上的条形码）"
          keyboardType="number-pad"
        />
        <Text style={styles.hintMuted}>条码可用于快速识别和检索物品。可手动输入或后续通过编辑添加。</Text>

        <Text style={styles.label}>购买日期</Text>
        <Pressable style={styles.pickerBtn} onPress={() => setShowDatePicker(true)}>
          <Text style={styles.pickerText}>{buyDate}</Text>
        </Pressable>

        <Text style={styles.label}>入仓空间</Text>
        <Pressable style={styles.pickerBtn} onPress={openContainerPicker}>
          <Text style={styles.pickerText}>{selectedContainer ? selectedContainer.name : "无"}</Text>
        </Pressable>

        <Text style={styles.label}>物品类别</Text>
        <Pressable style={styles.pickerBtn} onPress={openCategoryPicker}>
          <Text style={styles.pickerText}>
            {useCustomCategory
              ? customCategoryName.trim() || "自定义（待输入）"
              : selectedCategory?.name || "无"}
          </Text>
        </Pressable>
        <Text style={styles.label}>记录方式</Text>
        <View style={styles.segmentRow}>
          <Pressable
            onPress={() => {
              setMiscBundle(false);
            }}
            style={[styles.segment, !miscBundle ? styles.segmentActive : null]}
          >
            <Text style={[styles.segmentText, !miscBundle ? styles.segmentTextActive : null]}>常规单品</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setMiscBundle(true);
              setItemType(1);
              if (status === "wish") setStatus("stock");
            }}
            style={[styles.segment, miscBundle ? styles.segmentActive : null]}
          >
            <Text style={[styles.segmentText, miscBundle ? styles.segmentTextActive : null]}>杂物堆</Text>
          </Pressable>
        </View>
        {miscBundle ? (
          <Text style={styles.hintMuted}>
            适合文具抽屉、工具堆等：只记总价+清单标签+位置；计入总资产，不参与批次与优先预警。
          </Text>
        ) : null}

        {miscBundle ? (
          <View style={styles.modePanel}>
            <Text style={styles.modePanelTitle}>杂物堆（打包）</Text>
            <Text style={styles.modePanelHint}>可选填残值；下方清单仅作备忘检索，不拆单品成本。</Text>
            <TextInput
              style={styles.input}
              value={residualEstimate}
              onChangeText={setResidualEstimate}
              keyboardType="decimal-pad"
              placeholder="残值估计（默认 0）"
            />
            <Text style={styles.label}>清单标签（每行一条，可选）</Text>
            <TextInput
              style={[styles.input, styles.miscTagsInput]}
              value={miscTagsText}
              onChangeText={setMiscTagsText}
              multiline
              placeholder={"中性笔 x5\n橡皮 x2"}
            />
          </View>
        ) : (
          <>
            <Text style={styles.label}>计费模式</Text>
            <View style={styles.segmentRow}>
              <Pressable
                onPress={() => setItemType(1)}
                style={[styles.segment, itemType === 1 ? styles.segmentActive : null]}
              >
                <Text style={[styles.segmentText, itemType === 1 ? styles.segmentTextActive : null]}>耐用品（按天）</Text>
              </Pressable>
              <Pressable
                onPress={() => setItemType(0)}
                style={[styles.segment, itemType === 0 ? styles.segmentActive : null]}
              >
                <Text style={[styles.segmentText, itemType === 0 ? styles.segmentTextActive : null]}>易耗品（按量）</Text>
              </Pressable>
              <Pressable
                onPress={() => setItemType(2)}
                style={[styles.segment, itemType === 2 ? styles.segmentActive : null]}
              >
                <Text style={[styles.segmentText, itemType === 2 ? styles.segmentTextActive : null]}>服务（按次）</Text>
              </Pressable>
            </View>

            {itemType === 1 ? (
              <View style={styles.modePanel}>
                <Text style={styles.modePanelTitle}>耐用品模式（按天）</Text>
                <Text style={styles.modePanelHint}>建议填写残值，便于折旧计算更准确。</Text>
                <Text style={styles.modePanelSubHint}>残值是指物品使用一段时间后预计还能卖出的价格（如二手价）。填写后折旧计算会更贴近实际。</Text>
                <TextInput
                  style={styles.input}
                  value={residualEstimate}
                  onChangeText={setResidualEstimate}
                  keyboardType="decimal-pad"
                  placeholder="残值估计（默认 0）"
                />
              </View>
            ) : itemType === 0 ? (
              <View style={styles.modePanel}>
                <Text style={styles.modePanelTitle}>消耗品模式（按量）</Text>
                <Text style={styles.modePanelHint}>价格填写整批总价，支持库存数量与补货管理，开封后按次扣减。</Text>
                <Text style={styles.modePanelSubHint}>适用于：洗发水、牙膏、纸巾等按瓶/包/支使用的物品</Text>
                <TextInput
                  style={styles.input}
                  value={quantityTotal}
                  onChangeText={setQuantityTotal}
                  keyboardType="number-pad"
                  placeholder="入库数量（如 3 瓶）"
                />
                <View style={styles.presetRow}>
                  {["瓶", "包", "支", "片", "盒", "袋"].map((unit) => (
                    <Pressable
                      key={unit}
                      onPress={() => setUnitLabel(unit)}
                      style={({ pressed }) => [styles.presetChip, pressed && { opacity: 0.85 }]}
                    >
                      <Text style={styles.presetChipText}>{unit}</Text>
                    </Pressable>
                  ))}
                </View>
                <TextInput
                  style={styles.input}
                  value={unitLabel}
                  onChangeText={setUnitLabel}
                  placeholder="单位（如：瓶/包/支）"
                />
                <TextInput
                  style={styles.input}
                  value={paoMonths}
                  onChangeText={setPaoMonths}
                  keyboardType="number-pad"
                  placeholder="PAO 月数（例如 12）"
                />
                <View style={styles.previewBox}>
                  <Text style={styles.previewTitle}>入库摘要（消耗品）</Text>
                  <Text style={styles.previewLine}>总价：¥{Number.isFinite(safePriceNum) ? safePriceNum.toFixed(2) : "0.00"}</Text>
                  <Text style={styles.previewLine}>
                    总量：{safeQtyNum > 0 ? safeQtyNum : "?"}
                    {unitPreview}
                  </Text>
                  <Text style={styles.previewLine}>单位成本：¥{unitCostPreview.toFixed(2)}/{unitPreview}</Text>
                  <Text style={styles.previewLine}>开封保质期：{paoMonths ?? "-"} 个月</Text>
                </View>
              </View>
            ) : (
              <View style={styles.modePanel}>
                <Text style={styles.modePanelTitle}>服务模式（按次）</Text>
                <Text style={styles.modePanelHint}>
                  不做库存/批次管理。记录「使用一次」后，单次成本 = 总价 ÷ 累计次数；若填写权益天数，可同时看到「每天最低平摊」（总价÷天数）。
                </Text>
                <Text style={styles.label}>服务开始日期</Text>
                <Pressable style={styles.pickerBtn} onPress={() => setShowServiceDatePicker(true)}>
                  <Text style={styles.pickerText}>{serviceStartDate}</Text>
                </Pressable>
                <Text style={styles.modePanelSubHint}>可补写过去的服务开始日期</Text>
                <Text style={styles.label}>权益有效总天数（可选）</Text>
                <TextInput
                  style={styles.input}
                  value={serviceValidDays}
                  onChangeText={setServiceValidDays}
                  keyboardType="number-pad"
                  placeholder="如年卡填 360 或 365；不填则只显示按次成本"
                />
                <View style={styles.presetRow}>
                  {[180, 360, 365].map((d) => (
                    <Pressable
                      key={d}
                      onPress={() => setServiceValidDays(String(d))}
                      style={({ pressed }) => [styles.presetChip, pressed && { opacity: 0.85 }]}
                    >
                      <Text style={styles.presetChipText}>{d} 天</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={styles.label}>按次单位</Text>
                <TextInput
                  style={styles.input}
                  value={unitLabel}
                  onChangeText={setUnitLabel}
                  placeholder="单位（默认：次，可改为：节/小时/次）"
                />
                {serviceDailyPreview != null ? (
                  <View style={styles.previewBox}>
                    <Text style={styles.previewTitle}>日均平摊（底线）</Text>
                    <Text style={styles.previewLine}>
                      总价 ¥{safePriceNum.toFixed(2)} ÷ {serviceDaysPreview} 天 ≈ ¥{serviceDailyPreview.toFixed(2)}/天
                    </Text>
                    <Text style={styles.previewMuted}>在权益期内「每天都去」时的理论下限；实际按次成本以记录次数为准。</Text>
                  </View>
                ) : null}
              </View>
            )}
          </>
        )}

        <Text style={styles.label}>初始状态</Text>
        <View style={[styles.segmentRow, styles.segmentRowWrap]}>
          <Pressable
            onPress={() => setStatus("stock")}
            style={[styles.segment, status === "stock" ? styles.segmentActive : null]}
          >
            <Text style={[styles.segmentText, status === "stock" ? styles.segmentTextActive : null]}>在库备用</Text>
          </Pressable>
          <Pressable
            onPress={() => setStatus("using")}
            style={[styles.segment, status === "using" ? styles.segmentActive : null]}
          >
            <Text style={[styles.segmentText, status === "using" ? styles.segmentTextActive : null]}>正在使用</Text>
          </Pressable>
          {!miscBundle ? (
            <Pressable
              onPress={() => setStatus("wish")}
              style={[styles.segment, status === "wish" ? styles.segmentActive : null]}
            >
              <Text style={[styles.segmentText, status === "wish" ? styles.segmentTextActive : null]}>心愿</Text>
            </Pressable>
          ) : null}
          {!miscBundle && (!editItemId || existingItem?.status === "disposed") ? (
            <Pressable
              onPress={() => setStatus("disposed")}
              style={[styles.segment, status === "disposed" ? styles.segmentActive : null]}
            >
              <Text style={[styles.segmentText, status === "disposed" ? styles.segmentTextActive : null]}>已处置</Text>
            </Pressable>
          ) : null}
        </View>
        {status === "wish" ? (
          <Text style={styles.hintMuted}>心愿：只记想买/计划入手的物品，不计入库存与批次；购入后在仓库「心愿」里点「已购入」或编辑为在库即可。</Text>
        ) : null}
        {status === "disposed" ? (
          <>
            <Text style={styles.hintMuted}>
              补录处置：物品将直接记入「处置」档案并写入时间线；不计入在用库存。若物品仍在仓库中，请优先在「物品」里对其点「处置」以保留完整过程。
            </Text>
            <Text style={styles.label}>处置回血（可选）</Text>
            <TextInput
              style={styles.input}
              value={disposalRecoveryDraft}
              onChangeText={setDisposalRecoveryDraft}
              keyboardType="decimal-pad"
              placeholder="如二手卖出所得，没有可留空"
              placeholderTextColor={colors.textMuted}
            />
            <Text style={styles.label}>处置备注（可选）</Text>
            <TextInput
              style={[styles.input, { minHeight: 72 }]}
              value={disposalNoteDraft}
              onChangeText={setDisposalNoteDraft}
              multiline
              placeholder="如：赠送、丢失、耗材用尽等"
              placeholderTextColor={colors.textMuted}
            />
          </>
        ) : null}

        <Pressable
          onPress={onSave}
          disabled={!canSave || saving}
          style={({ pressed }) => [
            styles.saveBtn,
            Platform.OS === "web" ? { zIndex: 50, position: "relative" } : null,
            (!canSave || saving) && { opacity: 0.6 },
            pressed ? { opacity: 0.85 } : null,
          ]}
        >
          <Text style={styles.saveBtnText}>
            {saving
              ? "保存中..."
              : status === "disposed"
                ? "保存并记入处置档案"
                : status === "wish"
                  ? "保存并记入心愿"
                  : "保存并入仓"}
          </Text>
        </Pressable>
        </View>
      </ScrollView>
      {Platform.OS === "android" && showDatePicker ? (
        <DateTimePicker
          value={new Date(`${buyDate}T12:00:00`)}
          mode="date"
          display="default"
          onChange={(ev, date) => {
            setShowDatePicker(false);
            if (ev.type === "set" && date) {
              const yyyy = date.getFullYear();
              const mm = String(date.getMonth() + 1).padStart(2, "0");
              const dd = String(date.getDate()).padStart(2, "0");
              setBuyDate(`${yyyy}-${mm}-${dd}`);
            }
          }}
        />
      ) : null}
      {Platform.OS !== "android" ? (
        <Modal visible={showDatePicker} transparent animationType="fade" onRequestClose={() => setShowDatePicker(false)}>
          <Pressable style={styles.sheetMask} onPress={() => setShowDatePicker(false)}>
            <Pressable style={styles.sheetCard} onPress={() => {}}>
              <Text style={styles.sheetTitle}>选择购买日期</Text>
              {Platform.OS === "web" ? (
                <View style={styles.webDateWrap}>
                  {/* @ts-ignore */}
                  <input
                    style={styles.webDateInput}
                    type="date"
                    value={buyDate}
                    onChange={(e: any) => {
                      const next = String(e?.target?.value ?? "");
                      if (next.trim()) setBuyDate(next.trim());
                    }}
                  />
                </View>
              ) : (
                <DateTimePicker
                  value={new Date(`${buyDate}T12:00:00`)}
                  mode="date"
                  display="spinner"
                  onChange={(_, date) => {
                    if (!date) return;
                    const yyyy = date.getFullYear();
                    const mm = String(date.getMonth() + 1).padStart(2, "0");
                    const dd = String(date.getDate()).padStart(2, "0");
                    setBuyDate(`${yyyy}-${mm}-${dd}`);
                  }}
                />
              )}
              <Pressable style={styles.saveBtn} onPress={() => setShowDatePicker(false)}>
                <Text style={styles.saveBtnText}>完成</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
      {Platform.OS === "android" && showServiceDatePicker ? (
        <DateTimePicker
          value={new Date(`${serviceStartDate}T12:00:00`)}
          mode="date"
          display="default"
          onChange={(ev, date) => {
            setShowServiceDatePicker(false);
            if (ev.type === "set" && date) {
              const yyyy = date.getFullYear();
              const mm = String(date.getMonth() + 1).padStart(2, "0");
              const dd = String(date.getDate()).padStart(2, "0");
              setServiceStartDate(`${yyyy}-${mm}-${dd}`);
            }
          }}
        />
      ) : null}
      {Platform.OS !== "android" ? (
        <Modal visible={showServiceDatePicker} transparent animationType="fade" onRequestClose={() => setShowServiceDatePicker(false)}>
          <Pressable style={styles.sheetMask} onPress={() => setShowServiceDatePicker(false)}>
            <Pressable style={styles.sheetCard} onPress={() => {}}>
              <Text style={styles.sheetTitle}>选择服务开始日期</Text>
              {Platform.OS === "web" ? (
                <View style={styles.webDateWrap}>
                  {/* @ts-ignore */}
                  <input
                    style={styles.webDateInput}
                    type="date"
                    value={serviceStartDate}
                    onChange={(e: any) => {
                      const next = String(e?.target?.value ?? "");
                      if (next.trim()) setServiceStartDate(next.trim());
                    }}
                  />
                </View>
              ) : (
                <DateTimePicker
                  value={new Date(`${serviceStartDate}T12:00:00`)}
                  mode="date"
                  display="spinner"
                  onChange={(_, date) => {
                    if (!date) return;
                    const yyyy = date.getFullYear();
                    const mm = String(date.getMonth() + 1).padStart(2, "0");
                    const dd = String(date.getDate()).padStart(2, "0");
                    setServiceStartDate(`${yyyy}-${mm}-${dd}`);
                  }}
                />
              )}
              <Pressable style={styles.saveBtn} onPress={() => setShowServiceDatePicker(false)}>
                <Text style={styles.saveBtnText}>完成</Text>
              </Pressable>
            </Pressable>
          </Pressable>
        </Modal>
      ) : null}
      <Modal visible={sheetMode !== null} transparent animationType="fade" onRequestClose={() => setSheetMode(null)}>
        <Pressable style={styles.sheetMask} onPress={() => setSheetMode(null)}>
          <Pressable style={styles.sheetCard} onPress={() => {}}>
          {sheetMode === "container" ? (
            <>
              <Text style={styles.sheetTitle}>移动到</Text>
              <Text style={styles.sheetSubtitle}>请选择目标空间</Text>
              <ScrollView style={styles.sheetList} contentContainerStyle={styles.sheetListContent}>
                {containers.map((c) => (
                  <Pressable
                    key={c.id}
                    style={[styles.sheetItem, selectedContainerId === c.id ? styles.sheetItemActive : null]}
                    onPress={() => {
                      setSelectedContainerId(c.id);
                      setSheetMode(null);
                    }}
                  >
                    <Text style={styles.sheetItemText}>{c.name}</Text>
                  </Pressable>
                ))}
                <Pressable
                  style={styles.sheetItem}
                  onPress={() => {
                    setSelectedContainerId(null);
                    setSheetMode(null);
                  }}
                >
                  <Text style={styles.sheetItemText}>不指定空间</Text>
                </Pressable>
                <Pressable
                  style={styles.sheetItem}
                  onPress={() => {
                    setSheetMode(null);
                    setShowCreateSpaceModal(true);
                  }}
                >
                  <Text style={styles.sheetItemText}>新建空间</Text>
                </Pressable>
              </ScrollView>
              <Pressable style={styles.sheetCancelBtn} onPress={() => setSheetMode(null)}>
                <Text style={styles.sheetCancelText}>取消</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.sheetTitle}>物品类别</Text>
              <Text style={styles.sheetSubtitle}>请选择分类</Text>
              <ScrollView style={styles.sheetList} contentContainerStyle={styles.sheetListContent}>
                {categories.map((c) => (
                  <Pressable
                    key={c.id}
                    style={[styles.sheetItem, selectedCategoryId === c.id && !useCustomCategory ? styles.sheetItemActive : null]}
                    onPress={() => {
                      setSelectedCategoryId(c.id);
                      setCustomCategoryName("");
                      setUseCustomCategory(false);
                      setSheetMode(null);
                    }}
                  >
                    <Text style={styles.sheetItemText}>{c.name}</Text>
                  </Pressable>
                ))}
                <Pressable
                  style={styles.sheetItem}
                  onPress={() => {
                    setSheetMode(null);
                    setShowCreateCategoryModal(true);
                  }}
                >
                  <Text style={styles.sheetItemText}>新建类别</Text>
                </Pressable>
                <Pressable
                  style={styles.sheetItem}
                  onPress={() => {
                    setSelectedCategoryId(null);
                    setCustomCategoryName("");
                    setUseCustomCategory(false);
                    setSheetMode(null);
                  }}
                >
                  <Text style={styles.sheetItemText}>无</Text>
                </Pressable>
              </ScrollView>
              <Pressable style={styles.sheetCancelBtn} onPress={() => setSheetMode(null)}>
                <Text style={styles.sheetCancelText}>取消</Text>
              </Pressable>
            </>
          )}
          </Pressable>
        </Pressable>
      </Modal>
      <Modal
        visible={showCreateCategoryModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCreateCategoryModal(false)}
      >
        <Pressable style={styles.sheetMask} onPress={() => setShowCreateCategoryModal(false)}>
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <Text style={styles.sheetTitle}>新建类别</Text>
            <Text style={styles.sheetSubtitle}>请输入类别名称</Text>
            <TextInput
              style={styles.sheetInput}
              value={customCategoryName}
              onChangeText={setCustomCategoryName}
              placeholder="例如：镜头"
              autoFocus
            />
            <Pressable
              style={styles.sheetConfirmBtn}
              onPress={async () => {
                const name = customCategoryName.trim();
                if (!name) return;
                const id = await addCategory(name);
                setSelectedCategoryId(id);
                setUseCustomCategory(false);
                setCustomCategoryName("");
                setShowCreateCategoryModal(false);
              }}
            >
              <Text style={styles.sheetConfirmText}>创建并选择</Text>
            </Pressable>
            <Pressable style={styles.sheetCancelBtn} onPress={() => setShowCreateCategoryModal(false)}>
              <Text style={styles.sheetCancelText}>取消</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      <Modal
        visible={showCreateSpaceModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowCreateSpaceModal(false)}
      >
        <Pressable style={styles.sheetMask} onPress={() => setShowCreateSpaceModal(false)}>
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <Text style={styles.sheetTitle}>新建空间</Text>
            <Text style={styles.sheetSubtitle}>请输入空间名称</Text>
            <TextInput
              style={styles.sheetInput}
              value={newSpaceName}
              onChangeText={setNewSpaceName}
              placeholder="例如：书房"
            />
            <Pressable
              style={styles.sheetConfirmBtn}
              onPress={async () => {
                const n = newSpaceName.trim();
                if (!n) return;
                const id = await addContainer(n, "custom");
                setSelectedContainerId(id);
                setNewSpaceName("");
                setShowCreateSpaceModal(false);
              }}
            >
              <Text style={styles.sheetConfirmText}>创建并选择</Text>
            </Pressable>
            <Pressable style={styles.sheetCancelBtn} onPress={() => setShowCreateSpaceModal(false)}>
              <Text style={styles.sheetCancelText}>取消</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
      {dupTarget ? (
        <ReplenishSheet
          visible={dupModalVisible}
          itemName={dupTarget.name}
          unitLabel={(dupTarget.unit_label ?? unitLabel.trim()) || null}
          originalPrice={
            Number.isFinite(Number(price)) && Number(price) > 0 ? Number(price) : dupTarget.original_price
          }
          quantityTotal={dupTarget.quantity_total}
          defaultAmount={String(Math.max(1, Math.floor(Number(quantityTotal)) || 1))}
          busy={saving}
          onClose={() => {
            setDupModalVisible(false);
            setDupTarget(null);
          }}
          onConfirm={confirmDupReplenish}
        />
      ) : null}
      <ImageReviewModal
        visible={!!imageReview}
        uri={imageReview?.uri ?? null}
        width={imageReview?.width}
        height={imageReview?.height}
        title="裁剪实物图"
        onCancel={() => setImageReview(null)}
        onConfirm={async (u) => {
          try {
            // 持久化到 documentDirectory，避免临时文件重启后消失
            const persistedPath = await persistItemImage(u);
            // 如果之前已有图片，删除旧文件释放空间
            await deletePersistedItemImage(imagePath);
            setImagePath(persistedPath);
            setIconEmoji(null);
          } catch {
            // 持久化失败时降级使用原始 URI（至少本次会话内可用）
            setImagePath(u);
            setIconEmoji(null);
          } finally {
            setImageReview(null);
          }
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { backgroundColor: colors.background },
  container: { padding: 16, gap: 12, backgroundColor: colors.background },
  title: { fontSize: 24, fontWeight: "800", color: colors.text },
  voiceBanner: {
    borderRadius: 14,
    backgroundColor: "#EEF2FF",
    borderWidth: 1,
    borderColor: "#C7D2FE",
    padding: 12,
  },
  voiceBannerText: { fontSize: 13, color: colors.text, lineHeight: 19 },
  card: {
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 10,
  },
  label: { fontWeight: "700", color: colors.text, marginTop: 2 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  imageWrap: {
    marginTop: 2,
    width: "100%",
    aspectRatio: 1,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: "hidden",
    backgroundColor: "#F8FAFC",
  },
  itemImage: { width: "100%", height: "100%" },
  imageHint: { color: colors.textMuted, fontSize: 12 },
  imageActionRow: { flexDirection: "row", gap: 10 },
  mediaModeRow: { flexDirection: "row", gap: 8 },
  mediaModeBtn: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: "center",
    backgroundColor: "#F8FAFC",
  },
  mediaModeBtnActive: { borderColor: colors.primaryBlue, backgroundColor: "#DBEAFE" },
  mediaModeText: { color: colors.textMuted, fontSize: 12, fontWeight: "700" },
  mediaModeTextActive: { color: colors.primaryBlue },
  imageBtn: {
    borderRadius: 12,
    backgroundColor: "#DBEAFE",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  imageBtnText: { color: colors.primaryBlue, fontWeight: "700" },
  imageBtnGhost: {
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  imageBtnGhostText: { color: colors.textMuted, fontWeight: "700" },
  emojiPreviewBox: {
    marginTop: 2,
    width: "100%",
    aspectRatio: 1.3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#F8FAFC",
    alignItems: "center",
    justifyContent: "center",
  },
  emojiPreviewText: { fontSize: 72 },
  emojiRowLabel: { fontWeight: "600", color: colors.textMuted, fontSize: 12, marginTop: 4 },
  emojiMoreHint: { fontSize: 11, color: colors.textMuted, marginTop: 4 },
  emojiCategoryRow: { flexDirection: "row", gap: 8, paddingVertical: 6 },
  emojiCatChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  emojiCatChipActive: { borderColor: colors.primaryBlue, backgroundColor: "#DBEAFE" },
  emojiCatText: { fontSize: 12, fontWeight: "700", color: colors.textMuted },
  emojiCatTextActive: { color: colors.primaryBlue },
  emojiGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    paddingVertical: 6,
  },
  emojiChip: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  emojiChipActive: { borderColor: colors.primaryBlue, backgroundColor: "#DBEAFE" },
  emojiChipText: { fontSize: 22 },
  customEmojiRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginTop: 4,
  },
  customEmojiInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
  },
  customEmojiClear: {
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#F1F5F9",
  },
  customEmojiClearText: { fontSize: 12, fontWeight: "700", color: colors.textMuted },
  pickerBtn: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  pickerText: { color: colors.text, fontWeight: "600" },
  segmentRow: { flexDirection: "row", gap: 10 },
  segmentRowWrap: { flexWrap: "wrap" },
  segment: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingVertical: 10,
    alignItems: "center",
    backgroundColor: "#F8FAFC",
  },
  segmentActive: { borderColor: colors.primaryBlue, backgroundColor: "#DBEAFE" },
  segmentText: { color: colors.textMuted, fontWeight: "700" },
  segmentTextActive: { color: colors.primaryBlue },
  hintMuted: { marginTop: 8, fontSize: 12, color: colors.textMuted, lineHeight: 18 },
  miscTagsInput: { minHeight: 96, textAlignVertical: "top" },
  modePanel: {
    marginTop: 2,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#F8FAFC",
    padding: 10,
    gap: 8,
  },
  modePanelTitle: { color: colors.text, fontWeight: "700" },
  modePanelHint: { color: colors.textMuted, fontSize: 12 },
  modePanelSubHint: { color: colors.textMuted, fontSize: 11, lineHeight: 16 },
  saveBtn: {
    marginTop: 8,
    backgroundColor: colors.primaryBlue,
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: "center",
  },
  saveBtnText: { color: "white", fontWeight: "800" },
  sheetMask: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.22)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  sheetCard: {
    backgroundColor: "rgba(248,250,252,0.88)",
    borderRadius: 26,
    padding: 14,
    width: "100%",
    maxWidth: 420,
    gap: 8,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.92)",
    shadowColor: "#0B1220",
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  sheetTitle: { fontSize: 18, fontWeight: "800", color: colors.text, marginBottom: 2 },
  sheetSubtitle: { fontSize: 15, color: "#64748B", marginBottom: 10 },
  sheetItem: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#D8E2EC",
    backgroundColor: "rgba(236,238,242,0.9)",
    paddingHorizontal: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  sheetItemActive: { borderColor: colors.primaryBlue, backgroundColor: "#DBEAFE" },
  sheetItemText: { color: colors.text, fontWeight: "700", fontSize: 17 },
  sheetList: { maxHeight: 360 },
  sheetListContent: { gap: 8, paddingBottom: 4 },
  sheetInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: "white",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  sheetConfirmBtn: {
    marginTop: 2,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    backgroundColor: "#EFF6FF",
    paddingVertical: 10,
    alignItems: "center",
  },
  sheetConfirmText: { color: colors.primaryBlue, fontWeight: "800" },
  sheetCancelBtn: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "rgba(236,238,242,0.9)",
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  sheetCancelText: { color: colors.text, fontWeight: "800", fontSize: 17 },
  previewBox: {
    marginTop: 2,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#F8FAFC",
    padding: 10,
    gap: 4,
  },
  previewTitle: { color: colors.text, fontWeight: "800", fontSize: 12 },
  previewLine: { color: colors.textMuted, fontWeight: "700", fontSize: 12 },
  previewMuted: { color: colors.textMuted, fontSize: 11, lineHeight: 16, fontWeight: "500" },
  presetRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  presetChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  presetChipText: { color: colors.primaryBlue, fontWeight: "700", fontSize: 12 },

  webDateWrap: { width: "100%", minHeight: 160, justifyContent: "center" },
  webDateInput: {
    width: "100%",
    height: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "white",
    paddingHorizontal: 12,
  },
  usageRecordItem: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#F8FAFC",
    padding: 12,
    marginBottom: 8,
    gap: 4,
  },
  usageRecordHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  usageRecordDate: {
    fontWeight: "700",
    color: colors.text,
    fontSize: 14,
  },
  usageRecordDelete: {
    color: "#B91C1C",
    fontSize: 12,
    fontWeight: "700",
  },
  usageRecordNote: {
    color: colors.textMuted,
    fontSize: 12,
  },
  emptyText: {
    color: colors.textMuted,
    fontSize: 14,
    textAlign: "center",
    paddingVertical: 20,
  },
  addUsageSection: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 8,
  },
  secondary: {
    backgroundColor: "#64748B",
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
  },
  secondaryText: { color: "white", fontWeight: "900" },
});
