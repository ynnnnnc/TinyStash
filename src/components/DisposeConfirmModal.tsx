import { useEffect, useState } from "react";
import { Alert, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { colors } from "../theme/colors";

type Props = {
  visible: boolean;
  itemName: string;
  onClose: () => void;
  /** recovery: null 表示未填；note 可为空串转 null */
  onConfirm: (recovery: number | null, note: string | null) => void;
};

export function DisposeConfirmModal({ visible, itemName, onClose, onConfirm }: Props) {
  const [recoveryDraft, setRecoveryDraft] = useState("");
  const [noteDraft, setNoteDraft] = useState("");

  useEffect(() => {
    if (visible) {
      setRecoveryDraft("");
      setNoteDraft("");
    }
  }, [visible]);

  const submit = () => {
    const raw = recoveryDraft.trim();
    let recovery: number | null = null;
    if (raw.length > 0) {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        Alert.alert("输入无效", "回血金额须为 ≥ 0 的数字，或留空。");
        return;
      }
      recovery = n;
    }
    onConfirm(recovery, noteDraft.trim() || null);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.mask} onPress={onClose}>
        <Pressable style={styles.card} onPress={() => {}}>
          <Text style={styles.title}>标记「{itemName}」为已处置</Text>
          <Text style={styles.hint}>可选填回血与备注，将写入闭环卡片与时间线。</Text>
          <Text style={styles.label}>回血金额（元，可选）</Text>
          <TextInput
            style={styles.input}
            value={recoveryDraft}
            onChangeText={setRecoveryDraft}
            keyboardType="decimal-pad"
            placeholder="留空表示暂不记录"
          />
          <Text style={styles.label}>备注（可选）</Text>
          <TextInput
            style={[styles.input, styles.inputMulti]}
            value={noteDraft}
            onChangeText={setNoteDraft}
            multiline
            placeholder="如：二手出掉 / 捐赠"
          />
          <View style={styles.row}>
            <Pressable style={styles.btnGhost} onPress={onClose}>
              <Text style={styles.btnGhostText}>取消</Text>
            </Pressable>
            <Pressable style={styles.btnPrimary} onPress={submit}>
              <Text style={styles.btnPrimaryText}>确认处置</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  mask: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.35)",
    justifyContent: "center",
    padding: 20,
  },
  card: {
    borderRadius: 18,
    backgroundColor: "white",
    padding: 16,
    gap: 8,
  },
  title: { fontSize: 17, fontWeight: "800", color: colors.text },
  hint: { fontSize: 12, color: colors.textMuted, lineHeight: 18, marginBottom: 4 },
  label: { fontSize: 12, fontWeight: "700", color: colors.textMuted, marginTop: 4 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#F8FAFC",
    color: colors.text,
  },
  inputMulti: { minHeight: 72, textAlignVertical: "top" },
  row: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 12 },
  btnGhost: { paddingVertical: 10, paddingHorizontal: 14 },
  btnGhostText: { color: colors.textMuted, fontWeight: "700" },
  btnPrimary: { backgroundColor: colors.primaryBlue, borderRadius: 12, paddingVertical: 10, paddingHorizontal: 16 },
  btnPrimaryText: { color: "white", fontWeight: "800" },
});
