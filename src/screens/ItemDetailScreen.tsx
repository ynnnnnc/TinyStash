import { Alert, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useRoute, useNavigation } from "@react-navigation/native";
import { useAppData } from "../state/AppDataContext";
import { ScreenBackBar } from "../components/ScreenBackBar";
import { ItemCover } from "../components/ItemCover";
import { DisposeConfirmModal } from "../components/DisposeConfirmModal";
import { ReplenishSheet } from "../components/ReplenishSheet";
import { colors } from "../theme/colors";
import { getItemStatusLabel, isConsumableDepleted } from "../state/status";
import { toEntryManualInitial } from "../utils/entryManualInitial";
import { getItemCpu, getPaybackProgress, getServiceDailyFloor } from "../utils/cpu";
import { parseConsumeAmount } from "../utils/consumption";
import { useEffect, useMemo, useState } from "react";
import type { Batch, ServiceUsageRecord } from "../types";
import { getItemTypeCode, itemTypeLabel } from "../utils/itemType";
import { getBatchStatusText } from "../utils/batchStatus";
import { getServiceUsageRecords } from "../db/database";
import { addServiceCheckIn, removeServiceCheckIn } from "../services/events";

function formatDateText(input?: string | null) {
  if (!input) return "未开始使用";
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return input;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function dayPart(iso: string | null | undefined, fallback: string) {
  const raw = String(iso || fallback);
  return raw.includes("T") ? raw.split("T")[0]! : raw.slice(0, 10);
}

function toYmd(d: Date) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function getPaybackStatus(progress: number) {
  if (progress >= 100) {
    return { label: "100%达标：已回本，继续使用就是净收益。", color: "#15803D", bg: "#DCFCE7" };
  }
  if (progress >= 80) {
    return { label: "80%阶段：接近目标，再保持一段时间即可回本。", color: "#B45309", bg: "#FEF3C7" };
  }
  if (progress >= 50) {
    return { label: "50%阶段：已过半，建议优先使用提升效率。", color: "#EA580C", bg: "#FFEDD5" };
  }
  if (progress >= 30) {
    return { label: "30%阶段：已进入回本区间，继续打卡会更快达标。", color: "#2563EB", bg: "#DBEAFE" };
  }
  return { label: "未达30%：当前成本偏高，建议提高使用频率。", color: "#B91C1C", bg: "#FEE2E2" };
}

export function ItemDetailScreen() {
  const route = useRoute<any>();
  const navigation = useNavigation<any>();
  const {
    items,
    events,
    containers,
    markOpen,
    markUse,
    undoServiceUse,
    markStatus,
    move,
    removeItem,
    setItemTargetCpu,
    replenishItem,
    getBatchesForItem,
    saveDisposalClosure,
    disposeItem,
    patchItemTimestamps,
    refresh,
  } = useAppData();
  const [moveSheetVisible, setMoveSheetVisible] = useState(false);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [replenishVisible, setReplenishVisible] = useState(false);
  const [disposalRecoveryDraft, setDisposalRecoveryDraft] = useState("");
  const [disposalNoteDraft, setDisposalNoteDraft] = useState("");
  const [disposeModalVisible, setDisposeModalVisible] = useState(false);
  const [targetCpuModalVisible, setTargetCpuModalVisible] = useState(false);
  const [targetCpuDraft, setTargetCpuDraft] = useState("");
  /** 在详情页修正购买/启用日期 */
  const [svcDateField, setSvcDateField] = useState<null | "buy" | "opened">(null);
  const [svcIosDate, setSvcIosDate] = useState(() => new Date());
  const [serviceRecords, setServiceRecords] = useState<ServiceUsageRecord[]>([]);
  const [showAllServiceRecords, setShowAllServiceRecords] = useState(false);
  const [checkInDate, setCheckInDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [checkInNote, setCheckInNote] = useState("");
  const [checkInBusy, setCheckInBusy] = useState(false);
  const itemId: number = route.params?.itemId;

  const item = items.find((i) => i.id === itemId);
  const displayedServiceRecords = showAllServiceRecords ? serviceRecords : serviceRecords.slice(0, 5);
  const depleted = item ? isConsumableDepleted(item) : false;
  const itemEvents = events
    .filter((e) => {
      if (e.item_id !== itemId) return false;
      return !(
        item &&
        getItemTypeCode(item) === 2 &&
        ["记录使用", "补录打卡", "删除打卡", "撤销使用"].includes(e.event_type)
      );
    })
    .slice(0, 8);
  const currentContainer = containers.find((c) => c.id === item?.container_id);

  useEffect(() => {
    if (!itemId) return;
    void getBatchesForItem(itemId).then(setBatches);
  }, [itemId, items, getBatchesForItem]);

  const reloadServiceRecords = async () => {
    if (!itemId) return;
    setServiceRecords(await getServiceUsageRecords(itemId));
  };

  useEffect(() => {
    if (!itemId || !item || getItemTypeCode(item) !== 2) return;
    void reloadServiceRecords();
  }, [itemId, item?.usage_count]);

  useEffect(() => {
    if (!item) return;
    setDisposalRecoveryDraft(item.disposal_recovery != null && Number.isFinite(item.disposal_recovery) ? String(item.disposal_recovery) : "");
    setDisposalNoteDraft(item.disposal_note ?? "");
  }, [item?.id, item?.disposal_recovery, item?.disposal_note]);

  useEffect(() => {
    if (!item || !svcDateField) return;
    const base =
      svcDateField === "buy" ? item.buy_date : item.opened_date || item.buy_date;
    setSvcIosDate(new Date(`${dayPart(base, item.buy_date)}T12:00:00`));
  }, [svcDateField, item]);

  useEffect(() => {
    if (!item || !route.params?.openReplenish) return;
    setReplenishVisible(true);
    navigation.setParams({ openReplenish: undefined });
  }, [item?.id, route.params?.openReplenish, navigation]);

  if (!item) {
    return (
      <View style={styles.container}>
        <ScreenBackBar />
        <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
          <Text style={styles.title}>物品不存在</Text>
        </View>
      </View>
    );
  }

  const cpu = getItemCpu(item);
  const serviceDailyFloor = getServiceDailyFloor(item);
  const progress = getPaybackProgress(item);
  const hasTargetCpu = !!item.expected_cpu && item.expected_cpu > 0;
  const paybackStatus = getPaybackStatus(progress);
  const typeCode = getItemTypeCode(item as any);
  const holdDays = Math.max(
    1,
    Math.floor((Date.now() - new Date(item.buy_date).getTime()) / (1000 * 60 * 60 * 24)) + 1
  );

  const miscTagLines = useMemo(() => {
    if (!item.misc_tags?.trim()) return [];
    try {
      const j = JSON.parse(item.misc_tags) as unknown;
      if (Array.isArray(j)) return j.map(String);
    } catch {
      return [];
    }
    return [];
  }, [item.misc_tags]);

  const onDelete = () => {
    Alert.alert("删除物品", "删除后将移除该物品及其时间线记录，此操作不可恢复。", [
      { text: "取消", style: "cancel" },
      {
        text: "删除",
        style: "destructive",
        onPress: async () => {
          await removeItem(item.id);
          navigation.goBack();
        },
      },
    ]);
  };

  const targetCpuHint =
    typeCode === 1
      ? "请输入你期望的日均成本（元/天），如 12.5。留空并保存可清除目标。"
      : "请输入你期望的单次成本（元/次），如 5。留空并保存可清除目标。";

  const onEditTargetCpu = () => {
    const promptFn = (Alert as any).prompt;
    const current = item.expected_cpu ? String(item.expected_cpu) : "";
    if (Platform.OS === "ios" && typeof promptFn === "function") {
      promptFn(
        "设置目标成本",
        targetCpuHint,
        async (value: string) => {
          const trimmed = (value ?? "").trim();
          if (!trimmed) {
            await setItemTargetCpu(item.id, null);
            return;
          }
          const parsed = Number(trimmed);
          if (!Number.isFinite(parsed) || parsed <= 0) {
            Alert.alert("输入无效", "请输入大于 0 的数字；留空可清除目标。");
            return;
          }
          await setItemTargetCpu(item.id, parsed);
        },
        "plain-text",
        current
      );
      return;
    }
    setTargetCpuDraft(current);
    setTargetCpuModalVisible(true);
  };

  const confirmTargetCpu = async () => {
    const trimmed = targetCpuDraft.trim();
    if (!trimmed) {
      await setItemTargetCpu(item.id, null);
      setTargetCpuModalVisible(false);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      Alert.alert("输入无效", "请输入大于 0 的数字；留空可清除目标。");
      return;
    }
    await setItemTargetCpu(item.id, parsed);
    setTargetCpuModalVisible(false);
  };

  const onReplenish = () => setReplenishVisible(true);

  const onConfirmReplenish = async (input: { amount: number; finalCost: number | null }) => {
    await replenishItem(item.id, input.amount, input.finalCost);
    setReplenishVisible(false);
    Alert.alert("已补货", `已为「${item.name}」补货 +${input.amount}${item.unit_label ?? "件"}。`);
  };

  const onConsume = () => {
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

  return (
    <>
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={[styles.container, { paddingTop: 0, paddingBottom: 120, flexGrow: 1 }]}
    >
      <ScreenBackBar />
      <View style={styles.heroRow}>
        <ItemCover imagePath={item.image_path} iconEmoji={item.icon_emoji} size={72} />
        <View style={styles.heroText}>
          <Text style={styles.title}>{item.name}</Text>
          <Text style={styles.subtitle}>
            {itemTypeLabel(item as any)} · 状态: {getItemStatusLabel(item)} · 存放: {currentContainer?.name ?? "未指定"}
          </Text>
        </View>
      </View>

      <View style={[styles.card, item.status === "wish" && styles.cardWishMuted]}>
        <Text style={styles.cardTitle}>价值信息</Text>
        {item.status === "wish" ? (
          <Text style={styles.wishValueHint}>
            以下为计划价与参考信息；心愿尚未真实入仓，不计入库存与批次。购入后点「已购入入仓」即可转正。
          </Text>
        ) : null}
        <Text style={[styles.line, item.status === "wish" && styles.lineWishMuted]}>购入价格: ¥{item.original_price.toFixed(2)}</Text>
        <Text style={[styles.line, item.status === "wish" && styles.lineWishMuted]}>
          {typeCode === 1 ? "日均持有成本" : typeCode === 2 ? "按次成本（累计）" : "单次/单位成本"}: ¥{cpu.toFixed(2)}
          {typeCode === 1 ? "/天" : `/${item.unit_label ?? "次"}`}
        </Text>
        {typeCode === 2 && serviceDailyFloor != null && item.quantity_total != null && item.quantity_total > 0 ? (
          <Text style={[styles.line, item.status === "wish" && styles.lineWishMuted]}>
            日均平摊: ¥{serviceDailyFloor.toFixed(2)}/天
          </Text>
        ) : null}
        <Pressable style={styles.targetBtn} onPress={onEditTargetCpu}>
          <Text style={styles.targetBtnText}>
            {hasTargetCpu
              ? `修改目标成本（当前 ¥${Number(item.expected_cpu).toFixed(2)}${typeCode === 1 ? "/天" : "/次"}）`
              : `设置目标成本（${typeCode === 1 ? "元/天" : "元/次"}）`}
          </Text>
        </Pressable>
        <Text style={[styles.line, item.status === "wish" && styles.lineWishMuted]}>
          回本进度: {hasTargetCpu ? `${progress}%` : "未设定（需先设目标成本）"}
        </Text>
        {hasTargetCpu ? (
          <View style={[styles.tipBadge, { backgroundColor: paybackStatus.bg }, item.status === "wish" && styles.tipBadgeWish]}>
            <Text style={[styles.tipBadgeText, { color: paybackStatus.color }]}>{paybackStatus.label}</Text>
          </View>
        ) : (
          <View style={[styles.tipBadge, { backgroundColor: "#E0E7FF" }, item.status === "wish" && styles.tipBadgeWish]}>
            <Text style={[styles.tipBadgeText, { color: "#1D4ED8" }]}>
              设置目标成本后，可看到是否达标与趋势提示
            </Text>
          </View>
        )}
        <View style={[styles.progressTrack, item.status === "wish" && styles.progressTrackWish]}>
          <View
            style={[
              styles.progressFill,
              { width: `${hasTargetCpu ? Math.max(6, progress) : 8}%`, backgroundColor: hasTargetCpu ? paybackStatus.color : "#1D4ED8" },
            ]}
          />
        </View>
      </View>

      {depleted ? (
        <View style={[styles.card, styles.depletedCard]}>
          <Text style={styles.depletedTitle}>库存已空</Text>
          <Text style={styles.depletedHint}>当前批次已用完，补货后会新增一批未开封库存（FIFO 批次栈）。</Text>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>生命周期</Text>
        <Text style={styles.line}>购买日期: {formatDateText(item.buy_date)}</Text>
        {typeCode === 2 ? (
          <>
            <Text style={styles.line}>启用 / 开始使用: {formatDateText(item.opened_date)}</Text>
            {item.quantity_total != null && item.quantity_total > 0 ? (
              <Text style={styles.line}>权益有效天数: {item.quantity_total} 天（用于日均平摊）</Text>
            ) : (
              <Text style={styles.lineMuted}>权益天数未填：可在「编辑物品」中补充，以显示日均平摊底线。</Text>
            )}
            <Text style={styles.line}>累计已用次数: {Math.floor(Number(item.usage_count) || 0)} 次</Text>
            {item.status !== "wish" && item.status !== "disposed" ? (
              <View style={styles.dateEditRow}>
                <Pressable style={styles.dateEditBtn} onPress={() => setSvcDateField("buy")}>
                  <Text style={styles.dateEditBtnText}>修改购买日期</Text>
                </Pressable>
                <Pressable style={styles.dateEditBtn} onPress={() => setSvcDateField("opened")}>
                  <Text style={styles.dateEditBtnText}>修改启用日期</Text>
                </Pressable>
              </View>
            ) : null}
          </>
        ) : (
          <>
            <Text style={styles.line}>
              {item.is_durable ? "使用日期" : "开封日期"}: {formatDateText(item.opened_date)}
            </Text>
            {item.is_durable ? (
              <>
                <Text style={styles.line}>累计持有天数(估算): {holdDays} 天</Text>
                {item.status !== "wish" && item.status !== "disposed" ? (
                  <View style={styles.dateEditRow}>
                    <Pressable style={styles.dateEditBtn} onPress={() => setSvcDateField("buy")}>
                      <Text style={styles.dateEditBtnText}>修改购买日期</Text>
                    </Pressable>
                    <Pressable style={styles.dateEditBtn} onPress={() => setSvcDateField("opened")}>
                      <Text style={styles.dateEditBtnText}>修改使用日期</Text>
                    </Pressable>
                  </View>
                ) : null}
              </>
            ) : (
              <>
                <Text style={styles.line}>PAO(开封后可用月数): {item.pao_months ?? "-"}</Text>
                <Text style={styles.line}>累计消耗量: {Number(item.usage_count).toFixed(2)}{item.unit_label ?? "件"}</Text>
                <Text style={styles.line}>
                  库存剩余: {Math.max(0, item.quantity_remaining ?? 0)} / {Math.max(0, item.quantity_total ?? 0)}
                  {item.unit_label ?? "件"}
                </Text>
              </>
            )}
          </>
        )}
      </View>

      {typeCode === 2 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>打卡记录</Text>
          <Text style={styles.lineMuted}>服务使用记录统一在详情页管理。</Text>
          {item.status !== "wish" && item.status !== "disposed" ? (
            <>
              <Text style={styles.labelSmall}>打卡日期</Text>
              <TextInput
                style={styles.disposalInput}
                value={checkInDate}
                onChangeText={setCheckInDate}
                placeholder="YYYY-MM-DD"
              />
              <Text style={styles.labelSmall}>备注（可选）</Text>
              <TextInput
                style={styles.disposalInput}
                value={checkInNote}
                onChangeText={setCheckInNote}
                placeholder="例如：到店使用一次"
              />
              <Pressable
                style={[styles.disposalSaveBtn, checkInBusy && { opacity: 0.6 }]}
                disabled={checkInBusy}
                onPress={async () => {
                  const date = checkInDate.trim();
                  if (!/^20\d{2}-\d{2}-\d{2}$/.test(date)) {
                    Alert.alert("日期格式不正确", "请按 YYYY-MM-DD 填写。");
                    return;
                  }
                  try {
                    setCheckInBusy(true);
                    await addServiceCheckIn(item.id, date, checkInNote.trim() || null);
                    setCheckInNote("");
                    await Promise.all([refresh(), reloadServiceRecords()]);
                  } finally {
                    setCheckInBusy(false);
                  }
                }}
              >
                <Text style={styles.disposalSaveBtnText}>{checkInBusy ? "保存中…" : "添加打卡"}</Text>
              </Pressable>
            </>
          ) : null}
          {serviceRecords.length === 0 ? (
            <Text style={styles.lineMuted}>暂无打卡记录</Text>
          ) : (
            <>
              <View style={styles.serviceRecordList}>
                {displayedServiceRecords.map((record) => (
                  <View key={record.id} style={styles.serviceRecordRow}>
                    <View style={styles.serviceRecordBody}>
                      <Text style={styles.serviceRecordDate}>{record.usage_date}</Text>
                      {record.note?.trim() ? <Text style={styles.serviceRecordNote}>{record.note}</Text> : null}
                    </View>
                    <Pressable
                      disabled={checkInBusy}
                      hitSlop={8}
                      onPress={() =>
                        Alert.alert("删除打卡", `确认删除 ${record.usage_date} 的记录？`, [
                          { text: "取消", style: "cancel" },
                          {
                            text: "删除",
                            style: "destructive",
                            onPress: async () => {
                              try {
                                setCheckInBusy(true);
                                await removeServiceCheckIn(item.id, record.id);
                                await Promise.all([refresh(), reloadServiceRecords()]);
                              } finally {
                                setCheckInBusy(false);
                              }
                            },
                          },
                        ])
                      }
                    >
                      <Text style={styles.serviceRecordDelete}>删除</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
              {serviceRecords.length > 5 ? (
                <Pressable
                  style={styles.serviceRecordToggle}
                  onPress={() => setShowAllServiceRecords((current) => !current)}
                >
                  <Text style={styles.serviceRecordToggleText}>
                    {showAllServiceRecords ? "收起记录" : `查看全部 ${serviceRecords.length} 条`}
                  </Text>
                </Pressable>
              ) : null}
            </>
          )}
        </View>
      ) : null}

      {(item.is_misc_bundle ?? 0) === 1 && miscTagLines.length > 0 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>杂物堆清单</Text>
          {miscTagLines.map((line, idx) => (
            <Text key={idx} style={styles.line}>
              · {line}
            </Text>
          ))}
        </View>
      ) : null}

      {item.status === "disposed" ? (
        <View style={[styles.card, styles.lifetimeCard]}>
          <Text style={styles.cardTitle}>终身小结</Text>
          <Text style={styles.line}>
            「{item.name}」在仓陪伴约 {holdDays} 天 · 购入投入 ¥{item.original_price.toFixed(2)}
          </Text>
          {item.disposal_recovery != null && Number(item.disposal_recovery) > 0 ? (
            <Text style={styles.line}>
              回血 ¥{Number(item.disposal_recovery).toFixed(2)} · 估算净支出 ¥
              {Math.max(0, item.original_price - Number(item.disposal_recovery)).toFixed(2)}
            </Text>
          ) : (
            <Text style={styles.lineMuted}>尚未填写回血时，净支出暂按全额投入理解。</Text>
          )}
          {item.disposal_note?.trim() ? (
            <Text style={styles.line}>你的留念：{item.disposal_note.trim()}</Text>
          ) : null}
          <Text style={styles.lifetimeButler}>
            小仓：
            {item.disposal_recovery != null && Number(item.disposal_recovery) > 0
              ? "这笔钱与时光都替你记了一笔；下一件好物会接棒的。"
              : "认真道别也是一种体面；补全回血后小结会自动更清晰。"}
          </Text>
        </View>
      ) : null}

      {item.status === "disposed" ? (
        <View style={[styles.card, styles.disposalCard]}>
          <Text style={styles.cardTitle}>处置闭环</Text>
          <Text style={styles.line}>
            陪伴约 {holdDays} 天 · 购入总投入 ¥{item.original_price.toFixed(2)}
          </Text>
          <Text style={styles.disposalHint}>若已转手或回血，可填写下方，便于估算真实支出与留念。</Text>
          <Text style={styles.labelSmall}>回血金额（元，可选）</Text>
          <TextInput
            style={styles.disposalInput}
            value={disposalRecoveryDraft}
            onChangeText={setDisposalRecoveryDraft}
            keyboardType="decimal-pad"
            placeholder="如：3500"
          />
          <Text style={styles.labelSmall}>闭环备注（可选）</Text>
          <TextInput
            style={[styles.disposalInput, styles.disposalInputMultiline]}
            value={disposalNoteDraft}
            onChangeText={setDisposalNoteDraft}
            multiline
            placeholder="如：出给同事了 / 捐赠社区"
          />
          <Pressable
            style={styles.disposalSaveBtn}
            onPress={async () => {
              const raw = disposalRecoveryDraft.trim();
              let recovery: number | null = null;
              if (raw.length > 0) {
                const n = Number(raw);
                if (!Number.isFinite(n) || n < 0) {
                  Alert.alert("输入无效", "回血金额请填写 ≥ 0 的数字。");
                  return;
                }
                recovery = n;
              }
              await saveDisposalClosure(item.id, recovery, disposalNoteDraft.trim() || null);
              Alert.alert("已保存", "闭环信息已更新。");
            }}
          >
            <Text style={styles.disposalSaveBtnText}>保存闭环信息</Text>
          </Pressable>
          {(() => {
            const n = Number(disposalRecoveryDraft.trim());
            if (!disposalRecoveryDraft.trim() || !Number.isFinite(n) || n < 0) return null;
            const net = Math.max(0, item.original_price - n);
            return (
              <Text style={styles.disposalNetLine}>
                估算真实总支出约 ¥{net.toFixed(2)}（购入 {item.original_price.toFixed(2)} − 回血 {n.toFixed(2)}）
              </Text>
            );
          })()}
        </View>
      ) : null}

      {!item.is_durable && (item.is_misc_bundle ?? 0) !== 1 ? (
        <View style={styles.card}>
          <Text style={styles.cardTitle}>批次明细（FIFO）</Text>
          {batches.length === 0 ? (
            <Text style={styles.line}>暂无批次记录</Text>
          ) : (
            batches.map((b, idx) => (
              <View key={b.id} style={styles.eventRow}>
                <Text style={styles.eventType}>批次 {idx + 1}</Text>
                <Text style={styles.eventNote}>
                  状态: {getBatchStatusText(b.status)} · 库存: {b.quantity_remaining}/{b.quantity_total}
                  {b.unit_label ?? "件"}
                </Text>
                <Text style={styles.eventNote}>购入: {formatDateText(b.buy_date)} · 开封: {formatDateText(b.opened_date)}</Text>
              </View>
            ))
          )}
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>快捷操作</Text>
        <View style={styles.row}>
          {item.status === "wish" ? (
            <Pressable
              style={[styles.actionBtn, styles.actionBlue]}
              onPress={() => {
                if (item.is_durable) void markStatus(item.id, "stock");
                else navigation.navigate("EntryManual", { itemId: item.id, initial: toEntryManualInitial(item) });
              }}
            >
              <Text style={[styles.actionText, styles.actionBlueText]}>已购入入仓</Text>
            </Pressable>
          ) : getItemTypeCode(item as any) === 2 && item.status !== "disposed" ? (
            <>
              {item.status === "using" ? (
                <Pressable style={[styles.actionBtn, styles.actionBlue]} onPress={() => void markUse(item.id)}>
                  <Text style={[styles.actionText, styles.actionBlueText]}>记录 1 次</Text>
                </Pressable>
              ) : (
                <Pressable style={[styles.actionBtn, styles.actionBlue]} onPress={() => void markStatus(item.id, "using")}>
                  <Text style={[styles.actionText, styles.actionBlueText]}>开始使用</Text>
                </Pressable>
              )}
              {item.status === "using" && Math.floor(Number(item.usage_count) || 0) > 0 ? (
                <Pressable
                  style={[styles.actionBtn, styles.actionGray]}
                  onPress={() =>
                    Alert.alert("取消次数", "确认撤销最近 1 次服务记录？", [
                      { text: "取消", style: "cancel" },
                      { text: "撤销 1 次", onPress: () => void undoServiceUse(item.id, 1) },
                    ])
                  }
                >
                  <Text style={styles.actionGrayText}>撤销 1 次</Text>
                </Pressable>
              ) : null}
            </>
          ) : item.is_durable ? null : item.status === "stock" ? (
            <Pressable style={[styles.actionBtn, styles.actionGreen]} onPress={() => void markOpen(item.id)}>
              <Text style={[styles.actionText, styles.actionGreenText]}>开封</Text>
            </Pressable>
          ) : depleted ? (
            <Pressable style={[styles.actionBtn, styles.actionGreen]} onPress={onReplenish}>
              <Text style={[styles.actionText, styles.actionGreenText]}>立即补货</Text>
            </Pressable>
          ) : (item.quantity_remaining ?? 0) <= 0 ? null : (
            <Pressable style={[styles.actionBtn, styles.actionGreen]} onPress={onConsume}>
              <Text style={[styles.actionText, styles.actionGreenText]}>记录消耗</Text>
            </Pressable>
          )}
          {item.status !== "wish" && !item.is_durable && !depleted ? (
            <Pressable style={[styles.actionBtn, styles.actionGreen]} onPress={onReplenish}>
              <Text style={[styles.actionText, styles.actionGreenText]}>补货</Text>
            </Pressable>
          ) : null}

          <Pressable
            style={[styles.actionBtn, styles.actionGray]}
            onPress={() => setMoveSheetVisible(true)}
          >
            <Text style={styles.actionGrayText}>调整位置</Text>
          </Pressable>
          <Pressable
            style={[styles.actionBtn, styles.actionBlue]}
            onPress={() => navigation.navigate("EntryManual", { itemId: item.id, initial: toEntryManualInitial(item) })}
          >
            <Text style={[styles.actionText, styles.actionBlueText]}>编辑物品</Text>
          </Pressable>
          {item.status !== "disposed" ? (
            <Pressable style={[styles.actionBtn, styles.actionWarn]} onPress={() => setDisposeModalVisible(true)}>
              <Text style={[styles.actionText, styles.actionWarnText]}>标记处置</Text>
            </Pressable>
          ) : null}
          <Pressable style={[styles.actionBtn, styles.actionDanger]} onPress={onDelete}>
            <Text style={styles.actionDangerText}>删除物品</Text>
          </Pressable>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>时间线记录</Text>
        {itemEvents.length === 0 ? (
          <Text style={styles.line}>暂无记录</Text>
        ) : (
          itemEvents.map((ev) => (
            <View key={ev.id} style={styles.eventRow}>
              <Text style={styles.eventType}>{ev.event_type}</Text>
              <Text style={styles.eventNote}>{ev.note}</Text>
              <Text style={styles.eventTime}>{new Date(ev.created_at).toLocaleString()}</Text>
            </View>
          ))
        )}
      </View>
      <DisposeConfirmModal
        visible={disposeModalVisible}
        itemName={item.name}
        onClose={() => setDisposeModalVisible(false)}
        onConfirm={(recovery, note) => {
          setDisposeModalVisible(false);
          void disposeItem(item.id, recovery, note);
        }}
      />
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
                    await move(item.id, c.id);
                    setMoveSheetVisible(false);
                  }}
                >
                  <Text style={styles.sheetItemText}>{c.name}</Text>
                </Pressable>
              ))}
              <Pressable
                style={styles.sheetItem}
                onPress={async () => {
                  await move(item.id, null);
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

      <ReplenishSheet
        visible={replenishVisible}
        itemName={item.name}
        unitLabel={item.unit_label}
        originalPrice={item.original_price}
        quantityTotal={item.quantity_total}
        onClose={() => setReplenishVisible(false)}
        onConfirm={onConfirmReplenish}
      />

      <Modal
        visible={targetCpuModalVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setTargetCpuModalVisible(false)}
      >
        <Pressable style={styles.sheetMask} onPress={() => setTargetCpuModalVisible(false)}>
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <Text style={styles.sheetTitle}>设置目标成本</Text>
            <Text style={styles.sheetSubtitle}>{targetCpuHint}</Text>
            <TextInput
              style={styles.sheetInput}
              value={targetCpuDraft}
              onChangeText={setTargetCpuDraft}
              keyboardType="decimal-pad"
              placeholder={typeCode === 1 ? "元/天，留空表示清除" : "元/次，留空表示清除"}
            />
            <Pressable style={styles.sheetConfirmBtn} onPress={() => void confirmTargetCpu()}>
              <Text style={styles.sheetConfirmText}>保存</Text>
            </Pressable>
            <Pressable style={styles.sheetCancelBtn} onPress={() => setTargetCpuModalVisible(false)}>
              <Text style={styles.sheetCancelText}>取消</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </ScrollView>
    {Platform.OS === "android" && svcDateField ? (
      <DateTimePicker
        value={new Date(`${dayPart(svcDateField === "buy" ? item.buy_date : item.opened_date, item.buy_date)}T12:00:00`)}
        mode="date"
        display="default"
        onChange={(ev, d) => {
          const field = svcDateField;
          setSvcDateField(null);
          if (ev.type === "set" && d && field) {
            const ymd = toYmd(d);
            void patchItemTimestamps(item.id, field === "buy" ? { buy_date: ymd } : { opened_date: ymd });
          }
        }}
      />
    ) : null}
    {Platform.OS === "ios" && svcDateField ? (
      <Modal visible transparent animationType="fade" onRequestClose={() => setSvcDateField(null)}>
        <Pressable style={styles.sheetMask} onPress={() => setSvcDateField(null)}>
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <Text style={styles.sheetTitle}>{svcDateField === "buy" ? "修改购买日期" : item.is_durable ? "修改使用日期" : "修改启用日期"}</Text>
            <DateTimePicker
              value={svcIosDate}
              mode="date"
              display="spinner"
              onChange={(_, d) => {
                if (d) setSvcIosDate(d);
              }}
            />
            <Pressable
              style={styles.sheetConfirmBtn}
              onPress={() => {
                const f = svcDateField;
                const ymd = toYmd(svcIosDate);
                if (f) void patchItemTimestamps(item.id, f === "buy" ? { buy_date: ymd } : { opened_date: ymd });
                setSvcDateField(null);
              }}
            >
              <Text style={styles.sheetConfirmText}>完成</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  scroll: { backgroundColor: colors.background },
  container: { backgroundColor: colors.background, padding: 16, gap: 12 },
  heroRow: { flexDirection: "row", gap: 14, alignItems: "flex-start" },
  heroText: { flex: 1, minWidth: 0, gap: 4 },
  title: { fontSize: 24, fontWeight: "900", color: colors.text, flexShrink: 1, maxWidth: "100%" },
  subtitle: { color: colors.textMuted, marginTop: 0 },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "white",
    padding: 12,
    gap: 8,
  },
  cardWishMuted: { backgroundColor: "#F8FAFC", borderColor: "#E8EDF3" },
  wishValueHint: { fontSize: 12, lineHeight: 18, color: colors.textMuted },
  cardTitle: { fontWeight: "800", color: colors.text, fontSize: 16 },
  line: { color: colors.textMuted },
  lineWishMuted: { opacity: 0.88 },
  targetBtn: {
    alignSelf: "flex-start",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  targetBtnText: { color: "#1D4ED8", fontSize: 12, fontWeight: "700" },
  progressTrack: {
    height: 10,
    borderRadius: 999,
    backgroundColor: "#E2E8F0",
    overflow: "hidden",
  },
  progressTrackWish: { opacity: 0.55 },
  progressFill: { height: "100%" },
  tipBadge: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    alignSelf: "flex-start",
  },
  tipBadgeWish: { opacity: 0.9 },
  lifetimeCard: { backgroundColor: "#F0F9FF", borderColor: "#BAE6FD" },
  lifetimeButler: {
    marginTop: 8,
    fontSize: 13,
    color: "#0369A1",
    lineHeight: 20,
    fontWeight: "600",
  },
  lineMuted: { color: colors.textMuted, fontSize: 14, lineHeight: 20 },
  disposalCard: { backgroundColor: "#FFFBEB", borderColor: "#FDE68A" },
  disposalHint: { fontSize: 12, color: "#92400E", lineHeight: 18 },
  labelSmall: { fontSize: 12, fontWeight: "700", color: colors.textMuted },
  disposalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    backgroundColor: "white",
    color: colors.text,
  },
  disposalInputMultiline: { minHeight: 72, textAlignVertical: "top" },
  disposalSaveBtn: {
    alignSelf: "flex-start",
    backgroundColor: colors.primaryBlue,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginTop: 4,
  },
  disposalSaveBtnText: { color: "white", fontWeight: "800" },
  disposalNetLine: { fontSize: 13, color: "#B45309", fontWeight: "700", marginTop: 4 },
  tipBadgeText: {
    fontSize: 12,
    fontWeight: "700",
  },
  depletedCard: { backgroundColor: "#FFFBEB", borderColor: "#FDE68A" },
  depletedTitle: { fontSize: 16, fontWeight: "800", color: "#B45309" },
  depletedHint: { color: "#92400E", lineHeight: 20 },
  row: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  actionBtn: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  actionText: { fontWeight: "700" },
  actionBlue: { backgroundColor: "#DBEAFE" },
  actionBlueText: { color: colors.primaryBlue },
  actionGreen: { backgroundColor: "#DCFCE7" },
  actionGreenText: { color: colors.growthGreen },
  actionGray: { backgroundColor: "#E5E7EB" },
  actionGrayText: { color: "#334155", fontWeight: "700" },
  actionDanger: { backgroundColor: "#FEE2E2" },
  actionDangerText: { color: "#B91C1C", fontWeight: "700" },
  actionWarn: { backgroundColor: "#FEF3C7" },
  actionWarnText: { color: "#B45309", fontWeight: "700" },
  eventRow: {
    borderRadius: 10,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    padding: 10,
    gap: 4,
  },
  eventType: { color: colors.text, fontWeight: "700" },
  eventNote: { color: colors.textMuted },
  eventTime: { color: colors.textMuted, fontSize: 12 },
  dateEditRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 6 },
  dateEditBtn: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dateEditBtnText: { color: colors.primaryBlue, fontWeight: "800", fontSize: 13 },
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
  sheetItemText: { color: colors.text, fontWeight: "700", fontSize: 17 },
  sheetList: { maxHeight: 360 },
  sheetListContent: { gap: 8, paddingBottom: 4 },
  sheetInput: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#D8E2EC",
    backgroundColor: "rgba(255,255,255,0.9)",
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.text,
  },
  sheetConfirmBtn: {
    borderRadius: 999,
    backgroundColor: colors.primaryBlue,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  sheetConfirmText: { color: "white", fontWeight: "900", fontSize: 17 },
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
  serviceRecordList: {
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  serviceRecordRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  serviceRecordBody: { flex: 1, minWidth: 0 },
  serviceRecordDate: { color: colors.text, fontWeight: "800", fontSize: 14 },
  serviceRecordNote: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  serviceRecordDelete: { color: "#B91C1C", fontWeight: "800", fontSize: 13, paddingVertical: 6, paddingHorizontal: 2 },
  serviceRecordToggle: {
    alignSelf: "flex-start",
    marginTop: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: "#EAF1FF",
  },
  serviceRecordToggleText: { color: colors.primaryBlue, fontWeight: "800", fontSize: 13 },
});
