import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation, useRoute } from "@react-navigation/native";
import { useEffect, useMemo, useState } from "react";
import { useAppData } from "../state/AppDataContext";
import { getPaybackProgress } from "../utils/cpu";
import { colors } from "../theme/colors";
import { Item } from "../types";
import { ScreenBackBar } from "../components/ScreenBackBar";
import { ItemCover } from "../components/ItemCover";
import DraggableFlatList, { RenderItemParams } from "react-native-draggable-flatlist";
import { computeAttentionSignals, daysSinceOpen, daysUntilExpiry } from "../utils/attentionSignals";

type FocusRow = {
  item: Item;
  reason: "expiry" | "payback" | "none" | "lowStock" | "dust";
  score: number;
  level: "S" | "A" | "B" | "C";
  detail: string;
};

function levelFromScore(score: number): FocusRow["level"] {
  if (score >= 90) return "S";
  if (score >= 80) return "A";
  if (score >= 70) return "B";
  return "C";
}

export function PriorityFocusScreen() {
  const { items, expiryWindowDays, lowStockThreshold, dustDays, setManualOrder, clearManualOrder } = useAppData();
  const navigation = useNavigation<any>();
  const route = useRoute<any>();
  const lens = route.params?.lens as "expiry" | "lowStock" | "dust" | undefined;
  const [editOrder, setEditOrder] = useState(false);
  const [orderedIds, setOrderedIds] = useState<number[]>([]);

  const attention = useMemo(
    () => computeAttentionSignals(items, { expiryWindowDays, lowStockThreshold, dustDays }),
    [items, expiryWindowDays, lowStockThreshold, dustDays]
  );

  const lensFocusRows = useMemo((): FocusRow[] => {
    if (!lens) return [];
    if (lens === "expiry") {
      return attention.expiring.map(({ item, days }) => {
        const score = days < 0 ? 98 : 90;
        return {
          item,
          reason: "expiry",
          score,
          level: levelFromScore(score),
          detail: days < 0 ? `已过期 ${-days} 天` : `${days} 天后到期`,
        };
      });
    }
    if (lens === "lowStock") {
      return attention.lowStock.map((item) => {
        const score = 76;
        return {
          item,
          reason: "lowStock",
          score,
          level: levelFromScore(score),
          detail: `剩余 ${item.quantity_remaining ?? 0}/${item.quantity_total ?? 0}${item.unit_label ?? "件"}`,
        };
      });
    }
    return attention.dustSuspects.map((item) => {
      const opened = item.opened_date ? daysSinceOpen(item.opened_date) : 0;
      const score = 72;
      return {
        item,
        reason: "dust",
        score,
        level: levelFromScore(score),
        detail: `已开封 ${opened} 天，尚未记录使用`,
      };
    });
  }, [lens, attention]);

  const focusRows = useMemo(() => {
    const rows: FocusRow[] = [];

    for (const item of items) {
      if ((item.is_misc_bundle ?? 0) === 1) continue;
      // 规则优先级：临期/过期（消耗品） > 回本追踪（耐用品） > 其他
      if (!item.is_durable) {
        const days = daysUntilExpiry(item);
        if (days != null) {
          if (days <= expiryWindowDays) {
            const score = days < 0 ? 98 : days <= 3 ? 96 : days <= 7 ? 94 : days <= 15 ? 88 : days <= 30 ? 82 : 74;
            rows.push({
              item,
              reason: "expiry",
              score,
              level: levelFromScore(score),
              detail: days < 0 ? `已过期 ${-days} 天` : `${days} 天后到期`,
            });
            continue;
          }
          // 已开封但不在关注窗口：仍可展示，但优先级较低
          const score = 55;
          rows.push({
            item,
            reason: "none",
            score,
            level: levelFromScore(score),
            detail: `${days} 天后到期（未进关注窗口）`,
          });
          continue;
        }

        // 未开封/无 PAO：给一个基础优先级（使用中 > 库存 > 心愿/处置）
        const base =
          item.status === "using" ? 60 : item.status === "stock" ? 45 : item.status === "idle" ? 35 : item.status === "wish" ? 15 : 5;
        rows.push({
          item,
          reason: "none",
          score: base,
          level: levelFromScore(base),
          detail: item.status === "using" ? "使用中（暂无临期信息）" : "暂无临期信息",
        });
        continue;
      }

      // 耐用品：回本进度仅对使用中更有意义；未使用/已回本则降权
      const pct = getPaybackProgress(item);
      if (item.status === "using" && pct < 100) {
        const score = pct < 30 ? 90 : pct < 50 ? 83 : pct < 80 ? 76 : 70;
        rows.push({
          item,
          reason: "payback",
          score,
          level: levelFromScore(score),
          detail: `回本进度 ${pct}%`,
        });
        continue;
      }

      const base =
        item.status === "using"
          ? 58
          : item.status === "stock"
            ? 40
            : item.status === "idle"
              ? 30
              : item.status === "wish"
                ? 12
                : 4;
      rows.push({
        item,
        reason: "none",
        score: base,
        level: levelFromScore(base),
        detail: item.status === "using" ? `回本进度 ${pct}%（已达标）` : "暂无需关注",
      });
    }

    const hasManual = rows.some((r) => r.item.manual_rank != null);
    if (hasManual && !editOrder) {
      return rows.sort((a, b) => {
        const ar = a.item.manual_rank ?? Number.POSITIVE_INFINITY;
        const br = b.item.manual_rank ?? Number.POSITIVE_INFINITY;
        return ar - br || b.score - a.score || a.item.id - b.item.id;
      });
    }

    return rows.sort((a, b) => b.score - a.score || a.item.id - b.item.id);
  }, [items, expiryWindowDays]);

  const rowById = useMemo(() => {
    const map = new Map<number, FocusRow>();
    for (const r of focusRows) map.set(r.item.id, r);
    return map;
  }, [focusRows]);

  const manualActive = useMemo(() => items.some((i) => i.manual_rank != null), [items]);

  useEffect(() => {
    if (!editOrder) return;
    if (orderedIds.length > 0) return;
    setOrderedIds(focusRows.map((r) => r.item.id));
  }, [editOrder, orderedIds.length, focusRows]);

  const listRows = useMemo(() => {
    if (!editOrder) return focusRows;
    const rows: FocusRow[] = [];
    for (const id of orderedIds) {
      const r = rowById.get(id);
      if (r) rows.push(r);
    }
    return rows;
  }, [editOrder, focusRows, orderedIds, rowById]);

  const displayRows = lens ? lensFocusRows : listRows;

  const screenTitle =
    lens === "expiry" ? "临期关注" : lens === "lowStock" ? "低库存" : lens === "dust" ? "吃灰关注" : "优先关注列表";
  const screenSub =
    lens === "expiry"
      ? `与洞察同源：开封消耗品在 ${expiryWindowDays} 天窗口内`
      : lens === "lowStock"
        ? `剩余量 ≤ ${lowStockThreshold}（使用中消耗品）`
        : lens === "dust"
          ? `开封满 ${dustDays} 天且尚未记录使用`
          : "";

  const moveId = (id: number, dir: -1 | 1) => {
    const idx = orderedIds.indexOf(id);
    if (idx < 0) return;
    const next = idx + dir;
    if (next < 0 || next >= orderedIds.length) return;
    const copy = orderedIds.slice();
    const tmp = copy[idx];
    copy[idx] = copy[next];
    copy[next] = tmp;
    setOrderedIds(copy);
  };

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <ScreenBackBar />
        <View style={styles.headRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{screenTitle}</Text>
            <Text style={styles.sub}>
              {lens
                ? screenSub
                : editOrder
                  ? "长按卡片拖动排序，点“完成”保存"
                  : manualActive
                    ? "当前为手动排序"
                    : "按优先级智能排序"}
            </Text>
          </View>
          {!lens ? (
            <Pressable
              style={({ pressed }) => [styles.headBtn, pressed && { opacity: 0.85 }]}
              onPress={() => {
                if (!editOrder) {
                  setOrderedIds(focusRows.map((r) => r.item.id));
                  setEditOrder(true);
                  return;
                }
                void (async () => {
                  await setManualOrder(orderedIds.length ? orderedIds : focusRows.map((r) => r.item.id));
                  setEditOrder(false);
                })();
              }}
            >
              <Text style={styles.headBtnText}>{editOrder ? "完成" : "调整顺序"}</Text>
            </Pressable>
          ) : null}
        </View>

        {!lens && manualActive && !editOrder && (
          <Pressable
            style={({ pressed }) => [styles.resetBtn, pressed && { opacity: 0.85 }]}
            onPress={() => void clearManualOrder()}
          >
            <Text style={styles.resetText}>恢复智能排序</Text>
          </Pressable>
        )}
      </View>

      {displayRows.length === 0 ? (
        <View style={styles.container}>
          <View style={styles.emptyCard}>
            <Text style={styles.emptyText}>
              {lens ? "该维度当前没有条目" : "暂无需要优先关注的项目"}
            </Text>
          </View>
        </View>
      ) : editOrder && !lens ? (
        <DraggableFlatList
          data={listRows}
          keyExtractor={(row) => String(row.item.id)}
          activationDistance={12}
          containerStyle={styles.dragList}
          contentContainerStyle={styles.dragListContent}
          onDragEnd={({ data }) => {
            setOrderedIds(data.map((r) => r.item.id));
          }}
          renderItem={({ item: row, drag, isActive }: RenderItemParams<FocusRow>) => (
            <Pressable
              onLongPress={drag}
              delayLongPress={120}
              style={[styles.rowCard, isActive && { opacity: 0.9, transform: [{ scale: 0.995 }] }]}
            >
              <View style={styles.rowTop}>
                <ItemCover imagePath={row.item.image_path} iconEmoji={row.item.icon_emoji} size={40} />
                <Text style={styles.name}>{row.item.name}</Text>
                <View style={styles.orderBtns}>
                  <Pressable style={styles.orderBtn} onPress={() => moveId(row.item.id, -1)}>
                    <Text style={styles.orderBtnText}>↑</Text>
                  </Pressable>
                  <Pressable style={styles.orderBtn} onPress={() => moveId(row.item.id, 1)}>
                    <Text style={styles.orderBtnText}>↓</Text>
                  </Pressable>
                </View>
                <View
                  style={[
                    styles.levelTag,
                    row.level === "S"
                      ? styles.levelS
                      : row.level === "A"
                        ? styles.levelA
                        : row.level === "B"
                          ? styles.levelB
                          : styles.levelC,
                  ]}
                >
                  <Text style={styles.levelText}>{row.level} 级关注</Text>
                </View>
              </View>
              <View style={styles.metaRow}>
                <Text style={styles.reason}>
                  {row.reason === "expiry"
                    ? "消耗品临期预警"
                    : row.reason === "payback"
                      ? "耐用品回本追踪"
                      : "常规条目"}{" "}
                  · {row.detail}
                </Text>
              </View>
            </Pressable>
          )}
        />
      ) : (
        <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
          {displayRows.map((row) => (
            <Pressable
              key={`${row.reason}-${row.item.id}`}
              onPress={() => navigation.navigate("ItemDetail", { itemId: row.item.id })}
              style={({ pressed }) => [styles.rowCard, pressed && { opacity: 0.88 }]}
            >
              <View style={styles.rowTop}>
                <ItemCover imagePath={row.item.image_path} iconEmoji={row.item.icon_emoji} size={40} />
                <Text style={styles.name}>{row.item.name}</Text>
                <View
                  style={[
                    styles.levelTag,
                    row.level === "S"
                      ? styles.levelS
                      : row.level === "A"
                        ? styles.levelA
                        : row.level === "B"
                          ? styles.levelB
                          : styles.levelC,
                  ]}
                >
                  <Text style={styles.levelText}>{row.level} 级关注</Text>
                </View>
              </View>
              <View style={styles.metaRow}>
                <Text style={styles.reason}>
                  {row.reason === "expiry"
                    ? "消耗品临期预警"
                    : row.reason === "payback"
                      ? "耐用品回本追踪"
                      : row.reason === "lowStock"
                        ? "低库存"
                        : row.reason === "dust"
                          ? "吃灰关注"
                          : "常规条目"}{" "}
                  · {row.detail}
                </Text>
                <Text style={styles.chevron}>›</Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  scroll: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: 16, gap: 10, paddingBottom: 10 },
  container: { paddingHorizontal: 16, paddingBottom: 120, gap: 10 },
  headRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, marginTop: 2 },
  headBtn: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    backgroundColor: "#EFF6FF",
  },
  headBtnText: { color: "#1D4ED8", fontWeight: "900" },
  resetBtn: {
    alignSelf: "flex-start",
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "rgba(236,238,242,0.9)",
  },
  resetText: { color: colors.text, fontWeight: "800" },
  dragList: { flex: 1, backgroundColor: colors.background },
  dragListContent: { paddingHorizontal: 16, paddingBottom: 120, gap: 10, paddingTop: 0 },
  title: { fontSize: 24, fontWeight: "900", color: colors.text },
  sub: { color: colors.textMuted, fontSize: 13, marginBottom: 4 },
  emptyCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    padding: 16,
  },
  emptyText: { color: colors.textMuted },
  rowCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
    padding: 14,
    gap: 8,
  },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 10, justifyContent: "space-between" },
  name: { fontSize: 16, color: colors.text, fontWeight: "800", flex: 1, minWidth: 0, lineHeight: 20 },
  orderBtns: { flexDirection: "row", gap: 6, marginRight: 8, flexShrink: 0 },
  orderBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#D8E2EC",
    backgroundColor: "rgba(255,255,255,0.9)",
    alignItems: "center",
    justifyContent: "center",
  },
  orderBtnText: { fontWeight: "900", color: colors.text, fontSize: 16, marginTop: -1 },
  levelTag: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, flexShrink: 0 },
  levelS: { backgroundColor: "#FEE2E2" },
  levelA: { backgroundColor: "#FEF3C7" },
  levelB: { backgroundColor: "#DBEAFE" },
  levelC: { backgroundColor: "#E2E8F0" },
  levelText: { fontSize: 11, fontWeight: "800", color: colors.text },
  metaRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  reason: { color: colors.textMuted, fontSize: 13, flex: 1, minWidth: 0, paddingRight: 8 },
  chevron: { fontSize: 22, color: colors.textMuted, fontWeight: "300", flexShrink: 0 },
});
