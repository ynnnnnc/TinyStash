import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useMemo, useState } from "react";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppData } from "../state/AppDataContext";
import { colors } from "../theme/colors";
import { getItemCpu } from "../utils/cpu";
import { computeAttentionSignals, daysSinceOpen, stockLikeItems } from "../utils/attentionSignals";
import { ItemCover } from "../components/ItemCover";

function periodStartIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}

function periodStartDay(days: number): string {
  return periodStartIso(days).slice(0, 10);
}

type SummaryPeriodKey = "month" | "quarter" | "year";

function periodStartByKey(key: SummaryPeriodKey) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (key === "year") {
    d.setMonth(0, 1);
    return d;
  }
  if (key === "quarter") {
    const q = Math.floor(d.getMonth() / 3);
    d.setMonth(q * 3, 1);
    return d;
  }
  d.setDate(1);
  return d;
}

export function InsightsScreen() {
  const navigation = useNavigation<any>();
  const { items, events, expiryWindowDays, lowStockThreshold, dustDays } = useAppData();
  const insets = useSafeAreaInsets();
  const [periodKey, setPeriodKey] = useState<SummaryPeriodKey>("month");

  const realItems = useMemo(() => stockLikeItems(items), [items]);
  const wishCount = useMemo(() => items.filter((i) => i.status === "wish").length, [items]);
  const miscCount = useMemo(() => realItems.filter((i) => (i.is_misc_bundle ?? 0) === 1).length, [realItems]);

  const attention = useMemo(
    () => computeAttentionSignals(items, { expiryWindowDays, lowStockThreshold, dustDays }),
    [items, expiryWindowDays, lowStockThreshold, dustDays]
  );

  const durable = useMemo(() => realItems.filter((i) => i.is_durable && (i.is_misc_bundle ?? 0) !== 1), [realItems]);
  const consumable = useMemo(() => realItems.filter((i) => !i.is_durable), [realItems]);

  const avgDurableCpu = durable.length ? durable.reduce((s, i) => s + getItemCpu(i), 0) / durable.length : 0;
  const avgConsumableCpu = consumable.length
    ? consumable.reduce((s, i) => s + getItemCpu(i), 0) / consumable.length
    : 0;

  const suggestions = useMemo(() => {
    const lines: string[] = [];
    if (attention.expiringCount > 0) {
      lines.push(
        `有 ${attention.expiringCount} 件开封消耗品在 ${expiryWindowDays} 天内到期或已过期，优先用完可减少浪费。`
      );
    }
    if (attention.lowStock.length > 0) {
      lines.push(`低库存 ${attention.lowStock.length} 件（剩余 ≤ ${lowStockThreshold}），适合列入补货清单。`);
    }
    if (attention.dustSuspects.length > 0) {
      lines.push(
        `吃灰关注 ${attention.dustSuspects.length} 件：开封满 ${dustDays} 天且尚未记录使用，可考虑用起来或整理处置。`
      );
    }
    if (attention.lowPaybackDurables.length > 0) {
      lines.push("部分耐用品回本进度仍偏低，提高使用频率有助于摊薄日均成本。");
    }
    if (wishCount > 0) {
      lines.push(`心愿清单 ${wishCount} 件：仍为计划项，不计入库存；购入后记得在仓库「心愿」里转正。`);
    }
    if (lines.length === 0) {
      lines.push("当前没有突出风险项，保持录入与使用记录即可。");
    }
    return lines;
  }, [
    attention.dustSuspects.length,
    attention.expiringCount,
    attention.lowPaybackDurables.length,
    attention.lowStock.length,
    dustDays,
    expiryWindowDays,
    lowStockThreshold,
    wishCount,
  ]);

  const hasAction =
    attention.expiring.length > 0 ||
    attention.lowStock.length > 0 ||
    attention.dustSuspects.length > 0 ||
    attention.lowPaybackDurables.length > 0;

  const periodStats = useMemo(() => {
    const start = periodStartByKey(periodKey);
    const startIso = start.toISOString();
    const startDay = startIso.slice(0, 10);
    const evInRange = events.filter((e) => e.created_at >= startIso);
    return {
      startDay,
      inbound: evInRange.filter((e) => e.event_type === "入仓").length,
      replenish: evInRange.filter((e) => e.event_type === "补货").length,
      dispose: evInRange.filter((e) => e.event_type === "处置闭环").length,
      newByBuyDate: items.filter(
        (i) =>
          i.buy_date >= startDay &&
          i.status !== "wish" &&
          i.status !== "disposed"
      ).length,
    };
  }, [events, items, periodKey]);

  const strategyCards = useMemo(() => {
    const cards: Array<{ title: string; body: string }> = [];
    if (attention.lowStock.length > 0) {
      cards.push({
        title: "补货节奏建议",
        body: `低库存 ${attention.lowStock.length} 件，建议本周一次性补齐常用品，减少零散采购。`,
      });
    }
    if (attention.dustSuspects.length > 0) {
      cards.push({
        title: "吃灰止损建议",
        body: `有 ${attention.dustSuspects.length} 件耐用品长期未用，可先尝试连续 7 天打卡；仍不用再考虑处置。`,
      });
    }
    if (cards.length === 0) {
      cards.push({
        title: "稳定期建议",
        body: "当前结构较健康，可保持现有录入与使用节奏，按月复盘即可。",
      });
    }
    return cards;
  }, [attention.dustSuspects.length, attention.lowStock.length]);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.container, { paddingTop: insets.top + 8, paddingBottom: 120, flexGrow: 1 }]}
    >
      <Text style={styles.title}>生活决策</Text>
      <Text style={styles.subtitle}>与首页预警同源；这里展开说明与快捷入口</Text>

      <View style={styles.periodCard}>
        <View style={styles.periodHeadRow}>
          <Text style={styles.periodTitle}>
            {periodKey === "month" ? "本月" : periodKey === "quarter" ? "本季度" : "本年度"} · 动态摘要
          </Text>
          <View style={styles.periodTabs}>
            <Pressable
              onPress={() => setPeriodKey("month")}
              style={[styles.periodTab, periodKey === "month" && styles.periodTabActive]}
            >
              <Text style={[styles.periodTabText, periodKey === "month" && styles.periodTabTextActive]}>月</Text>
            </Pressable>
            <Pressable
              onPress={() => setPeriodKey("quarter")}
              style={[styles.periodTab, periodKey === "quarter" && styles.periodTabActive]}
            >
              <Text style={[styles.periodTabText, periodKey === "quarter" && styles.periodTabTextActive]}>季</Text>
            </Pressable>
            <Pressable
              onPress={() => setPeriodKey("year")}
              style={[styles.periodTab, periodKey === "year" && styles.periodTabActive]}
            >
              <Text style={[styles.periodTabText, periodKey === "year" && styles.periodTabTextActive]}>年</Text>
            </Pressable>
          </View>
        </View>
        <Text style={styles.periodLine}>入仓记录（事件） {periodStats.inbound} 次</Text>
        <Text style={styles.periodLine}>补货 {periodStats.replenish} 次</Text>
        <Text style={styles.periodLine}>处置归档 {periodStats.dispose} 次</Text>
        <Text style={styles.periodLine}>
          新登记购买（按购买日） {periodStats.newByBuyDate} 件
        </Text>
        <Text style={styles.periodLineMuted}>
          当前临期关注（全库） {attention.expiringCount} 件 · 与上方芯片同源
        </Text>
        <Text style={styles.periodFoot}>
          统计窗口：自 {periodStats.startDay} 起；无数据时各行为 0 属正常。
        </Text>
      </View>

      <View style={styles.vizCard}>
        <Text style={styles.vizTitle}>入仓结构（已入仓，不含杂物堆 / 心愿）</Text>
        <View style={styles.vizBar}>
          {durable.length > 0 ? (
            <View style={[styles.vizSegBlue, { flex: Math.max(1, durable.length) }]} />
          ) : null}
          {consumable.length > 0 ? (
            <View style={[styles.vizSegGreen, { flex: Math.max(1, consumable.length) }]} />
          ) : null}
          {durable.length === 0 && consumable.length === 0 ? <View style={styles.vizSegEmpty} /> : null}
        </View>
        <Text style={styles.vizLegend}>
          耐用品 {durable.length} 件 · 消耗品 {consumable.length} 件
          {durable.length + consumable.length > 0
            ? `（约 ${Math.round(
                (durable.length / Math.max(1, durable.length + consumable.length)) * 100
              )}% / ${Math.round(
                (consumable.length / Math.max(1, durable.length + consumable.length)) * 100
              )}%）`
            : ""}
        </Text>
      </View>

      <View style={styles.statRow}>
        <Pressable
          style={({ pressed }) => [styles.statChip, pressed && styles.statChipPressed]}
          onPress={() => navigation.navigate("PriorityFocus", { lens: "expiry" })}
          accessibilityRole="button"
          accessibilityLabel="临期关注"
        >
          <Text style={styles.statNum}>{attention.expiringCount}</Text>
          <Text style={styles.statLabel}>临期关注</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.statChip, pressed && styles.statChipPressed]}
          onPress={() => navigation.navigate("PriorityFocus", { lens: "lowStock" })}
          accessibilityRole="button"
          accessibilityLabel="低库存"
        >
          <Text style={styles.statNum}>{attention.lowStock.length}</Text>
          <Text style={styles.statLabel}>低库存</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.statChip, pressed && styles.statChipPressed]}
          onPress={() => navigation.navigate("PriorityFocus", { lens: "dust" })}
          accessibilityRole="button"
          accessibilityLabel="吃灰关注"
        >
          <Text style={styles.statNum}>{attention.dustSuspects.length}</Text>
          <Text style={styles.statLabel}>吃灰关注</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.statChip, pressed && styles.statChipPressed]}
          onPress={() => navigation.navigate("Tabs", { screen: "Warehouse", params: { focusSection: "wish" } })}
          accessibilityRole="button"
          accessibilityLabel="心愿清单"
        >
          <Text style={styles.statNum}>{wishCount}</Text>
          <Text style={styles.statLabel}>心愿</Text>
        </Pressable>
      </View>

      <View style={styles.darkCard}>
        <Text style={styles.darkTitle}>智能建议</Text>
        {suggestions.map((line, idx) => (
          <Text key={idx} style={styles.darkText}>
            · {line}
          </Text>
        ))}
        <Text style={styles.darkTip}>阈值可在「我的」里调整临期窗口、低库存与吃灰天数。</Text>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>策略建议（深度版）</Text>
        {strategyCards.map((c) => (
          <View key={c.title} style={styles.strategyRow}>
            <Text style={styles.strategyTitle}>{c.title}</Text>
            <Text style={styles.strategyBody}>{c.body}</Text>
          </View>
        ))}
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>资产概况（已入仓，不含心愿/处置）</Text>
        <Text style={styles.cardText}>
          耐用品 {durable.length} 件 · 消耗品 {consumable.length} 件
          {miscCount > 0 ? ` · 杂物堆 ${miscCount} 件（打包不计入上方均值）` : ""}
        </Text>
        <Text style={styles.cardText}>耐用品平均日持有成本: ¥{avgDurableCpu.toFixed(2)}</Text>
        <Text style={styles.cardText}>消耗品平均单次成本: ¥{avgConsumableCpu.toFixed(2)}</Text>
      </View>

      {hasAction ? (
        <View style={styles.card}>
          <View style={styles.cardHead}>
            <Text style={styles.cardTitle}>需要行动</Text>
            <Pressable onPress={() => navigation.navigate("PriorityFocus")}>
              <Text style={styles.link}>排序管理</Text>
            </Pressable>
          </View>

          {attention.expiring.length > 0 ? (
            <>
              <Text style={styles.sectionTag}>消耗品临期</Text>
              {attention.expiring.map(({ item, days }) => (
                <Pressable
                  key={`exp-${item.id}`}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  onPress={() => navigation.navigate("ItemDetail", { itemId: item.id })}
                >
                  <ItemCover imagePath={item.image_path} iconEmoji={item.icon_emoji} size={40} />
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle}>{item.name}</Text>
                    <Text style={styles.rowSub}>
                      {days < 0 ? `已过期 ${-days} 天` : `${days} 天后到期（窗口 ${expiryWindowDays} 天）`}
                    </Text>
                  </View>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              ))}
            </>
          ) : null}

          {attention.lowStock.length > 0 ? (
            <>
              <Text style={[styles.sectionTag, attention.expiring.length > 0 && styles.sectionSpaced]}>低库存</Text>
              {attention.lowStock.map((item) => (
                <Pressable
                  key={`low-${item.id}`}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  onPress={() => navigation.navigate("ItemDetail", { itemId: item.id })}
                >
                  <ItemCover imagePath={item.image_path} iconEmoji={item.icon_emoji} size={40} />
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle}>{item.name}</Text>
                    <Text style={styles.rowSub}>
                      剩余 {item.quantity_remaining ?? 0}/{item.quantity_total ?? 0}
                      {item.unit_label ?? "件"}
                    </Text>
                  </View>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              ))}
            </>
          ) : null}

          {attention.dustSuspects.length > 0 ? (
            <>
              <Text
                style={[
                  styles.sectionTag,
                  (attention.expiring.length > 0 || attention.lowStock.length > 0) && styles.sectionSpaced,
                ]}
              >
                吃灰关注
              </Text>
              {attention.dustSuspects.map((item) => (
                <Pressable
                  key={`dust-${item.id}`}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  onPress={() => navigation.navigate("ItemDetail", { itemId: item.id })}
                >
                  <ItemCover imagePath={item.image_path} iconEmoji={item.icon_emoji} size={40} />
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle}>{item.name}</Text>
                    <Text style={styles.rowSub}>
                      开封 {item.opened_date ? daysSinceOpen(item.opened_date) : 0} 天 · 未记录使用
                    </Text>
                  </View>
                  <Text style={styles.chevron}>›</Text>
                </Pressable>
              ))}
            </>
          ) : null}

          {attention.lowPaybackDurables.length > 0 ? (
            <>
              <Text
                style={[
                  styles.sectionTag,
                  (attention.expiring.length > 0 ||
                    attention.lowStock.length > 0 ||
                    attention.dustSuspects.length > 0) &&
                    styles.sectionSpaced,
                ]}
              >
                回本待提升
              </Text>
              {attention.lowPaybackDurables.map(({ item, pct }) => (
                <Pressable
                  key={`pb-${item.id}`}
                  style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  onPress={() => navigation.navigate("ItemDetail", { itemId: item.id })}
                >
                  <ItemCover imagePath={item.image_path} iconEmoji={item.icon_emoji} size={40} />
                  <View style={styles.rowText}>
                    <Text style={styles.rowTitle}>{item.name}</Text>
                    <View style={styles.miniTrack}>
                      <View style={[styles.miniFill, { width: `${Math.min(100, pct)}%` }]} />
                    </View>
                  </View>
                  <Text style={styles.pct}>{pct}%</Text>
                </Pressable>
              ))}
            </>
          ) : null}
        </View>
      ) : (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>需要行动</Text>
          <Text style={styles.cardText}>暂无临期、低库存、吃灰或回本待跟进项。</Text>
          <Pressable style={styles.inlineLinkWrap} onPress={() => navigation.navigate("PriorityFocus")}>
            <Text style={styles.link}>打开优先级列表</Text>
          </Pressable>
        </View>
      )}

      <Pressable style={styles.timelineBtn} onPress={() => navigation.navigate("Timeline")}>
        <Text style={styles.timelineBtnText}>查看管家日记（时间线）</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { backgroundColor: colors.background },
  container: { backgroundColor: colors.background, padding: 16, gap: 12 },
  title: { fontSize: 24, fontWeight: "800", color: colors.text },
  subtitle: { color: colors.textMuted, marginTop: -2, marginBottom: 2 },
  periodCard: {
    borderRadius: 18,
    padding: 14,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: colors.border,
    gap: 6,
  },
  periodHeadRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  periodTitle: { fontWeight: "800", color: colors.text, fontSize: 16 },
  periodTabs: { flexDirection: "row", gap: 6 },
  periodTab: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "rgba(248,250,252,0.85)",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  periodTabActive: { backgroundColor: "rgba(37,99,235,0.10)", borderColor: "rgba(37,99,235,0.35)" },
  periodTabText: { color: colors.textMuted, fontWeight: "900", fontSize: 12 },
  periodTabTextActive: { color: colors.primaryBlue },
  periodLine: { color: colors.text, fontWeight: "600", fontSize: 14 },
  periodLineMuted: { color: colors.textMuted, fontSize: 13, marginTop: 4 },
  periodFoot: { color: "#94A3B8", fontSize: 11, marginTop: 6, lineHeight: 16 },
  vizCard: {
    borderRadius: 18,
    padding: 14,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  vizTitle: { fontWeight: "800", color: colors.text, fontSize: 15 },
  vizBar: {
    flexDirection: "row",
    height: 14,
    borderRadius: 8,
    overflow: "hidden",
    backgroundColor: "#E2E8F0",
  },
  vizSegBlue: { backgroundColor: colors.primaryBlue },
  vizSegGreen: { backgroundColor: colors.growthGreen },
  vizSegEmpty: { flex: 1, backgroundColor: "#E2E8F0" },
  vizLegend: { fontSize: 13, color: colors.textMuted, fontWeight: "600" },
  statRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  statChip: {
    flexGrow: 1,
    minWidth: "22%",
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 8,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
  },
  statChipPressed: { opacity: 0.88 },
  statNum: { fontSize: 18, fontWeight: "800", color: colors.text },
  statLabel: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  darkCard: { borderRadius: 18, padding: 14, backgroundColor: "#0F172A", gap: 8 },
  darkTitle: { color: "white", fontWeight: "700" },
  darkText: { color: "#CBD5E1", lineHeight: 20, fontSize: 13 },
  darkTip: { color: "#94A3B8", fontSize: 12, marginTop: 4 },
  card: {
    borderRadius: 18,
    padding: 14,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  cardHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cardTitle: { color: colors.text, fontWeight: "700" },
  cardText: { color: colors.textMuted, lineHeight: 20 },
  strategyRow: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#F8FAFC",
    padding: 10,
    gap: 4,
  },
  strategyTitle: { color: colors.text, fontWeight: "800", fontSize: 14 },
  strategyBody: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  link: { color: colors.primaryBlue, fontWeight: "700", fontSize: 13 },
  inlineLinkWrap: { alignSelf: "flex-start", marginTop: 4 },
  sectionTag: { fontSize: 12, fontWeight: "800", color: colors.textMuted, marginTop: 4 },
  sectionSpaced: { marginTop: 12 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowText: { flex: 1, minWidth: 0 },
  rowTitle: { fontWeight: "700", color: colors.text },
  rowSub: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  chevron: { fontSize: 20, color: colors.textMuted, fontWeight: "300" },
  pct: { fontWeight: "800", color: colors.primaryBlue, minWidth: 36, textAlign: "right" },
  miniTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: "#E2E8F0",
    overflow: "hidden",
    marginTop: 6,
  },
  miniFill: { height: "100%", backgroundColor: colors.primaryBlue, borderRadius: 999 },
  pressed: { opacity: 0.88 },
  timelineBtn: {
    alignSelf: "center",
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  timelineBtnText: { color: colors.primaryBlue, fontWeight: "700" },
});
