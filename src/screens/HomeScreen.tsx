import { useEffect, useMemo } from "react";
import { Alert, Image, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useAppData } from "../state/AppDataContext";
import { colors } from "../theme/colors";
import { getItemCpu } from "../utils/cpu";
import { AssetHealthRing } from "../components/AssetHealthRing";
import { ItemCover } from "../components/ItemCover";
import { computeAttentionSignals, daysSinceOpen } from "../utils/attentionSignals";
import { ACHIEVEMENT_DEFS } from "../services/achievements";
import { getItemTypeCode } from "../utils/itemType";

function healthLabel(score: number): string {
  if (score >= 80) return "良性循环";
  if (score >= 60) return "平稳运行";
  if (score >= 40) return "需要关注";
  return "建议整理";
}

export function HomeScreen() {
  const {
    items,
    expiryWindowDays,
    lowStockThreshold,
    dustDays,
    user,
    newlyUnlockedAchievementIds,
    acknowledgeNewAchievements,
  } = useAppData();
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();

  const stats = useMemo(() => {
    const totalCost = items.reduce((sum, item) => sum + item.original_price, 0);
    const using = items.filter((i) => i.status === "using");
    const usingDurables = using.filter((i) => getItemTypeCode(i as any) === 1 && (i.is_misc_bundle ?? 0) !== 1);

    const todayEstimate = using.reduce((sum, item) => sum + getItemCpu(item), 0);
    const avgDailyAmongDurables = usingDurables.length
      ? usingDurables.reduce((s, i) => s + getItemCpu(i), 0) / usingDurables.length
      : 0;

    const attention = computeAttentionSignals(items, { expiryWindowDays, lowStockThreshold, dustDays });

    return {
      totalCost,
      todayEstimate,
      avgDailyAmongDurables,
      ...attention,
    };
  }, [items, expiryWindowDays, lowStockThreshold, dustDays]);

  const aiLine = useMemo(() => {
    const n = stats.expiringCount;
    const tail =
      n > 0
        ? `有 ${n} 件开封消耗品处于临期关注窗口（${expiryWindowDays} 天内），建议尽快使用。`
        : "暂无临期消耗品，保持节奏即可。";
    const extraLow = stats.lowStock.length;
    const extraDust = stats.dustSuspects.length;
    const extra =
      extraLow > 0 || extraDust > 0
        ? ` 另有低库存 ${extraLow} 件、吃灰关注 ${extraDust} 件。`
        : "";
    return `当前在库 ${items.length} 件，使用中 ${stats.usingCount} 件。${tail}${extra}`;
  }, [items.length, stats.expiringCount, stats.usingCount, stats.lowStock.length, stats.dustSuspects.length, expiryWindowDays]);

  useEffect(() => {
    if (newlyUnlockedAchievementIds.length === 0) return;
    const lines = newlyUnlockedAchievementIds
      .map((id) => ACHIEVEMENT_DEFS.find((x) => x.id === id)?.title ?? id)
      .join("、");
    Alert.alert("解锁新成就", `已解锁：${lines}`);
    acknowledgeNewAchievements();
  }, [acknowledgeNewAchievements, newlyUnlockedAchievementIds]);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[
        styles.container,
        { paddingTop: insets.top + 10, paddingBottom: 120, flexGrow: 1 },
      ]}
    >
      <View style={styles.topBar}>
        <Pressable
          style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          onPress={() => navigation.navigate("Timeline")}
          accessibilityRole="button"
          accessibilityLabel="管家日记与动态"
        >
          <Text style={styles.topIcon}>🔔</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.avatar, pressed && styles.pressed]}
          onPress={() => navigation.navigate("Tabs", { screen: "Me" })}
          accessibilityRole="button"
          accessibilityLabel="我的"
        >
          {user?.avatar_path ? (
            <Image source={{ uri: user.avatar_path }} style={styles.avatarImg} resizeMode="cover" />
          ) : (
            <Text style={styles.avatarGlyph}>👤</Text>
          )}
        </Pressable>
      </View>

      <View style={styles.hero}>
        <Text style={styles.heroTitle}>TingStash.</Text>
        <Text style={styles.heroSub}>小物归仓 · 生活不慌</Text>
      </View>

      <Pressable style={styles.aiCard} onPress={() => navigation.navigate("Insights")}>
        <View style={styles.aiCardTop}>
          <Text style={styles.aiSparkle}>✨</Text>
          <Text style={styles.aiTitle}>AI 管家摘要</Text>
        </View>
        <Text style={styles.aiHighlight}>
          临期关注 {stats.expiringCount} 件 · 折旧目标随使用更稳
        </Text>
        <Text style={styles.aiText}>{aiLine}</Text>
        <Text style={styles.aiHint}>点击查看洞察 →</Text>
      </Pressable>

      <Pressable
        style={({ pressed }) => [styles.stewardCard, pressed && styles.pressed]}
        onPress={() => navigation.navigate("Timeline")}
        accessibilityRole="button"
        accessibilityLabel="管家记录"
      >
        <View style={styles.stewardCardTop}>
          <Text style={styles.stewardIcon}>📖</Text>
          <Text style={styles.stewardTitle}>管家记录</Text>
        </View>
        <Text style={styles.stewardSub}>时间线：入库、使用、处置与备忘</Text>
        <Text style={styles.stewardHint}>点击查看时间线 →</Text>
      </Pressable>

      <View style={styles.twinRow}>
        <View style={styles.twinCard}>
          <Text style={styles.twinLabel}>总计录入成本</Text>
          <Text style={styles.twinValue}>¥{stats.totalCost.toFixed(2)}</Text>
        </View>
        <View style={styles.twinCard}>
          <Text style={styles.twinLabel}>平均日均消耗</Text>
          <Text style={[styles.twinValue, styles.twinValueAccent]}>
            ¥{stats.avgDailyAmongDurables.toFixed(2)}
          </Text>
          <Text style={styles.twinFoot}>仅统计使用中耐用品日均</Text>
        </View>
      </View>

      <View style={styles.miniMetric}>
        <Text style={styles.miniMetricLabel}>今日预估消耗（使用中）</Text>
        <Text style={styles.miniMetricValue}>¥{stats.todayEstimate.toFixed(2)}</Text>
        <Text style={styles.miniMetricHint}>耐用品按天、消耗品按次/单位成本估算</Text>
      </View>

      <View style={styles.card}>
        <View style={styles.cardHead}>
          <Text style={styles.cardTitle}>优先级关注列表</Text>
          <Pressable onPress={() => navigation.navigate("PriorityFocus")}>
            <Text style={styles.cardFilter}>查看全部</Text>
          </Pressable>
        </View>

        {stats.expiring.length > 0 && (
          <>
            <Text style={styles.sectionTag}>消耗品预警</Text>
            {stats.expiring.map(({ item, days }) => (
              <Pressable
                key={`exp-${item.id}`}
                style={({ pressed }) => [styles.priorityRow, pressed && styles.pressed]}
                onPress={() => navigation.navigate("ItemDetail", { itemId: item.id })}
              >
                <View style={styles.priorityLeft}>
                  <View style={styles.priorityLeftRow}>
                    <ItemCover imagePath={item.image_path} iconEmoji={item.icon_emoji} size={34} />
                    <View style={styles.priorityTextCol}>
                      <Text style={styles.itemName}>{item.name}</Text>
                      <Text style={styles.itemCost}>
                        {days < 0 ? `已过期 ${-days} 天` : `${days} 天后到期`}
                      </Text>
                    </View>
                  </View>
                </View>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            ))}
          </>
        )}

        {stats.lowStock.length > 0 && (
          <>
            <Text style={[styles.sectionTag, stats.expiring.length > 0 && styles.sectionTagSpaced]}>低库存</Text>
            {stats.lowStock.map((item) => (
              <Pressable
                key={`low-${item.id}`}
                style={({ pressed }) => [styles.priorityRow, pressed && styles.pressed]}
                onPress={() => navigation.navigate("ItemDetail", { itemId: item.id })}
              >
                <View style={styles.priorityLeft}>
                  <View style={styles.priorityLeftRow}>
                    <ItemCover imagePath={item.image_path} iconEmoji={item.icon_emoji} size={34} />
                    <View style={styles.priorityTextCol}>
                      <Text style={styles.itemName}>{item.name}</Text>
                      <Text style={styles.itemCost}>
                        剩余 {item.quantity_remaining ?? 0}/{item.quantity_total ?? 0}
                        {item.unit_label ?? "件"}（阈值 ≤{lowStockThreshold}）
                      </Text>
                    </View>
                  </View>
                </View>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            ))}
          </>
        )}

        {stats.dustSuspects.length > 0 && (
          <>
            <Text
              style={[
                styles.sectionTag,
                (stats.expiring.length > 0 || stats.lowStock.length > 0) && styles.sectionTagSpaced,
              ]}
            >
              吃灰关注
            </Text>
            {stats.dustSuspects.map((item) => (
              <Pressable
                key={`dust-${item.id}`}
                style={({ pressed }) => [styles.priorityRow, pressed && styles.pressed]}
                onPress={() => navigation.navigate("ItemDetail", { itemId: item.id })}
              >
                <View style={styles.priorityLeft}>
                  <View style={styles.priorityLeftRow}>
                    <ItemCover imagePath={item.image_path} iconEmoji={item.icon_emoji} size={34} />
                    <View style={styles.priorityTextCol}>
                      <Text style={styles.itemName}>{item.name}</Text>
                      <Text style={styles.itemCost}>
                        开封 {daysSinceOpen(item.opened_date!)} 天 · 尚未记录使用（≥{dustDays} 天）
                      </Text>
                    </View>
                  </View>
                </View>
                <Text style={styles.chevron}>›</Text>
              </Pressable>
            ))}
          </>
        )}

        {stats.lowPaybackDurables.length > 0 && (
          <>
            <Text
              style={[
                styles.sectionTag,
                (stats.expiring.length > 0 || stats.lowStock.length > 0 || stats.dustSuspects.length > 0) &&
                  styles.sectionTagSpaced,
              ]}
            >
              耐用品追踪
            </Text>
            {stats.lowPaybackDurables.map(({ item, pct }) => (
              <Pressable
                key={`pb-${item.id}`}
                style={({ pressed }) => [styles.priorityRow, pressed && styles.pressed]}
                onPress={() => navigation.navigate("ItemDetail", { itemId: item.id })}
              >
                <View style={styles.priorityLeft}>
                  <View style={styles.priorityLeftRow}>
                    <ItemCover imagePath={item.image_path} iconEmoji={item.icon_emoji} size={34} />
                    <View style={styles.priorityTextCol}>
                      <Text style={styles.itemName}>{item.name}</Text>
                      <View style={styles.progressTrack}>
                        <View style={[styles.progressFill, { width: `${Math.min(100, pct)}%` }]} />
                      </View>
                    </View>
                  </View>
                </View>
                <Text style={styles.paybackPct}>{pct}%</Text>
              </Pressable>
            ))}
          </>
        )}

        {stats.expiring.length === 0 &&
          stats.lowStock.length === 0 &&
          stats.dustSuspects.length === 0 &&
          stats.lowPaybackDurables.length === 0 && (
          <Text style={styles.empty}>暂无临期、低库存、吃灰或回本待跟进项</Text>
        )}
      </View>

      <Pressable
        style={({ pressed }) => [styles.healthCard, pressed && styles.pressed]}
        onPress={() => navigation.navigate("Timeline")}
        accessibilityRole="button"
        accessibilityLabel="资产健康仪，打开管家日记"
      >
        <Text style={styles.cardTitle}>资产健康仪</Text>
        <Text style={styles.healthMeta}>评价：{healthLabel(stats.assetHealth)}</Text>
        <View style={styles.healthBody}>
          <AssetHealthRing percent={stats.assetHealth} size={128} stroke={11} />
          <View style={styles.healthSide}>
            <Text style={styles.healthSideText}>
              综合在库利用率、临期压力与活跃使用度，环形为当前健康度参考。
            </Text>
            <View style={styles.timelineLink}>
              <Text style={styles.timelineLinkText}>打开管家日记</Text>
              <Text style={styles.arrow}>→</Text>
            </View>
          </View>
        </View>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { backgroundColor: colors.background },
  container: { paddingHorizontal: 16, gap: 14, backgroundColor: colors.background },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 10,
  },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.85)",
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  topIcon: { fontSize: 20 },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#E0E7FF",
    borderWidth: 2,
    borderColor: "rgba(255,255,255,0.95)",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarImg: { width: 42, height: 42 },
  avatarGlyph: { fontSize: 18 },
  chevron: { fontSize: 22, color: colors.textMuted, fontWeight: "300", flexShrink: 0 },
  arrow: { fontSize: 16, color: colors.primaryBlue, fontWeight: "700" },
  pressed: { opacity: 0.88 },
  hero: { marginTop: -4, marginBottom: 2 },
  heroTitle: { fontSize: 28, fontWeight: "900", color: colors.text, letterSpacing: -0.5 },
  heroSub: { color: colors.textMuted, marginTop: 4, fontSize: 13, fontWeight: "600" },
  aiCard: {
    borderRadius: 24,
    backgroundColor: "rgba(238,242,255,0.95)",
    borderWidth: 1,
    borderColor: "#C7D2FE",
    padding: 16,
    gap: 8,
  },
  aiCardTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  aiSparkle: { fontSize: 18 },
  aiTitle: { fontWeight: "800", color: colors.primaryBlue, fontSize: 16 },
  aiHighlight: { color: colors.text, fontWeight: "700", fontSize: 14 },
  aiText: { color: "#334155", lineHeight: 22, fontSize: 14 },
  aiHint: { color: colors.primaryBlue, fontWeight: "700", fontSize: 12, marginTop: 2 },
  stewardCard: {
    borderRadius: 24,
    backgroundColor: "rgba(255,253,248,0.98)",
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 8,
  },
  stewardCardTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  stewardIcon: { fontSize: 18 },
  stewardTitle: { fontWeight: "800", color: colors.text, fontSize: 16 },
  stewardSub: { color: "#334155", lineHeight: 22, fontSize: 14 },
  stewardHint: { color: colors.primaryBlue, fontWeight: "700", fontSize: 12, marginTop: 2 },
  twinRow: { flexDirection: "row", gap: 12 },
  twinCard: {
    flex: 1,
    borderRadius: 22,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 6,
  },
  twinLabel: { color: colors.textMuted, fontSize: 12, fontWeight: "600" },
  twinValue: { fontSize: 22, fontWeight: "900", color: colors.text },
  twinValueAccent: { color: colors.primaryBlue },
  twinFoot: { fontSize: 10, color: colors.textMuted },
  miniMetric: {
    borderRadius: 18,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 4,
  },
  miniMetricLabel: { fontSize: 12, color: colors.textMuted, fontWeight: "600" },
  miniMetricValue: { fontSize: 18, fontWeight: "800", color: colors.primaryBlue },
  miniMetricHint: { fontSize: 11, color: colors.textMuted },
  card: {
    borderRadius: 24,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 10,
  },
  cardHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  cardTitle: { fontWeight: "800", color: colors.text, fontSize: 16 },
  cardFilter: { fontSize: 12, color: colors.primaryBlue, fontWeight: "700" },
  sectionTag: { fontSize: 11, fontWeight: "800", color: colors.textMuted, letterSpacing: 0.5 },
  sectionTagSpaced: { marginTop: 6 },
  priorityRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  priorityLeft: { flex: 1, minWidth: 0, paddingRight: 8 },
  priorityLeftRow: { flexDirection: "row", alignItems: "center", gap: 10, flex: 1, minWidth: 0 },
  priorityTextCol: { flex: 1, minWidth: 0, gap: 4 },
  itemName: { color: colors.text, fontWeight: "700", fontSize: 15, flexShrink: 1 },
  itemCost: { color: colors.warning, fontSize: 12, marginTop: 4, fontWeight: "600" },
  progressTrack: {
    marginTop: 8,
    height: 6,
    borderRadius: 999,
    backgroundColor: "#F1F5F9",
    overflow: "hidden",
  },
  progressFill: { height: "100%", backgroundColor: colors.primaryBlue, borderRadius: 999 },
  paybackPct: {
    fontWeight: "800",
    color: colors.primaryBlue,
    fontSize: 14,
    minWidth: 40,
    textAlign: "right",
    flexShrink: 0,
  },
  empty: { color: colors.textMuted, paddingVertical: 8 },
  healthCard: {
    borderRadius: 24,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 10,
    marginBottom: 8,
  },
  healthMeta: { color: colors.textMuted, fontSize: 13 },
  healthBody: { flexDirection: "row", alignItems: "center", gap: 16, marginTop: 4 },
  healthSide: { flex: 1, minWidth: 0, gap: 12 },
  healthSideText: { color: colors.textMuted, fontSize: 13, lineHeight: 20 },
  timelineLink: { flexDirection: "row", alignItems: "center", gap: 6 },
  timelineLinkText: { color: colors.primaryBlue, fontWeight: "800", fontSize: 14 },
});
