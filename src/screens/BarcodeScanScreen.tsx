import { useEffect, useMemo, useState } from "react";
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useNavigation } from "@react-navigation/native";
import { colors } from "../theme/colors";
import { ScreenBackBar } from "../components/ScreenBackBar";
import { ReplenishSheet } from "../components/ReplenishSheet";
import { useAppData } from "../state/AppDataContext";
import type { Item } from "../types";
import { findItemsByBarcodeLookup, normalizeBarcodeInput } from "../utils/barcodeLookup";
import { lookupBarcodeSuggestion } from "../services/cloud/sync";
import { getItemTypeCode } from "../utils/itemType";

function normalizeBarcode(v: string) {
  return (v ?? "").trim();
}

export function BarcodeScanScreen() {
  const navigation = useNavigation<any>();
  const { items, replenishItem, markUse } = useAppData();
  const [permission, requestPermission] = useCameraPermissions();
  const [scannedValue, setScannedValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [matchSheetVisible, setMatchSheetVisible] = useState(false);
  const [matchedItemId, setMatchedItemId] = useState<number | null>(null);
  const [replenishVisible, setReplenishVisible] = useState(false);
  const [manualCode, setManualCode] = useState("");
  const [multiVisible, setMultiVisible] = useState(false);
  const [multiMatches, setMultiMatches] = useState<Item[]>([]);
  const [cloudSuggestVisible, setCloudSuggestVisible] = useState(false);
  const [cloudSuggest, setCloudSuggest] = useState<{
    barcode: string;
    name: string | null;
    category_hint: string | null;
    unit_hint: string | null;
    confidence: number | null;
  } | null>(null);

  const hasPermission = permission?.granted === true;

  useEffect(() => {
    if (!permission) return;
    if (!permission.granted) void requestPermission();
  }, [permission, requestPermission]);

  const matched = useMemo(() => {
    const v = normalizeBarcode(scannedValue ?? "");
    if (!v) return null;
    return items.find((it) => (it.barcode ?? "").trim() === v) ?? null;
  }, [items, scannedValue]);

  const matchedItem = useMemo(() => {
    if (matchedItemId == null) return null;
    return items.find((i) => i.id === matchedItemId) ?? null;
  }, [items, matchedItemId]);

  const openMatchedSheet = (it: Item) => {
    const v = normalizeBarcode(it.barcode ?? "");
    if (!v) return;
    setScannedValue(v);
    setMatchedItemId(it.id);
    setMatchSheetVisible(true);
  };

  const onResolve = async (barcode: string) => {
    const v = normalizeBarcode(barcode);
    if (!v) return;
    const existing = items.find((it) => (it.barcode ?? "").trim() === v) ?? null;
    if (!existing) {
      try {
        const sug = await lookupBarcodeSuggestion(v);
        if (sug?.barcode) {
          setCloudSuggest(sug);
          setCloudSuggestVisible(true);
          return;
        }
      } catch {
        // local-first: ignore cloud errors
      }
      navigation.navigate("EntryManual", { initial: { barcode: v } });
      return;
    }
    openMatchedSheet(existing);
  };

  const onManualLookup = () => {
    const matches = findItemsByBarcodeLookup(items, manualCode);
    if (matches.length === 0) {
      const v = normalizeBarcodeInput(manualCode);
      if (!v) {
        Alert.alert("请输入条码", "可输入完整条码或末几位做模糊匹配。");
        return;
      }
      void (async () => {
        try {
          const sug = await lookupBarcodeSuggestion(v);
          if (sug?.barcode) {
            setCloudSuggest(sug);
            setCloudSuggestVisible(true);
            return;
          }
        } catch {
          // local-first: ignore cloud errors
        }
        navigation.navigate("EntryManual", { initial: { barcode: v } });
      })();
      return;
    }
    if (matches.length === 1) {
      openMatchedSheet(matches[0]);
      return;
    }
    setMultiMatches(matches);
    setMultiVisible(true);
  };

  if (!hasPermission) {
    return (
      <ScrollView style={styles.scroll} contentContainerStyle={[styles.container, { paddingBottom: 120 }]}>
        <ScreenBackBar />
        <Text style={styles.title}>扫码录入</Text>
        <View style={styles.card}>
          <Text style={styles.cardTitle}>需要相机权限</Text>
          <Text style={styles.cardHint}>请允许相机权限以扫描条码。</Text>
          <Pressable style={styles.primaryBtn} onPress={() => void requestPermission()}>
            <Text style={styles.primaryText}>请求权限</Text>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  return (
    <View style={styles.root}>
      <View style={styles.top}>
        <ScreenBackBar />
        <Text style={styles.title}>扫码录入</Text>
        <Text style={styles.sub}>对准条形码/二维码，自动匹配已有物品</Text>
      </View>

      <View style={styles.cameraWrap}>
        <CameraView
          style={StyleSheet.absoluteFill}
          onBarcodeScanned={(e) => {
            if (busy || matchSheetVisible || replenishVisible) return;
            const value = normalizeBarcode(e.data ?? "");
            if (!value) return;
            // 避免重复触发
            if (scannedValue === value) return;
            setScannedValue(value);
            void onResolve(value);
          }}
        />
        <View style={styles.overlay}>
          <View style={styles.scanFrame} />
          <Text style={styles.overlayText}>
            {scannedValue ? `已识别：${scannedValue}` : "将条码放入框内"}
          </Text>
        </View>
      </View>

      <View style={styles.manualBar}>
        <TextInput
          style={styles.manualInput}
          value={manualCode}
          onChangeText={setManualCode}
          placeholder="手动输入条码（支持末几位模糊匹配）"
          placeholderTextColor="#94A3B8"
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Pressable style={styles.manualBtn} onPress={onManualLookup}>
          <Text style={styles.manualBtnText}>查找</Text>
        </Pressable>
      </View>

      <View style={styles.bottomBar}>
        <Pressable
          style={styles.ghostBtn}
          onPress={() => {
            setScannedValue(null);
          }}
        >
          <Text style={styles.ghostText}>重新扫描</Text>
        </Pressable>
        {matched ? (
          <Pressable
            style={styles.primaryBtn}
            onPress={() => navigation.navigate("ItemDetail", { itemId: matched.id })}
          >
            <Text style={styles.primaryText}>打开「{matched.name}」</Text>
          </Pressable>
        ) : (
          <Pressable
            style={styles.primaryBtn}
            onPress={() => {
              if (!scannedValue) {
                Alert.alert("还没有识别到条码", "请先扫描一个条码。");
                return;
              }
              navigation.navigate("EntryManual", { initial: { barcode: scannedValue } });
            }}
          >
            <Text style={styles.primaryText}>作为新物品入仓</Text>
          </Pressable>
        )}
      </View>
      <Modal
        visible={matchSheetVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setMatchSheetVisible(false)}
      >
        <Pressable
          style={styles.sheetMask}
          onPress={() => setMatchSheetVisible(false)}
        >
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <Text style={styles.sheetTitle}>已匹配到物品</Text>
            <Text style={styles.sheetSubtitle}>
              {matchedItemId != null ? `「${items.find((i) => i.id === matchedItemId)?.name ?? "未知"}」` : ""}
            </Text>

            {matchedItemId != null ? (
              items.find((i) => i.id === matchedItemId)?.is_durable === 0 ? (
                <Pressable
                  style={[styles.sheetBtn, styles.sheetBtnPrimary]}
                  disabled={busy}
                  onPress={() => setReplenishVisible(true)}
                >
                  <Text style={[styles.sheetBtnText, styles.sheetBtnTextPrimary]}>补货</Text>
                </Pressable>
              ) : (() => {
                const target = items.find((i) => i.id === matchedItemId);
                return target && getItemTypeCode(target) === 2 ? (
                <Pressable
                  style={[styles.sheetBtn, styles.sheetBtnPrimary]}
                  disabled={busy}
                  onPress={() => {
                    const it = items.find((i) => i.id === matchedItemId);
                    if (!it) return;
                    void (async () => {
                      try {
                        setBusy(true);
                        await markUse(it.id);
                        setMatchSheetVisible(false);
                        Alert.alert("已记录", `已为「${it.name}」记录一次使用。`);
                        navigation.navigate("ItemDetail", { itemId: it.id });
                      } finally {
                        setBusy(false);
                      }
                    })();
                  }}
                >
                  <Text style={[styles.sheetBtnText, styles.sheetBtnTextPrimary]}>记录使用 +1</Text>
                </Pressable>
                ) : null;
              })()
            ) : null}

            <Pressable
              style={[styles.sheetBtn, styles.sheetBtnGhost]}
              onPress={() => {
                if (matchedItemId != null) navigation.navigate("ItemDetail", { itemId: matchedItemId });
                setMatchSheetVisible(false);
              }}
            >
              <Text style={[styles.sheetBtnText, styles.sheetBtnTextGhost]}>进入详情</Text>
            </Pressable>

            <Pressable style={styles.sheetCancelBtn} onPress={() => setMatchSheetVisible(false)}>
              <Text style={styles.sheetCancelText}>取消</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={multiVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setMultiVisible(false)}
      >
        <Pressable style={styles.sheetMask} onPress={() => setMultiVisible(false)}>
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <Text style={styles.sheetTitle}>匹配到多件</Text>
            <Text style={styles.sheetSubtitle}>请点选一件，或补全条码后再试</Text>
            <ScrollView style={styles.multiList} keyboardShouldPersistTaps="handled">
              {multiMatches.map((it) => (
                <Pressable
                  key={it.id}
                  style={styles.multiRow}
                  onPress={() => {
                    setMultiVisible(false);
                    openMatchedSheet(it);
                  }}
                >
                  <Text style={styles.multiRowTitle}>{it.name}</Text>
                  <Text style={styles.multiRowSub}>{(it.barcode ?? "").trim()}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable style={styles.sheetCancelBtn} onPress={() => setMultiVisible(false)}>
              <Text style={styles.sheetCancelText}>取消</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {matchedItem ? (
        <ReplenishSheet
          visible={replenishVisible}
          itemName={matchedItem.name}
          unitLabel={matchedItem.unit_label}
          originalPrice={matchedItem.original_price}
          quantityTotal={matchedItem.quantity_total}
          busy={busy}
          onClose={() => setReplenishVisible(false)}
          onConfirm={async (input) => {
            if (matchedItemId == null) return;
            try {
              setBusy(true);
              await replenishItem(matchedItemId, input.amount, input.finalCost);
              setReplenishVisible(false);
              setMatchSheetVisible(false);
              Alert.alert("已补货", `已为「${matchedItem.name}」补货 +${input.amount}。`);
              navigation.navigate("ItemDetail", { itemId: matchedItemId });
            } finally {
              setBusy(false);
            }
          }}
        />
      ) : null}

      <Modal
        visible={cloudSuggestVisible}
        transparent
        animationType="fade"
        onRequestClose={() => setCloudSuggestVisible(false)}
      >
        <Pressable style={styles.sheetMask} onPress={() => setCloudSuggestVisible(false)}>
          <Pressable style={styles.sheetCard} onPress={() => {}}>
            <Text style={styles.sheetTitle}>云端建议</Text>
            <Text style={styles.sheetSubtitle}>本地未找到该条码，但云端条码池给出一个录入建议</Text>

            <View style={styles.cloudSugBox}>
              <Text style={styles.cloudSugLine}>条码：{cloudSuggest?.barcode ?? "-"}</Text>
              <Text style={styles.cloudSugLine}>名称：{cloudSuggest?.name ?? "（未知）"}</Text>
              {cloudSuggest?.unit_hint ? (
                <Text style={styles.cloudSugLine}>单位：{cloudSuggest.unit_hint}</Text>
              ) : null}
              {cloudSuggest?.category_hint ? (
                <Text style={styles.cloudSugLine}>类目：{cloudSuggest.category_hint}</Text>
              ) : null}
            </View>

            <View style={styles.cloudSugActions}>
              <Pressable style={styles.sheetBtn} onPress={() => setCloudSuggestVisible(false)}>
                <Text style={styles.cloudSugGhostText}>忽略</Text>
              </Pressable>
              <Pressable
                style={[styles.sheetBtn, styles.sheetBtnPrimary]}
                onPress={() => {
                  const v = cloudSuggest?.barcode ?? normalizeBarcodeInput(manualCode);
                  const name = cloudSuggest?.name ?? undefined;
                  const unit_label = cloudSuggest?.unit_hint ?? undefined;
                  setCloudSuggestVisible(false);
                  navigation.navigate("EntryManual", { initial: { barcode: v, name, unit_label } });
                }}
              >
                <Text style={[styles.sheetBtnText, styles.sheetBtnTextPrimary]}>去录入</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  scroll: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, gap: 12, backgroundColor: colors.background },
  top: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 10, gap: 6 },
  title: { fontSize: 24, fontWeight: "900", color: colors.text },
  sub: { color: colors.textMuted, fontWeight: "600" },
  cameraWrap: { flex: 1, marginHorizontal: 16, borderRadius: 18, overflow: "hidden", borderWidth: 1, borderColor: colors.border },
  overlay: { flex: 1, alignItems: "center", justifyContent: "center", padding: 16, backgroundColor: "rgba(2,6,23,0.12)" },
  scanFrame: { width: 240, height: 180, borderRadius: 16, borderWidth: 2, borderColor: "rgba(255,255,255,0.9)" },
  overlayText: { marginTop: 14, color: "white", fontWeight: "800" },
  manualBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  manualInput: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 15,
    color: colors.text,
  },
  manualBtn: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    backgroundColor: colors.primaryBlue,
  },
  manualBtnText: { color: "white", fontWeight: "900", fontSize: 15 },
  multiList: { maxHeight: 280 },
  multiRow: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#D8E2EC",
    padding: 12,
    marginBottom: 8,
    backgroundColor: "rgba(255,255,255,0.95)",
  },
  multiRowTitle: { fontWeight: "800", color: colors.text, fontSize: 16 },
  multiRowSub: { color: "#64748B", fontSize: 13, marginTop: 4, fontWeight: "600" },
  bottomBar: { padding: 16, gap: 10, paddingBottom: 24 },
  primaryBtn: { backgroundColor: colors.primaryBlue, borderRadius: 14, paddingVertical: 12, alignItems: "center" },
  primaryText: { color: "white", fontWeight: "900" },
  ghostBtn: { borderRadius: 14, paddingVertical: 12, alignItems: "center", backgroundColor: "#F8FAFC", borderWidth: 1, borderColor: colors.border },
  ghostText: { color: colors.text, fontWeight: "800" },
  card: { borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 14, gap: 10 },
  cardTitle: { fontWeight: "800", color: colors.text },
  cardHint: { color: colors.textMuted },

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
    gap: 10,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.92)",
    shadowColor: "#0B1220",
    shadowOpacity: 0.2,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 10,
  },
  sheetTitle: { fontSize: 18, fontWeight: "800", color: colors.text, marginBottom: 2 },
  sheetSubtitle: { fontSize: 15, color: "#64748B", marginTop: -6, marginBottom: 2, fontWeight: "700" },
  sheetBtn: {
    borderRadius: 14,
    paddingVertical: 12,
    alignItems: "center",
    borderWidth: 1,
  },
  sheetBtnPrimary: { backgroundColor: colors.primaryBlue, borderColor: colors.primaryBlue },
  sheetBtnGhost: { backgroundColor: "rgba(236,238,242,0.9)", borderColor: "#D8E2EC" },
  sheetBtnText: { fontWeight: "900", fontSize: 15 },
  sheetBtnTextPrimary: { color: "white" },
  sheetBtnTextGhost: { color: colors.text },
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
  sheetCancelBtn: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    backgroundColor: "rgba(236,238,242,0.9)",
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 2,
  },
  sheetCancelText: { color: colors.text, fontWeight: "800", fontSize: 17 },
  cloudSugBox: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#C7D2FE",
    backgroundColor: "rgba(238,242,255,0.65)",
    padding: 12,
    gap: 4,
  },
  cloudSugLine: { color: colors.text, fontWeight: "800" },
  cloudSugActions: { flexDirection: "row", gap: 10, marginTop: 6 },
  cloudSugGhostText: { color: colors.text, fontWeight: "900" },
});
