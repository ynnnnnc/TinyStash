import { useEffect, useState } from "react";
import { Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { colors } from "../theme/colors";
import { autoCalcReplenishCost, parseReplenishSubmit, suggestUnitPrice } from "../utils/replenishCost";

type Props = {
  visible: boolean;
  itemName: string;
  unitLabel?: string | null;
  originalPrice: number;
  quantityTotal?: number | null;
  defaultAmount?: string;
  confirmLabel?: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (input: { amount: number; finalCost: number | null }) => void | Promise<void>;
};

export function ReplenishSheet({
  visible,
  itemName,
  unitLabel,
  originalPrice,
  quantityTotal,
  defaultAmount = "1",
  confirmLabel = "确认补货",
  busy = false,
  onClose,
  onConfirm,
}: Props) {
  const [amount, setAmount] = useState(defaultAmount);
  const [unitPrice, setUnitPrice] = useState("");
  const [cost, setCost] = useState("");
  const [costManual, setCostManual] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const suggested = suggestUnitPrice({ original_price: originalPrice, quantity_total: quantityTotal });
    setAmount(defaultAmount);
    setUnitPrice(suggested > 0 ? suggested.toFixed(2) : "");
    setCost(suggested > 0 ? suggested.toFixed(2) : "");
    setCostManual(false);
  }, [visible, defaultAmount, originalPrice, quantityTotal]);

  useEffect(() => {
    if (!visible || costManual) return;
    const next = autoCalcReplenishCost(amount, unitPrice);
    if (next != null) setCost(next);
  }, [visible, amount, unitPrice, costManual]);

  const submit = () => {
    const parsed = parseReplenishSubmit({
      amountRaw: amount,
      unitPriceRaw: unitPrice,
      costRaw: cost,
      unitLabel,
    });
    if (!parsed.ok) {
      Alert.alert("输入无效", parsed.error);
      return;
    }
    void onConfirm({ amount: parsed.amount, finalCost: parsed.finalCost });
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.mask} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => {}}>
          <Text style={styles.title}>补货</Text>
          <Text style={styles.subtitle}>
            为「{itemName}」增加新批次 · 金额可按单价 × 数量自动计算
          </Text>
          <TextInput
            style={styles.input}
            value={amount}
            onChangeText={setAmount}
            keyboardType="number-pad"
            placeholder={`数量（单位：${unitLabel ?? "件"}）`}
            placeholderTextColor="#94A3B8"
          />
          <TextInput
            style={styles.input}
            value={unitPrice}
            onChangeText={setUnitPrice}
            keyboardType="decimal-pad"
            placeholder="单价（¥/单位，可选）"
            placeholderTextColor="#94A3B8"
          />
          <TextInput
            style={styles.input}
            value={cost}
            onChangeText={(t) => {
              setCost(t);
              setCostManual(true);
            }}
            keyboardType="decimal-pad"
            placeholder="本次补货金额（¥，可留空）"
            placeholderTextColor="#94A3B8"
          />
          <Pressable style={styles.confirmBtn} onPress={submit} disabled={busy}>
            <Text style={styles.confirmText}>{busy ? "处理中..." : confirmLabel}</Text>
          </Pressable>
          <Pressable style={styles.cancelBtn} onPress={onClose} disabled={busy}>
            <Text style={styles.cancelText}>取消</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  mask: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.22)",
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
  },
  card: {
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
  title: { fontSize: 18, fontWeight: "800", color: colors.text, marginBottom: 2 },
  subtitle: { fontSize: 15, color: "#64748B", marginBottom: 10 },
  input: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#D8E2EC",
    backgroundColor: "rgba(255,255,255,0.9)",
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.text,
  },
  confirmBtn: {
    borderRadius: 999,
    backgroundColor: colors.growthGreen,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 4,
  },
  confirmText: { color: "white", fontWeight: "800", fontSize: 17 },
  cancelBtn: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#D8E2EC",
    backgroundColor: "rgba(255,255,255,0.75)",
    paddingVertical: 14,
    alignItems: "center",
  },
  cancelText: { color: "#64748B", fontWeight: "700", fontSize: 16 },
});
