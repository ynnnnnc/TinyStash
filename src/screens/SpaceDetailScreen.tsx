import { useMemo, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { useRoute, useNavigation } from "@react-navigation/native";
import { useAppData } from "../state/AppDataContext";
import { getItemStatusLabel } from "../state/status";
import { colors } from "../theme/colors";
import { ScreenBackBar } from "../components/ScreenBackBar";
import { ItemCover } from "../components/ItemCover";
import { getItemCpu, getServiceDailyFloor } from "../utils/cpu";
import { parseConsumeAmount } from "../utils/consumption";
import { itemMatchesQuery } from "../utils/itemSearch";
import { WarehouseItemSwipe } from "../components/WarehouseItemSwipe";
import type { Item } from "../types";
import { getItemTypeCode } from "../utils/itemType";

export function SpaceDetailScreen() {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const { containers, items, batchSummaries, markOpen, markUse, markStatus, undoServiceUse, move, removeItem } = useAppData();
  const [moveSheetVisible, setMoveSheetVisible] = useState(false);
  const [moveItemId, setMoveItemId] = useState<number | null>(null);
  const [query, setQuery] = useState("");
  const containerId: number = route.params?.containerId;

  const container = containers.find((c) => c.id === containerId);
  const list = items.filter(
    (i) => i.container_id === containerId && i.status !== "wish" && i.status !== "disposed"
  );
  const normalizedQuery = query.trim().toLowerCase();
  const filteredList = useMemo(() => {
    if (!normalizedQuery) return list;
    const spaceName = container?.name ?? null;
    return list.filter((i) => itemMatchesQuery(i, normalizedQuery, { containerName: spaceName }));
  }, [container?.name, list, normalizedQuery]);
  const batchSummaryByItemId = new Map(batchSummaries.map((s) => [s.item_id, s] as const));

  const promptConsumeItem = (item: Item) => {
    promptConsume(item.id, item.unit_label);
  };

  const promptConsume = (itemId: number, unitLabel?: string | null) => {
    const promptFn = (Alert as any).prompt;
    if (typeof promptFn === "function") {
      promptFn(
        "记录消耗",
        `请输入本次消耗量（支持小数，单位：${unitLabel ?? "件"}）`,
        async (value: string) => {
          const parsed = parseConsumeAmount(value, unitLabel);
          if (!parsed.ok) {
            Alert.alert("输入无效", parsed.error);
            return;
          }
          await markUse(itemId, parsed.value);
        },
        "plain-text",
        "1"
      );
      return;
    }
    Alert.alert("记录消耗", "当前设备不支持输入弹窗，请在 iOS 端输入消耗量。");
  };

  return (
    <>
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.container, { paddingTop: 0, paddingBottom: 120, flexGrow: 1 }]}
    >
      <ScreenBackBar />
      <Text style={styles.title}>{container?.name ?? "空间详情"}</Text>
      <Text style={styles.subtitle}>
        共 {list.length} 件物品
        {normalizedQuery ? ` · 筛选 ${filteredList.length} 件` : ""}
      </Text>
      {list.length > 0 ? (
        <TextInput
          style={styles.search}
          value={query}
          onChangeText={setQuery}
          placeholder="搜索本空间：名称/条码/清单标签"
          placeholderTextColor="#94A3B8"
        />
      ) : null}

      {list.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>当前空间暂无物品，可在仓库中录入后自动归档到此空间。</Text>
        </View>
      ) : filteredList.length === 0 ? (
        <View style={styles.emptyCard}>
          <Text style={styles.emptyText}>没有匹配「{query.trim()}」的物品，试试其他关键词。</Text>
        </View>
      ) : (
        filteredList.map((it) => (
          <WarehouseItemSwipe
            key={it.id}
            item={it}
            onMarkOpen={(id) => void markOpen(id)}
            onMarkUse={(id, a) => void markUse(id, a)}
            onPromptConsume={promptConsumeItem}
          >
          <View style={styles.itemCard}>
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
                      <Text style={styles.itemName}>{it.name}</Text>
                    </Pressable>
                    <Text style={styles.itemMeta}>
                      {(it.is_misc_bundle ?? 0) === 1 ? "杂物堆 · " : ""}
                      {getItemStatusLabel(it)} ·{" "}
                      {getItemTypeCode(it as any) === 2
                        ? `服务清单（按次） · 已用 ${Math.floor(Number(it.usage_count) || 0)} 次`
                        : it.is_durable
                          ? "日均模式"
                          : `累计消耗: ${Number(it.usage_count).toFixed(2)}${it.unit_label ?? "件"}`}
                    </Text>
                    {getItemTypeCode(it as any) === 0 && !it.is_durable ? (
                      <View style={styles.batchMetaRow}>
                        <Text style={styles.batchTag}>批次: {batchSummaryByItemId.get(it.id)?.batch_count ?? 0}</Text>
                        {batchSummaryByItemId.get(it.id)?.active_batch_label ? (
                          <Text style={styles.batchHint}>
                            当前 {batchSummaryByItemId.get(it.id)?.active_batch_label} · 剩余{" "}
                            {batchSummaryByItemId.get(it.id)?.active_batch_remaining}/
                            {batchSummaryByItemId.get(it.id)?.active_batch_total}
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
                <Text
                  style={[
                    styles.itemCostLabel,
                    getItemTypeCode(it as any) === 2 || it.is_durable ? styles.costBlue : styles.costGreen,
                  ]}
                >
                  {getItemTypeCode(it as any) === 2 ? "按次成本" : it.is_durable ? "日均成本" : "单位成本"}
                </Text>
                <Text
                  numberOfLines={1}
                  ellipsizeMode="clip"
                  style={[
                    styles.itemCostValue,
                    getItemTypeCode(it as any) === 2 || it.is_durable ? styles.costBlue : styles.costGreen,
                  ]}
                >
                  ¥{getItemCpu(it).toFixed(2)}
                  {it.is_durable && getItemTypeCode(it as any) !== 2 ? "/天" : `/${it.unit_label ?? "次"}`}
                </Text>
                {getItemTypeCode(it as any) === 2 && getServiceDailyFloor(it) != null ? (
                  <Text style={styles.itemCostFloor} numberOfLines={2}>
                    日均平摊 ¥{getServiceDailyFloor(it)!.toFixed(2)}/天
                    {it.quantity_total != null && it.quantity_total > 0 ? `（${it.quantity_total}天）` : ""}
                  </Text>
                ) : null}
              </View>
            </View>
            <View style={styles.actions}>
              {getItemTypeCode(it as any) === 2 ? (
                <>
                  {it.status === "using" ? (
                    <Pressable style={[styles.smallBtn, styles.smallBtnBlue]} onPress={() => void markUse(it.id)}>
                      <Text style={[styles.smallBtnText, styles.smallBtnTextBlue]}>记录 1 次</Text>
                    </Pressable>
                  ) : (
                    <Pressable style={[styles.smallBtn, styles.smallBtnBlue]} onPress={() => void markStatus(it.id, "using")}>
                      <Text style={[styles.smallBtnText, styles.smallBtnTextBlue]}>开始使用</Text>
                    </Pressable>
                  )}
                  {it.status === "using" && Math.floor(Number(it.usage_count) || 0) > 0 ? (
                    <Pressable
                      style={[styles.smallBtn, styles.smallBtnGray]}
                      onPress={() =>
                        Alert.alert("取消次数", "确认撤销最近 1 次服务记录？", [
                          { text: "取消", style: "cancel" },
                          { text: "撤销", onPress: () => void undoServiceUse(it.id, 1) },
                        ])
                      }
                    >
                      <Text style={[styles.smallBtnText, styles.smallBtnGrayText]}>撤销 1 次</Text>
                    </Pressable>
                  ) : null}
                </>
              ) : it.is_durable ? (
                <Pressable style={[styles.smallBtn, styles.smallBtnBlue]} onPress={() => void markUse(it.id)}>
                  <Text style={[styles.smallBtnText, styles.smallBtnTextBlue]}>记录使用</Text>
                </Pressable>
              ) : it.status === "stock" ? (
                <Pressable style={[styles.smallBtn, styles.smallBtnGreen]} onPress={() => void markOpen(it.id)}>
                  <Text style={[styles.smallBtnText, styles.smallBtnTextGreen]}>开封</Text>
                </Pressable>
              ) : (it.quantity_remaining ?? 0) > 0 ? (
                <Pressable style={[styles.smallBtn, styles.smallBtnGreen]} onPress={() => void promptConsume(it.id, it.unit_label)}>
                  <Text style={[styles.smallBtnText, styles.smallBtnTextGreen]}>记录消耗</Text>
                </Pressable>
              ) : null}
              <Pressable
                style={[styles.smallBtn, it.is_durable ? styles.smallBtnBlue : styles.smallBtnGreen]}
                onPress={() => {
                  setMoveItemId(it.id);
                  setMoveSheetVisible(true);
                }}
              >
                <Text style={[styles.smallBtnText, it.is_durable ? styles.smallBtnTextBlue : styles.smallBtnTextGreen]}>
                  调整位置
                </Text>
              </Pressable>
              <Pressable
                style={[styles.smallBtn, styles.smallBtnDanger]}
                onPress={() =>
                  Alert.alert("删除物品", `确认删除「${it.name}」吗？`, [
                    { text: "取消", style: "cancel" },
                    { text: "删除", style: "destructive", onPress: () => void removeItem(it.id) },
                  ])
                }
              >
                <Text style={[styles.smallBtnText, styles.smallBtnTextDanger]}>删除</Text>
              </Pressable>
            </View>
          </View>
          </WarehouseItemSwipe>
        ))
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
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { backgroundColor: colors.background },
  container: { backgroundColor: colors.background, padding: 16, gap: 10 },
  title: { fontSize: 28, fontWeight: "900", color: colors.text },
  subtitle: { color: colors.textMuted, marginTop: -2 },
  search: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#F8FAFC",
    fontSize: 16,
    color: colors.text,
  },
  itemCard: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "#F8FAFC",
    padding: 10,
    gap: 6,
  },
  itemTopRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 8 },
  itemLeft: { flex: 1, minWidth: 0, minHeight: 72, justifyContent: "center" },
  itemLeftRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, flex: 1, minWidth: 0 },
  coverHit: { borderRadius: 14 },
  itemTextCol: { flex: 1, minWidth: 0, gap: 4 },
  itemName: { color: colors.text, fontWeight: "800", fontSize: 20, lineHeight: 24, flexShrink: 1 },
  itemMeta: { color: "#64748B", fontSize: 13 },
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
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center", marginTop: 2 },
  smallBtn: { borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6 },
  smallBtnBlue: { backgroundColor: "#DBEAFE" },
  smallBtnGreen: { backgroundColor: "#DCFCE7" },
  smallBtnDanger: { backgroundColor: "#FEE2E2" },
  smallBtnText: { fontWeight: "700" },
  smallBtnTextBlue: { color: colors.primaryBlue },
  smallBtnTextGreen: { color: colors.growthGreen },
  smallBtnGray: { backgroundColor: "#E2E8F0" },
  smallBtnGrayText: { color: "#475569" },
  smallBtnTextDanger: { color: "#B91C1C" },
  costBlue: { color: colors.primaryBlue },
  costGreen: { color: colors.growthGreen },
  emptyCard: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "white",
    padding: 14,
  },
  emptyText: { color: colors.textMuted, lineHeight: 20 },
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

