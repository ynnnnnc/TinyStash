import { useCallback, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { ScreenBackBar } from "../components/ScreenBackBar";
import { colors } from "../theme/colors";
import { ACHIEVEMENT_DEFS } from "../services/achievements";
import { getAchievementsUnlocked } from "../db/database";

export function AchievementsScreen() {
  const [unlocked, setUnlocked] = useState<string[]>([]);

  useFocusEffect(
    useCallback(() => {
      void (async () => {
        setUnlocked(await getAchievementsUnlocked());
      })();
    }, [])
  );

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      <ScreenBackBar subtitle="本地勋章 · 只增不减" />
      <Text style={styles.title}>成就与里程碑</Text>
      <Text style={styles.sub}>满足条件后自动点亮；数据清空会重置记录。</Text>

      {ACHIEVEMENT_DEFS.map((def) => {
        const ok = unlocked.includes(def.id);
        return (
          <View key={def.id} style={[styles.row, ok && styles.rowDone]}>
            <Text style={styles.badge}>{ok ? "✓" : "○"}</Text>
            <View style={styles.rowText}>
              <Text style={styles.rowTitle}>{def.title}</Text>
              <Text style={styles.rowDesc}>{def.desc}</Text>
            </View>
          </View>
        );
      })}

      <View style={styles.hintBox}>
        <Text style={styles.hintText}>
          小仓会持续默默记账；更多勋章可在后续版本加入（如连续打卡、分类收集家等）。
        </Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, paddingBottom: 120, gap: 10 },
  title: { fontSize: 24, fontWeight: "800", color: colors.text },
  sub: { color: colors.textMuted, marginBottom: 8 },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  rowDone: { borderColor: "#86EFAC", backgroundColor: "#F0FDF4" },
  badge: { fontSize: 22, fontWeight: "900", color: colors.primaryBlue, width: 28 },
  rowText: { flex: 1, gap: 4 },
  rowTitle: { fontWeight: "800", color: colors.text, fontSize: 16 },
  rowDesc: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  hintBox: { marginTop: 8, padding: 12, borderRadius: 14, backgroundColor: "#EEF2FF" },
  hintText: { color: "#4338CA", fontSize: 12, lineHeight: 18 },
});
