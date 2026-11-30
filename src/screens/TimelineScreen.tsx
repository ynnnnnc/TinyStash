import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useMemo, useState } from "react";
import { useNavigation } from "@react-navigation/native";
import { useAppData } from "../state/AppDataContext";
import { colors } from "../theme/colors";
import { ScreenBackBar } from "../components/ScreenBackBar";
import { getItemTypeCode } from "../utils/itemType";
import {
  TIMELINE_FILTER_KEYS,
  TIMELINE_FILTER_LABELS,
  type TimelineFilterKey,
  eventMatchesTimelineFilter,
  timelineAccentForEvent,
  timelineButlerLine,
} from "../utils/timelineEventPresentation";

function isoDate(iso: string) {
  return iso.slice(0, 10);
}

export function TimelineScreen() {
  const navigation = useNavigation<any>();
  const { events, items, containers } = useAppData();
  const [filterKey, setFilterKey] = useState<TimelineFilterKey>("all");
  const itemById = useMemo(() => new Map(items.map((it) => [it.id, it] as const)), [items]);
  const itemNameById = useMemo(() => {
    const map = new Map<number, string>();
    for (const it of items) map.set(it.id, it.name);
    return map;
  }, [items]);
  const filteredByType = useMemo(
    () =>
      events.filter((e) => {
        if (!eventMatchesTimelineFilter(e, filterKey)) return false;
        const item = itemById.get(e.item_id);
        // 历史版本曾同时写服务打卡与时间线；服务详情的打卡清单是唯一入口。
        return !(
          item &&
          getItemTypeCode(item) === 2 &&
          ["记录使用", "补录打卡", "删除打卡", "撤销使用"].includes(e.event_type)
        );
      }),
    [events, filterKey, itemById]
  );

  const grouped = useMemo(() => {
    const map = new Map<string, typeof filteredByType>();
    for (const ev of filteredByType) {
      const key = isoDate(ev.created_at);
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(ev);
    }
    const entries = Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
    return entries.map(([date, list]) => ({ date, list }));
  }, [filteredByType]);

  const emptyHint =
    events.length === 0
      ? "暂无事件记录。先在「仓库」用 + 录入一个物品。"
      : filterKey !== "all"
        ? "没有符合当前筛选的事件，试试「全部」。"
        : "暂无事件记录。";

  return (
    <View style={styles.container}>
      <ScreenBackBar
        right={
          <Pressable
            onPress={() => navigation.navigate("BarcodeScan")}
            style={({ pressed }) => [styles.scanBtn, pressed && { opacity: 0.8 }]}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="扫码"
          >
            <Text style={styles.scanBtnText}>扫码</Text>
          </Pressable>
        }
      />
      <View style={styles.header}>
        <Text style={styles.title}>管家日记</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipRow}
        >
          {TIMELINE_FILTER_KEYS.map((key) => (
            <Pressable
              key={key}
              onPress={() => setFilterKey(key)}
              style={[styles.chip, filterKey === key && styles.chipActive]}
            >
              <Text style={[styles.chipText, filterKey === key && styles.chipTextActive]}>
                {TIMELINE_FILTER_LABELS[key]}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <FlatList
        data={grouped}
        keyExtractor={(g) => g.date}
        contentContainerStyle={styles.list}
        renderItem={({ item: group }) => (
          <View style={styles.group}>
            <Text style={styles.dateLabel}>{group.date}</Text>
            {group.list.map((ev) => {
              const item = itemById.get(ev.item_id);
              const accent = timelineAccentForEvent(ev, item);
              const accentStyle =
                accent === "durable"
                  ? styles.cardAccentDurable
                  : accent === "consumable"
                    ? styles.cardAccentConsumable
                    : styles.cardAccentNeutral;
              return (
                <View key={ev.id} style={[styles.eventCard, accentStyle]}>
                  <Text style={styles.eventTitle}>
                    {itemNameById.get(ev.item_id) ?? "未知物品"} · {ev.event_type}
                  </Text>
                  <Text style={styles.butlerLine}>{timelineButlerLine(ev, item)}</Text>
                  {!!ev.note && <Text style={styles.eventNote}>{ev.note}</Text>}
                  <Text style={styles.eventTime}>{new Date(ev.created_at).toLocaleString()}</Text>
                </View>
              );
            })}
          </View>
        )}
        ListEmptyComponent={<Text style={styles.empty}>{emptyHint}</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  header: { paddingHorizontal: 16, paddingBottom: 10, gap: 10 },
  title: { fontSize: 24, fontWeight: "800", color: colors.text },
  chipRow: { flexDirection: "row", gap: 8, paddingVertical: 4 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: {
    backgroundColor: "#E0E7FF",
    borderColor: colors.primaryBlue,
  },
  chipText: { fontSize: 13, fontWeight: "700", color: colors.textMuted },
  chipTextActive: { color: colors.primaryBlue },
  scanBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.primaryBlue,
    backgroundColor: "#EEF2FF",
  },
  scanBtnText: { color: colors.primaryBlue, fontWeight: "800", fontSize: 14 },
  list: { paddingHorizontal: 16, paddingBottom: 120, gap: 14, flexGrow: 1 },
  group: { gap: 8 },
  dateLabel: { fontWeight: "800", color: colors.textMuted, marginBottom: 4 },
  eventCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "white",
    padding: 12,
    gap: 6,
    borderLeftWidth: 4,
  },
  cardAccentDurable: { borderLeftColor: colors.primaryBlue },
  cardAccentConsumable: { borderLeftColor: colors.growthGreen },
  cardAccentNeutral: { borderLeftColor: "#CBD5E1" },
  eventTitle: { fontWeight: "700", color: colors.text },
  butlerLine: { fontSize: 13, color: "#475569", lineHeight: 18, fontWeight: "600" },
  eventNote: { color: colors.textMuted, fontSize: 13 },
  eventTime: { color: colors.textMuted, fontSize: 12 },
  empty: { padding: 16, color: colors.textMuted, textAlign: "center" },
});
