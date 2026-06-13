import { useEffect, useMemo, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useNavigation, useRoute } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppData } from "../state/AppDataContext";
import { getItemStatusLabel, isConsumableDepleted } from "../state/status";
import { colors } from "../theme/colors";
import { getItemCpu, getServiceDailyFloor } from "../utils/cpu";
import { parseConsumeAmount } from "../utils/consumption";
import type { Item } from "../types";
import { ItemCover } from "../components/ItemCover";
import { DisposeConfirmModal } from "../components/DisposeConfirmModal";
import { toEntryManualInitial } from "../utils/entryManualInitial";
import { itemMatchesQuery } from "../utils/itemSearch";
import { WarehouseItemSwipe } from "../components/WarehouseItemSwipe";
import { getItemTypeCode } from "../utils/itemType";

export function WarehouseScreen() {
  const {
    items,
    containers,
    categories,
    batchSummaries,
    addContainer,
    removeContainer,
    markOpen,
    markUse,
    markStatus,
    undoServiceUse,
    disposeItem,
    move,
    removeItem,
  } = useAppData();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const [section, setSection] = useState<"items" | "containers" | "wish" | "disposed">("items");
  const [listLayout, setListLayout] = useState<"typeBlocks" | "itemCategory">("typeBlocks");
  const [typeTab, setTypeTab] = useState<"all" | "consumable" | "durable" | "service">("all");
  /** 「物品分类」模式下按类别筛选；number 为 categories.id */
  const [categoryFilterKey, setCategoryFilterKey] = useState<"all" | "uncategorized" | number>("all");
  const [listFiltersOpen, setListFiltersOpen] = useState(true);
  /** 物品展示方式：类型分类（三块） / 物品分类（按类别） */
  const [layoutSectionOpen, setLayoutSectionOpen] = useState(true);
  /** 类型筛选（全部 / 耐用品 / 易耗品 / 服务清单） */
  const [typeFilterSectionOpen, setTypeFilterSectionOpen] = useState(true);
  const [query, setQuery] = useState("");
  const [moveSheetVisible, setMoveSheetVisible] = useState(false);
  const [moveItemId, setMoveItemId] = useState<number | null>(null);
  const [disposeTarget, setDisposeTarget] = useState<Item | null>(null);
  const [newSpaceModal, setNewSpaceModal] = useState(false);
  const [newSpaceNameDraft, setNewSpaceNameDraft] = useState("");
  const insets = useSafeAreaInsets();
  const normalizedQuery = query.trim().toLowerCase();

  useEffect(() => {
    const fs = route.params?.focusSection as typeof section | undefined;
    if (fs === "items" || fs === "containers" || fs === "wish" || fs === "disposed") {
      setSection(fs);
      navigation.setParams({ focusSection: undefined } as any);
    }
  }, [route.params, navigation]);

  useEffect(() => {
    if (listLayout !== "itemCategory") setCategoryFilterKey("all");
  }, [listLayout]);

  const containerNameById = useMemo(() => {
    const m = new Map<number, string>();
    containers.forEach((c) => m.set(c.id, c.name));
    return m;
  }, [containers]);
  const filteredItems = normalizedQuery
    ? items.filter((i) =>
        itemMatchesQuery(i, normalizedQuery, {
          containerName: i.container_id != null ? containerNameById.get(i.container_id) : null,
        })
      )
    : items;
  const stockLikeItems = filteredItems.filter((i) => i.status !== "wish" && i.status !== "disposed");
  const durableItems = stockLikeItems.filter((i) => getItemTypeCode(i as any) === 1);
  const consumableItems = stockLikeItems.filter((i) => getItemTypeCode(i as any) === 0);
  const serviceItems = stockLikeItems.filter((i) => getItemTypeCode(i as any) === 2);
  const wishItems = filteredItems.filter((i) => i.status === "wish");
  const disposedItems = filteredItems.filter((i) => i.status === "disposed");
  const stockLikeByTypeTab = useMemo(() => {
    if (typeTab === "all") return stockLikeItems;
    if (typeTab === "durable") return durableItems;
    if (typeTab === "consumable") return consumableItems;
    return serviceItems;
  }, [typeTab, stockLikeItems, durableItems, consumableItems, serviceItems]);
  const durableInTab = useMemo(
    () => stockLikeByTypeTab.filter((i) => getItemTypeCode(i as any) === 1),
    [stockLikeByTypeTab]
  );
  const consumableInTab = useMemo(
    () => stockLikeByTypeTab.filter((i) => getItemTypeCode(i as any) === 0),
    [stockLikeByTypeTab]
  );
  const serviceInTab = useMemo(
    () => stockLikeByTypeTab.filter((i) => getItemTypeCode(i as any) === 2),
    [stockLikeByTypeTab]
  );
  const itemsFilteredForCategoryLayout = useMemo(() => {
    if (categoryFilterKey === "all") return stockLikeItems;
    if (categoryFilterKey === "uncategorized") return stockLikeItems.filter((i) => !i.category_id);
    return stockLikeItems.filter((i) => i.category_id === categoryFilterKey);
  }, [stockLikeItems, categoryFilterKey]);
  const categoryNameById = useMemo(() => {
    const map = new Map<number, string>();
    categories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [categories]);
  const itemsGroupedByCategory = useMemo(() => {
    const groups = new Map<string, Item[]>();
    const source = listLayout === "itemCategory" ? itemsFilteredForCategoryLayout : stockLikeByTypeTab;
    source.forEach((it) => {
      const key = it.category_id ? categoryNameById.get(it.category_id) ?? "未分类" : "未分类";
      const current = groups.get(key) ?? [];
      current.push(it);
      groups.set(key, current);
    });
    return Array.from(groups.entries()).sort((a, b) => {
      if (a[0] === "未分类") return 1;
      if (b[0] === "未分类") return -1;
      return a[0].localeCompare(b[0], "zh-CN");
    });
  }, [listLayout, itemsFilteredForCategoryLayout, stockLikeByTypeTab, categoryNameById]);
  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => a.name.localeCompare(b.name, "zh-CN")),
    [categories]
  );
  const hasUncategorizedItems = useMemo(() => stockLikeItems.some((i) => !i.category_id), [stockLikeItems]);
  const batchSummaryByItemId = useMemo(() => {
    const map = new Map<number, (typeof batchSummaries)[number]>();
    batchSummaries.forEach((s) => map.set(s.item_id, s));
    return map;
  }, [batchSummaries]);

  const promptMove = (itemId: number) => {
    if (!containers.length) {
      Alert.alert("请先创建空间", "你还没有空间。先在上方新增一个房间/柜子。");
      return;
    }
    setMoveItemId(itemId);
    setMoveSheetVisible(true);
  };

  const promptConsume = (item: Item) => {
    const promptFn = (Alert as any).prompt;
    if (typeof promptFn === "function") {
      promptFn(
        "记录消耗",
        `请输入本次消耗量（支持小数，单位：${item.unit_label ?? "件"}）`,
        async (value: string) => {
          const parsed = parseConsumeAmount(value, item.unit_label);
          if (!parsed.ok) {
            Alert.alert("输入无效", parsed.error);
            return;
          }
          await markUse(item.id, parsed.value);
        },
        "plain-text",
        "1"
      );
      return;
    }
    Alert.alert("记录消耗", "当前设备不支持输入弹窗，请在 iOS 端输入消耗量。");
  };

  const openNewSpaceModal = () => {
    setNewSpaceNameDraft("");
    setNewSpaceModal(true);
  };

  const confirmNewSpace = async () => {
    const name = newSpaceNameDraft.trim();
    if (!name) {
      Alert.alert("名称不能为空", "请填写空间名称（如：卫生间、储物柜）。");
      return;
    }
    await addContainer(name, "custom");
    setNewSpaceModal(false);
    setNewSpaceNameDraft("");
  };

  const spaceCards = useMemo(() => {
    const tones = [
      { bg: "#EEF2FF", iconColor: colors.primaryBlue },
      { bg: "#ECFDF3", iconColor: colors.growthGreen },
      { bg: "#F3F4F6", iconColor: "#64748B" },
      { bg: "#FFF7ED", iconColor: "#9A3412" },
    ];

    const pickIcon = (name: string) => {
      if (name.includes("厨")) return "🍳";
      if (name.includes("卫")) return "🧴";
      if (name.includes("卧")) return "🛏️";
      if (name.includes("客")) return "🛋️";
      if (name.includes("储")) return "📦";
      return "🧺";
    };

    return containers.map((container, idx) => {
      const related = stockLikeItems.filter((it) => it.container_id === container.id);
      const durable = related.filter((it) => getItemTypeCode(it as any) === 1).length;
      const consumable = related.filter((it) => getItemTypeCode(it as any) === 0).length;
      const serviceN = related.filter((it) => getItemTypeCode(it as any) === 2).length;
      const tone = tones[idx % tones.length];
      return {
        ...container,
        total: related.length,
        durable,
        consumable,
        serviceN,
        tone,
        icon: pickIcon(container.name),
      };
    });
  }, [containers, stockLikeItems]);

  const visibleSpaceCards = useMemo(() => {
    if (!normalizedQuery) return spaceCards;
    return spaceCards.filter((card) => {
      if (card.name.toLowerCase().includes(normalizedQuery)) return true;
      return items.some(
        (it) =>
          it.container_id === card.id &&
          itemMatchesQuery(it, normalizedQuery, { containerName: card.name })
      );
    });
  }, [spaceCards, normalizedQuery, items]);

  const renderActions = (item: Item) => {
    const type = getItemTypeCode(item as any);
    const isDurable = type === 1;
    const isConsumable = type === 0;
    const isService = type === 2;
    const isUsing = item.status === "using";
    const isStock = item.status === "stock";
    const isWish = item.status === "wish";
    const isDisposed = item.status === "disposed";
    const hasRemaining = (item.quantity_remaining ?? 0) > 0;

    const depleted = isConsumableDepleted(item);

    const deleteBtn = (
      <Pressable
        style={[styles.smallBtn, styles.smallBtnDanger]}
        onPress={() =>
          Alert.alert("删除物品", `确认删除「${item.name}」吗？`, [
            { text: "取消", style: "cancel" },
            {
              text: "删除",
              style: "destructive",
              onPress: () => void removeItem(item.id),
            },
          ])
        }
      >
        <Text style={[styles.smallBtnText, styles.smallBtnTextDanger]}>删除</Text>
      </Pressable>
    );

    const disposeBtn =
      !isWish && !isDisposed ? (
        <Pressable style={[styles.smallBtn, styles.smallBtnWarn]} onPress={() => setDisposeTarget(item)}>
          <Text style={[styles.smallBtnText, styles.smallBtnWarnText]}>处置</Text>
        </Pressable>
      ) : null;

    if (isWish) {
      const openPurchasedEntry = () => {
        navigation.navigate("EntryManual", { itemId: item.id, initial: toEntryManualInitial(item) });
      };
      return (
        <View style={styles.actions}>
          <Pressable
            style={[styles.smallBtn, styles.smallBtnBlue]}
            onPress={() => {
              if (isDurable) void markStatus(item.id, "stock");
              else openPurchasedEntry();
            }}
          >
            <Text style={[styles.smallBtnText, styles.smallBtnTextBlue]}>已购入入仓</Text>
          </Pressable>
          {deleteBtn}
        </View>
      );
    }

    if (isDisposed) {
      return (
        <View style={styles.actions}>
          <Pressable style={[styles.smallBtn, styles.smallBtnBlue]} onPress={() => void markStatus(item.id, "stock")}>
            <Text style={[styles.smallBtnText, styles.smallBtnTextBlue]}>恢复到仓库</Text>
          </Pressable>
          {deleteBtn}
        </View>
      );
    }

    if (isDurable) {
      return (
        <View style={styles.actions}>
          <Pressable style={[styles.smallBtn, styles.smallBtnBlue]} onPress={() => void markUse(item.id)}>
            <Text style={[styles.smallBtnText, styles.smallBtnTextBlue]}>记录使用</Text>
          </Pressable>
          <Pressable style={[styles.smallBtn, styles.smallBtnBlue]} onPress={() => promptMove(item.id)}>
            <Text style={[styles.smallBtnText, styles.smallBtnTextBlue]}>调整位置</Text>
          </Pressable>
          {disposeBtn}
          {deleteBtn}
        </View>
      );
    }

    if (isService) {
      const used = Math.floor(Number(item.usage_count) || 0);
      return (
        <View style={styles.actions}>
          {isUsing ? (
            <Pressable style={[styles.smallBtn, styles.smallBtnBlue]} onPress={() => void markUse(item.id)}>
              <Text style={[styles.smallBtnText, styles.smallBtnTextBlue]}>记录 1 次</Text>
            </Pressable>
          ) : (
            <Pressable style={[styles.smallBtn, styles.smallBtnBlue]} onPress={() => void markStatus(item.id, "using")}>
              <Text style={[styles.smallBtnText, styles.smallBtnTextBlue]}>开始使用</Text>
            </Pressable>
          )}
          {isUsing && used > 0 ? (
            <Pressable
              style={[styles.smallBtn, styles.smallBtnGray]}
              onPress={() =>
                Alert.alert("取消次数", "确认撤销最近 1 次服务记录？", [
                  { text: "取消", style: "cancel" },
                  { text: "撤销 1 次", onPress: () => void undoServiceUse(item.id, 1) },
                ])
              }
            >
              <Text style={[styles.smallBtnText, styles.smallBtnGrayText]}>撤销 1 次</Text>
            </Pressable>
          ) : null}
          <Pressable style={[styles.smallBtn, styles.smallBtnBlue]} onPress={() => promptMove(item.id)}>
            <Text style={[styles.smallBtnText, styles.smallBtnTextBlue]}>调整位置</Text>
          </Pressable>
          {disposeBtn}
          {deleteBtn}
        </View>
      );
    }

    // Consumable: only show "开封" when stock; once using, show "消耗"
    return (
      <View style={styles.actions}>
        {isStock ? (
          <Pressable style={[styles.smallBtn, styles.smallBtnGreen]} onPress={() => void markOpen(item.id)}>
            <Text style={[styles.smallBtnText, styles.smallBtnTextGreen]}>开封</Text>
          </Pressable>
        ) : null}
        {isUsing && hasRemaining ? (
          <Pressable style={[styles.smallBtn, styles.smallBtnGreen]} onPress={() => void promptConsume(item)}>
            <Text style={[styles.smallBtnText, styles.smallBtnTextGreen]}>记录消耗</Text>
          </Pressable>
        ) : null}
        {depleted ? (
          <Pressable
            style={[styles.smallBtn, styles.smallBtnGreen]}
            onPress={() => navigation.navigate("ItemDetail", { itemId: item.id, openReplenish: true })}
          >
            <Text style={[styles.smallBtnText, styles.smallBtnTextGreen]}>补货</Text>
          </Pressable>
        ) : null}
        <Pressable style={[styles.smallBtn, styles.smallBtnGreen]} onPress={() => promptMove(item.id)}>
          <Text style={[styles.smallBtnText, styles.smallBtnTextGreen]}>调整位置</Text>
        </Pressable>
        {disposeBtn}
        {deleteBtn}
      </View>
    );
  };

  const renderItemCard = (it: Item) => (
    <WarehouseItemSwipe
      key={it.id}
      item={it}
      onMarkOpen={(id) => void markOpen(id)}
      onMarkUse={(id, amt) => void markUse(id, amt)}
      onPromptConsume={promptConsume}
      onReplenish={(item) => navigation.navigate("ItemDetail", { itemId: item.id, openReplenish: true })}
    >
    <View style={styles.categoryItem}>
      <View style={styles.itemTopRow}>
        <View style={styles.itemLeft}>
          <View style={styles.itemLeftRow}>
            <Pressable
              onPress={() => navigation.navigate("ItemDetail", { itemId: it.id })}
              style={styles.coverHit}
              hitSlop={6}
            >
              <ItemCover imagePath={it.image_path} iconEmoji={it.icon_emoji} size={44} />
            </Pressable>
            <View style={styles.itemTextCol}>
              <Pressable onPress={() => navigation.navigate("ItemDetail", { itemId: it.id })}>
                <Text style={styles.categoryItemName}>{it.name}</Text>
              </Pressable>
              <Text style={styles.categoryItemMeta}>
                {(it.is_misc_bundle ?? 0) === 1 ? "杂物堆 · " : ""}
                {getItemStatusLabel(it)} ·{" "}
                {getItemTypeCode(it as any) === 1
                  ? "日均模式"
                  : getItemTypeCode(it as any) === 2
                    ? `服务清单（按次） · 已用 ${Math.floor(Number(it.usage_count) || 0)} 次`
                    : `剩余: ${Math.max(0, it.quantity_remaining ?? 0)}/${Math.max(0, it.quantity_total ?? 0)}${it.unit_label ?? "件"}`}
              </Text>
              {it.status === "disposed" ? (
                <Text style={styles.disposedSummary}>
                  终身小结：陪伴约{" "}
                  {Math.max(
                    1,
                    Math.floor((Date.now() - new Date(it.buy_date).getTime()) / (1000 * 60 * 60 * 24)) + 1
                  )}{" "}
                  天 · 投入 ¥{it.original_price.toFixed(2)}
                  {it.disposal_recovery != null && Number.isFinite(it.disposal_recovery)
                    ? ` · 回血 ¥${Number(it.disposal_recovery).toFixed(2)}`
                    : ""}
                  {it.disposal_note?.trim() ? ` · ${it.disposal_note.trim()}` : ""}
                </Text>
              ) : null}
              {getItemTypeCode(it as any) === 0 ? (
                <View style={styles.batchMetaRow}>
                  <Text style={styles.batchTag}>批次: {batchSummaryByItemId.get(it.id)?.batch_count ?? 0}</Text>
                  {batchSummaryByItemId.get(it.id)?.active_batch_label ? (
                    <Text style={styles.batchHint}>
                      当前 {batchSummaryByItemId.get(it.id)?.active_batch_label} · 剩余{" "}
                      {batchSummaryByItemId.get(it.id)?.active_batch_remaining}/{batchSummaryByItemId.get(it.id)?.active_batch_total}
                      {it.unit_label ?? "件"}
                    </Text>
                  ) : (
                    <Text style={styles.batchHint}>暂无可用批次</Text>
                  )}
                </View>
              ) : null}
            </View>
          </View>
        </View>
        <View style={styles.itemCostBox}>
          <Text style={[styles.itemCostLabel, getItemTypeCode(it as any) === 1 ? styles.costBlue : styles.costGreen]}>
            {getItemTypeCode(it as any) === 1 ? "日均成本" : getItemTypeCode(it as any) === 2 ? "按次成本" : "单位成本"}
          </Text>
          <Text
            numberOfLines={1}
            ellipsizeMode="clip"
            style={[styles.itemCostValue, getItemTypeCode(it as any) === 1 ? styles.costBlue : styles.costGreen]}
          >
            ¥{getItemCpu(it).toFixed(2)}
            {getItemTypeCode(it as any) === 1 ? "/天" : `/${it.unit_label ?? "次"}`}
          </Text>
          {getItemTypeCode(it as any) === 2 && getServiceDailyFloor(it) != null ? (
            <Text style={styles.itemCostFloor} numberOfLines={2}>
              日均平摊 ¥{getServiceDailyFloor(it)!.toFixed(2)}/天
              {it.quantity_total != null && it.quantity_total > 0 ? `（${it.quantity_total}天）` : ""}
            </Text>
          ) : null}
        </View>
      </View>
      {renderActions(it)}
    </View>
    </WarehouseItemSwipe>
  );

  return (
    <>
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.container, { paddingTop: insets.top + 8, paddingBottom: 120, flexGrow: 1 }]}
    >
      <Text style={styles.title}>数字仓库</Text>
      <View style={styles.sectionRow}>
        <Pressable
          style={[styles.sectionBtn, section === "items" && styles.sectionBtnActive]}
          onPress={() => setSection("items")}
        >
          <Text style={[styles.sectionText, section === "items" && styles.sectionTextActive]}>物品</Text>
        </Pressable>
        <Pressable
          style={[styles.sectionBtn, section === "containers" && styles.sectionBtnActive]}
          onPress={() => setSection("containers")}
        >
          <Text style={[styles.sectionText, section === "containers" && styles.sectionTextActive]}>容器</Text>
        </Pressable>
        <Pressable
          style={[styles.sectionBtn, section === "wish" && styles.sectionBtnActive]}
          onPress={() => setSection("wish")}
        >
          <Text style={[styles.sectionText, section === "wish" && styles.sectionTextActive]}>心愿</Text>
        </Pressable>
        <Pressable
          style={[styles.sectionBtn, section === "disposed" && styles.sectionBtnActive]}
          onPress={() => setSection("disposed")}
        >
          <Text style={[styles.sectionText, section === "disposed" && styles.sectionTextActive]}>处置</Text>
        </Pressable>
      </View>
      <View style={styles.searchWrap}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="搜索：名称 / 条码 / 空间 / 杂物清单"
          style={styles.searchInput}
        />
        {query.trim().length > 0 ? (
          <Pressable style={styles.searchClearBtn} onPress={() => setQuery("")}>
            <Text style={styles.searchClearText}>×</Text>
          </Pressable>
        ) : null}
      </View>
      {section === "items" ? (
        <View style={styles.filterHeader}>
          <Pressable
            onPress={() => setListFiltersOpen((v) => !v)}
            style={({ pressed }) => [styles.filterHeaderInner, pressed && { opacity: 0.85 }]}
          >
            <Text style={styles.filterHeaderTitle}>展示方式与类型筛选</Text>
            <Text style={styles.filterHeaderChevron}>{listFiltersOpen ? "收起 ∧" : "展开 ∨"}</Text>
          </Pressable>
        </View>
      ) : null}
      {section === "items" && listFiltersOpen ? (
        <View style={styles.switchPanel}>
          <View style={styles.nestedFilterCard}>
            <Pressable
              onPress={() => setLayoutSectionOpen((v) => !v)}
              style={({ pressed }) => [styles.nestedFilterHeader, pressed && { opacity: 0.88 }]}
            >
              <Text style={styles.nestedFilterTitle}>物品分类方式</Text>
              <Text style={styles.nestedFilterChevron}>{layoutSectionOpen ? "收起 ∧" : "展开 ∨"}</Text>
            </Pressable>
            {layoutSectionOpen ? (
              <View style={[styles.viewSwitchSection, styles.nestedFilterBody]}>
                <View style={[styles.viewSwitchRow, styles.viewSwitchRowWrap]}>
                  <Pressable
                    style={[styles.viewSwitchBtn, styles.viewSwitchBtnGrid, listLayout === "typeBlocks" ? styles.viewSwitchBtnActive : null]}
                    onPress={() => setListLayout("typeBlocks")}
                  >
                    <Text style={[styles.viewSwitchText, listLayout === "typeBlocks" ? styles.viewSwitchTextActive : null]}>
                      类型分类
                    </Text>
                    <Text style={[styles.viewSwitchSub, listLayout === "typeBlocks" ? styles.viewSwitchSubActive : null]}>
                      耐用品·消耗品·服务清单
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[styles.viewSwitchBtn, styles.viewSwitchBtnGrid, listLayout === "itemCategory" ? styles.viewSwitchBtnActive : null]}
                    onPress={() => setListLayout("itemCategory")}
                  >
                    <Text style={[styles.viewSwitchText, listLayout === "itemCategory" ? styles.viewSwitchTextActive : null]}>
                      物品分类
                    </Text>
                    <Text style={[styles.viewSwitchSub, listLayout === "itemCategory" ? styles.viewSwitchSubActive : null]}>
                      按类别分组
                    </Text>
                  </Pressable>
                </View>
              </View>
            ) : (
              <Text style={styles.nestedFilterSummary}>
                当前：
                {listLayout === "typeBlocks"
                  ? "类型分类（耐用品·消耗品·服务清单）"
                  : "按物品类别分组"}
              </Text>
            )}
          </View>

          <View style={styles.nestedFilterCard}>
            <Pressable
              onPress={() => setTypeFilterSectionOpen((v) => !v)}
              style={({ pressed }) => [styles.nestedFilterHeader, pressed && { opacity: 0.88 }]}
            >
              <Text style={styles.nestedFilterTitle}>{listLayout === "itemCategory" ? "类别筛选" : "类型筛选"}</Text>
              <Text style={styles.nestedFilterChevron}>{typeFilterSectionOpen ? "收起 ∧" : "展开 ∨"}</Text>
            </Pressable>
            {typeFilterSectionOpen ? (
              <View style={[styles.viewSwitchSection, styles.nestedFilterBody]}>
                {listLayout === "itemCategory" ? (
                  <View style={[styles.viewSwitchRow, styles.viewSwitchRowWrap]}>
                    <Pressable
                      style={[
                        styles.viewSwitchBtn,
                        styles.categoryChipBtn,
                        categoryFilterKey === "all" ? styles.viewSwitchBtnActive : null,
                      ]}
                      onPress={() => setCategoryFilterKey("all")}
                    >
                      <Text
                        style={[styles.viewSwitchText, categoryFilterKey === "all" ? styles.viewSwitchTextActive : null]}
                      >
                        全部
                      </Text>
                    </Pressable>
                    {sortedCategories.map((c) => (
                      <Pressable
                        key={c.id}
                        style={[
                          styles.viewSwitchBtn,
                          styles.categoryChipBtn,
                          categoryFilterKey === c.id ? styles.viewSwitchBtnActive : null,
                        ]}
                        onPress={() => setCategoryFilterKey(c.id)}
                      >
                        <Text
                          style={[
                            styles.viewSwitchText,
                            categoryFilterKey === c.id ? styles.viewSwitchTextActive : null,
                          ]}
                        >
                          {c.name}
                        </Text>
                      </Pressable>
                    ))}
                    {hasUncategorizedItems ? (
                      <Pressable
                        style={[
                          styles.viewSwitchBtn,
                          styles.categoryChipBtn,
                          categoryFilterKey === "uncategorized" ? styles.viewSwitchBtnActive : null,
                        ]}
                        onPress={() => setCategoryFilterKey("uncategorized")}
                      >
                        <Text
                          style={[
                            styles.viewSwitchText,
                            categoryFilterKey === "uncategorized" ? styles.viewSwitchTextActive : null,
                          ]}
                        >
                          未分类
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                ) : (
                  <View style={styles.viewSwitchRow}>
                    <Pressable
                      style={[styles.viewSwitchBtn, styles.viewSwitchBtnEqual, typeTab === "all" ? styles.viewSwitchBtnActive : null]}
                      onPress={() => setTypeTab("all")}
                    >
                      <Text style={[styles.viewSwitchText, typeTab === "all" ? styles.viewSwitchTextActive : null]}>全部</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.viewSwitchBtn, styles.viewSwitchBtnEqual, typeTab === "durable" ? styles.viewSwitchBtnActive : null]}
                      onPress={() => setTypeTab("durable")}
                    >
                      <Text style={[styles.viewSwitchText, typeTab === "durable" ? styles.viewSwitchTextActive : null]}>
                        耐用品
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[styles.viewSwitchBtn, styles.viewSwitchBtnEqual, typeTab === "consumable" ? styles.viewSwitchBtnActive : null]}
                      onPress={() => setTypeTab("consumable")}
                    >
                      <Text style={[styles.viewSwitchText, typeTab === "consumable" ? styles.viewSwitchTextActive : null]}>
                        易耗品
                      </Text>
                    </Pressable>
                    <Pressable
                      style={[styles.viewSwitchBtn, styles.viewSwitchBtnEqual, typeTab === "service" ? styles.viewSwitchBtnActive : null]}
                      onPress={() => setTypeTab("service")}
                    >
                      <Text style={[styles.viewSwitchText, typeTab === "service" ? styles.viewSwitchTextActive : null]}>
                        服务清单
                      </Text>
                    </Pressable>
                  </View>
                )}
              </View>
            ) : (
              <Text style={styles.nestedFilterSummary}>
                当前：
                {listLayout === "itemCategory"
                  ? categoryFilterKey === "all"
                    ? "全部类别"
                    : categoryFilterKey === "uncategorized"
                      ? "仅未分类"
                      : sortedCategories.find((c) => c.id === categoryFilterKey)?.name ?? "类别"
                  : typeTab === "all"
                    ? "全部类型"
                    : typeTab === "durable"
                      ? "仅耐用品"
                      : typeTab === "consumable"
                        ? "仅易耗品"
                        : "仅服务清单"}
              </Text>
            )}
          </View>
        </View>
      ) : null}

      {section === "containers" ? (
        <View style={styles.spaceGrid}>
          {visibleSpaceCards.map((card) => (
            <Pressable
              key={card.id}
              style={[styles.spaceCard, { backgroundColor: card.tone.bg }]}
              onPress={() => navigation.navigate("SpaceDetail", { containerId: card.id })}
            >
              <Pressable
                style={styles.spaceDeleteBtn}
                onPress={() =>
                  Alert.alert("删除空间", `确认删除空间「${card.name}」吗？空间内物品将变为“不指定空间”。`, [
                    { text: "取消", style: "cancel" },
                    {
                      text: "删除",
                      style: "destructive",
                      onPress: () => void removeContainer(card.id),
                    },
                  ])
                }
              >
                <Text style={styles.spaceDeleteText}>×</Text>
              </Pressable>
              <View style={styles.spaceIconWrap}>
                <Text style={[styles.spaceIcon, { color: card.tone.iconColor }]}>{card.icon}</Text>
              </View>
              <Text style={styles.spaceName}>{card.name}</Text>
              <Text style={styles.spaceMeta}>{card.total} 件物品</Text>
              <Text style={styles.spaceMetaSub}>
                耐用品 {card.durable} · 消耗品 {card.consumable} · 服务清单 {card.serviceN}
              </Text>
            </Pressable>
          ))}

          <Pressable style={[styles.spaceCard, styles.newSpaceCard]} onPress={openNewSpaceModal}>
            <Text style={styles.newSpacePlus}>＋</Text>
            <Text style={styles.newSpaceText}>新建空间</Text>
            <Text style={styles.newSpaceHint}>收纳位置 / 房间</Text>
          </Pressable>
        </View>
      ) : section === "items" ? (
        <View style={{ gap: 12 }}>
          {listLayout === "typeBlocks" ? (
            <>
              <View style={styles.categoryCard}>
                <View style={styles.categoryHeader}>
                  <Text style={styles.categoryTitle}>耐用品资产</Text>
                  <Text style={styles.categoryTag}>按天折旧</Text>
                </View>
                {durableInTab.length === 0 ? <Text style={styles.emptyInline}>暂无耐用品</Text> : durableInTab.map(renderItemCard)}
              </View>

              <View style={styles.categoryCard}>
                <View style={styles.categoryHeader}>
                  <Text style={styles.categoryTitle}>消耗品库存</Text>
                  <Text style={[styles.categoryTag, { backgroundColor: "#DCFCE7", color: colors.growthGreen }]}>
                    按次消耗
                  </Text>
                </View>
                {consumableInTab.length === 0 ? <Text style={styles.emptyInline}>暂无消耗品</Text> : consumableInTab.map(renderItemCard)}
              </View>

              <View style={styles.categoryCard}>
                <View style={styles.categoryHeader}>
                  <Text style={styles.categoryTitle}>服务清单</Text>
                  <Text style={[styles.categoryTag, { backgroundColor: "#DBEAFE", color: "#1D4ED8" }]}>按次记录</Text>
                </View>
                {serviceInTab.length === 0 ? (
                  <Text style={styles.emptyInline}>暂无服务类物品，可在录入时选择「服务模式」</Text>
                ) : (
                  serviceInTab.map(renderItemCard)
                )}
              </View>
            </>
          ) : itemsGroupedByCategory.length === 0 ? (
            <View style={styles.categoryCard}>
              <Text style={styles.emptyInline}>暂无物品</Text>
            </View>
          ) : (
            itemsGroupedByCategory.map(([groupName, groupItems]) => (
              <View key={groupName} style={styles.categoryCard}>
                <View style={styles.categoryHeader}>
                  <Text style={styles.categoryTitle}>{groupName}</Text>
                  <Text style={styles.categoryTag}>{groupItems.length} 件</Text>
                </View>
                {groupItems.map(renderItemCard)}
              </View>
            ))
          )}
        </View>
      ) : (
        <View style={{ gap: 12 }}>
          <View style={styles.categoryCard}>
            <View style={styles.categoryHeader}>
              <Text style={styles.categoryTitle}>{section === "wish" ? "心愿清单" : "处置档案"}</Text>
              <Text style={styles.categoryTag}>{section === "wish" ? wishItems.length : disposedItems.length} 件</Text>
            </View>
            {section === "wish" ? (
              <View style={styles.tabActionBar}>
                <Pressable
                  style={({ pressed }) => [styles.tabPrimaryBtn, pressed && { opacity: 0.9 }]}
                  onPress={() =>
                    navigation.navigate("EntryManual", {
                      initial: { status: "wish" },
                      afterSaveFocus: "items",
                    })
                  }
                >
                  <Text style={styles.tabPrimaryBtnText}>＋ 添加心愿</Text>
                </Pressable>
                <Text style={styles.tabActionHint}>记入想买清单，不计入库存；购入后在卡片上点「已购入入仓」。</Text>
              </View>
            ) : (
              <View style={styles.tabActionBar}>
                <Pressable
                  style={({ pressed }) => [styles.tabPrimaryBtn, pressed && { opacity: 0.9 }]}
                  onPress={() => {
                    setSection("items");
                    setListFiltersOpen(true);
                  }}
                >
                  <Text style={styles.tabPrimaryBtnText}>去物品中处置</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.tabGhostBtn, pressed && { opacity: 0.9 }]}
                  onPress={() =>
                    navigation.navigate("EntryManual", {
                      initial: { status: "disposed" },
                      afterSaveFocus: "items",
                    })
                  }
                >
                  <Text style={styles.tabGhostBtnText}>补录处置档案</Text>
                </Pressable>
                <Text style={styles.tabActionHint}>
                  通常请在「物品」里对在用/库存物品点「处置」。若历史已处理但未记录，可用补录写入档案与时间线。
                </Text>
              </View>
            )}
            {(section === "wish" ? wishItems : disposedItems).length === 0 ? (
              <Text style={styles.emptyInline}>{section === "wish" ? "暂无心愿物品" : "暂无处置记录"}</Text>
            ) : (
              (section === "wish" ? wishItems : disposedItems).map(renderItemCard)
            )}
          </View>
        </View>
      )}
    </ScrollView>
    <Modal
      visible={moveSheetVisible}
      transparent
      animationType="fade"
      onRequestClose={() => setMoveSheetVisible(false)}
    >
      <Pressable style={styles.sheetMask} onPress={() => setMoveSheetVisible(false)}>
        <Pressable style={styles.sheetCard} onPress={() => {}}>
          <Text style={styles.sheetTitle}>移动到</Text>
          <Text style={styles.sheetSubtitle}>请选择目标空间</Text>
          <ScrollView style={styles.sheetList} contentContainerStyle={styles.sheetListContent}>
            {containers.map((c) => (
              <Pressable
                key={c.id}
                style={styles.sheetItem}
                onPress={async () => {
                  if (moveItemId != null) await move(moveItemId, c.id);
                  setMoveSheetVisible(false);
                }}
              >
                <Text style={styles.sheetItemText}>{c.name}</Text>
              </Pressable>
            ))}
            <Pressable
              style={styles.sheetItem}
              onPress={async () => {
                if (moveItemId != null) await move(moveItemId, null);
                setMoveSheetVisible(false);
              }}
            >
              <Text style={styles.sheetItemText}>不指定空间</Text>
            </Pressable>
          </ScrollView>
          <Pressable style={styles.sheetCancelBtn} onPress={() => setMoveSheetVisible(false)}>
            <Text style={styles.sheetCancelText}>取消</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
    <Modal visible={newSpaceModal} transparent animationType="fade" onRequestClose={() => setNewSpaceModal(false)}>
      <Pressable style={styles.sheetMask} onPress={() => setNewSpaceModal(false)}>
        <Pressable style={styles.sheetCard} onPress={() => {}}>
          <Text style={styles.sheetTitle}>新建空间</Text>
          <Text style={styles.sheetSubtitle}>用于收纳位置（如房间、柜子），与「杂物清单」不同。</Text>
          <TextInput
            value={newSpaceNameDraft}
            onChangeText={setNewSpaceNameDraft}
            placeholder="空间名称"
            style={styles.sheetInput}
            autoFocus
          />
          <Pressable style={styles.sheetConfirmBtn} onPress={() => void confirmNewSpace()}>
            <Text style={styles.sheetConfirmText}>创建</Text>
          </Pressable>
          <Pressable style={styles.sheetCancelBtn} onPress={() => setNewSpaceModal(false)}>
            <Text style={styles.sheetCancelText}>取消</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
    <DisposeConfirmModal
      visible={disposeTarget != null}
      itemName={disposeTarget?.name ?? ""}
      onClose={() => setDisposeTarget(null)}
      onConfirm={(recovery, note) => {
        const t = disposeTarget;
        setDisposeTarget(null);
        if (t) void disposeItem(t.id, recovery, note);
      }}
    />
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { backgroundColor: colors.background },
  container: { backgroundColor: colors.background, padding: 16, gap: 12 },
  title: { fontSize: 24, fontWeight: "800", color: colors.text },
  sectionRow: { flexDirection: "row", gap: 8 },
  sectionBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    alignItems: "center",
    paddingVertical: 10,
    backgroundColor: "#F1F5F9",
  },
  sectionBtnActive: { borderColor: colors.primaryBlue, backgroundColor: "#DBEAFE" },
  sectionText: { color: colors.textMuted, fontWeight: "800" },
  sectionTextActive: { color: colors.primaryBlue },
  searchWrap: { position: "relative" },
  searchInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 10,
    paddingRight: 44,
    color: colors.text,
  },
  searchClearBtn: {
    position: "absolute",
    right: 10,
    top: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    justifyContent: "center",
  },
  searchClearText: { color: "#475569", fontSize: 15, fontWeight: "800", marginTop: -1 },
  filterHeader: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    overflow: "hidden",
    marginBottom: 2,
  },
  filterHeaderInner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  filterHeaderTitle: { fontSize: 14, fontWeight: "800", color: colors.text },
  filterHeaderChevron: { fontSize: 13, fontWeight: "800", color: colors.primaryBlue },
  switchPanel: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#FFFFFF",
    padding: 8,
    gap: 8,
  },
  nestedFilterCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E8EDF2",
    backgroundColor: "#FAFBFC",
    overflow: "hidden",
    marginBottom: 2,
  },
  nestedFilterHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  nestedFilterTitle: { fontSize: 13, fontWeight: "800", color: colors.text },
  nestedFilterChevron: { fontSize: 12, fontWeight: "800", color: colors.primaryBlue },
  nestedFilterBody: { paddingTop: 0, paddingHorizontal: 4, paddingBottom: 6 },
  nestedFilterSummary: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.textMuted,
    paddingHorizontal: 12,
    paddingBottom: 10,
    lineHeight: 18,
  },
  spaceGrid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  spaceCard: {
    width: "48%",
    minHeight: 200,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "#EEF2F7",
    padding: 14,
    justifyContent: "space-between",
    position: "relative",
  },
  spaceDeleteBtn: {
    position: "absolute",
    top: 10,
    right: 10,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: "rgba(248,250,252,0.92)",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 2,
  },
  spaceDeleteText: { color: "#64748B", fontSize: 16, fontWeight: "700", marginTop: -1 },
  spaceIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: "rgba(255,255,255,0.85)",
    alignItems: "center",
    justifyContent: "center",
  },
  spaceIcon: { fontSize: 24 },
  spaceName: { fontSize: 32, fontWeight: "800", color: colors.text, lineHeight: 38 },
  spaceMeta: { color: "#334155", fontWeight: "700" },
  spaceMetaSub: { color: colors.textMuted, fontSize: 12 },
  newSpaceCard: {
    borderStyle: "dashed",
    borderColor: "#CBD5E1",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FAFAFA",
  },
  newSpacePlus: { fontSize: 34, color: "#94A3B8", fontWeight: "300" },
  newSpaceText: { color: "#64748B", fontWeight: "800", marginTop: 8 },
  newSpaceHint: { color: "#94A3B8", fontSize: 11, fontWeight: "600", marginTop: 4, textAlign: "center" },
  itemCard: {
    borderRadius: 16,
    backgroundColor: "white",
    borderColor: colors.border,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  itemTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 },
  itemLeft: { flex: 1, minWidth: 0, minHeight: 72, justifyContent: "center" },
  itemLeftRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, flex: 1, minWidth: 0 },
  coverHit: { borderRadius: 14 },
  itemTextCol: { flex: 1, minWidth: 0, gap: 4 },
  itemCostBox: {
    flexShrink: 0,
    width: 102,
    minHeight: 72,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#BFDBFE",
    paddingHorizontal: 6,
    paddingVertical: 8,
    shadowColor: "#1D4ED8",
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  itemCostLabel: { fontSize: 11, fontWeight: "800" },
  itemCostValue: {
    fontSize: 15,
    fontWeight: "900",
    marginTop: 2,
    lineHeight: 18,
    textAlign: "center",
  },
  itemCostFloor: {
    fontSize: 10,
    fontWeight: "700",
    color: "#1D4ED8",
    textAlign: "center",
    marginTop: 4,
    lineHeight: 14,
  },
  itemName: { color: colors.text, fontWeight: "700", fontSize: 16 },
  itemSub: { color: colors.textMuted },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 2 },
  smallBtn: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  smallBtnBlue: { backgroundColor: "#DBEAFE" },
  smallBtnGreen: { backgroundColor: "#DCFCE7" },
  smallBtnText: { fontWeight: "700" },
  smallBtnTextBlue: { color: colors.primaryBlue },
  smallBtnTextGreen: { color: colors.growthGreen },
  smallBtnDanger: { backgroundColor: "#FEE2E2" },
  smallBtnTextDanger: { color: "#B91C1C" },
  smallBtnWarn: { backgroundColor: "#FEF3C7" },
  smallBtnWarnText: { color: "#B45309" },
  smallBtnGray: { backgroundColor: "#E2E8F0" },
  smallBtnGrayText: { color: "#475569" },
  empty: { color: colors.textMuted, marginTop: 20, textAlign: "center" },
  categoryCard: {
    borderRadius: 18,
    backgroundColor: "white",
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 8,
  },
  viewSwitchRow: { flexDirection: "row", gap: 8 },
  viewSwitchRowWrap: { flexWrap: "wrap" },
  viewSwitchSection: { gap: 6 },
  viewSwitchBtn: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    backgroundColor: "#F1F5F9",
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 6,
    gap: 2,
  },
  viewSwitchBtnEqual: { flex: 1 },
  viewSwitchBtnGrid: { minWidth: "31%", flexGrow: 1 },
  viewSwitchBtnActive: { borderColor: colors.primaryBlue, backgroundColor: "#DBEAFE" },
  viewSwitchText: { color: colors.textMuted, fontWeight: "700", fontSize: 13, textAlign: "center" },
  viewSwitchTextActive: { color: colors.primaryBlue },
  viewSwitchSub: { color: "#94A3B8", fontSize: 10, fontWeight: "600", textAlign: "center" },
  viewSwitchSubActive: { color: colors.primaryBlue },
  tabActionBar: { gap: 10, marginBottom: 4 },
  tabPrimaryBtn: {
    borderRadius: 12,
    backgroundColor: colors.primaryBlue,
    paddingVertical: 12,
    alignItems: "center",
  },
  tabPrimaryBtnText: { color: "white", fontWeight: "800", fontSize: 15 },
  tabGhostBtn: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.primaryBlue,
    backgroundColor: "#EFF6FF",
    paddingVertical: 12,
    alignItems: "center",
  },
  tabGhostBtnText: { color: colors.primaryBlue, fontWeight: "800", fontSize: 15 },
  tabActionHint: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  categoryHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  categoryTitle: { fontWeight: "800", color: colors.text, fontSize: 16 },
  categoryTag: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: "#DBEAFE",
    color: colors.primaryBlue,
    fontWeight: "700",
    fontSize: 12,
  },
  categoryItem: {
    borderRadius: 12,
    padding: 10,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    gap: 8,
  },
  categoryItemName: { color: colors.text, fontWeight: "800", fontSize: 20, lineHeight: 24, flexShrink: 1 },
  categoryItemMeta: { color: "#64748B", fontSize: 13 },
  disposedSummary: {
    color: "#7C2D12",
    fontSize: 12,
    lineHeight: 17,
    fontWeight: "600",
    backgroundColor: "#FFF7ED",
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    marginTop: 4,
  },
  batchMetaRow: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
  batchTag: {
    fontSize: 11,
    fontWeight: "800",
    color: "#1D4ED8",
    backgroundColor: "#DBEAFE",
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  batchHint: { color: "#64748B", fontSize: 12, fontWeight: "600" },
  categoryChipBtn: { paddingHorizontal: 12, minWidth: 0 },
  costBlue: { color: colors.primaryBlue },
  costGreen: { color: colors.growthGreen },
  emptyInline: { color: colors.textMuted, paddingVertical: 4 },
  sheetMask: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.22)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  sheetCard: {
    width: "100%",
    maxWidth: 420,
    borderRadius: 26,
    padding: 14,
    gap: 8,
    backgroundColor: "rgba(248,250,252,0.88)",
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
  sheetInput: {
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.text,
    backgroundColor: "#F8FAFC",
  },
  sheetConfirmBtn: {
    borderRadius: 999,
    backgroundColor: colors.primaryBlue,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  sheetConfirmText: { color: "white", fontWeight: "800", fontSize: 17 },
  sheetItem: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#D8E2EC",
    backgroundColor: "rgba(236,238,242,0.9)",
    paddingHorizontal: 12,
    paddingVertical: 14,
    alignItems: "center",
  },
  sheetItemText: { color: colors.text, fontWeight: "700", fontSize: 17 },
  sheetList: { maxHeight: 360 },
  sheetListContent: { gap: 8, paddingBottom: 4 },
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
});
