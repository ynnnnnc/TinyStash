import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../theme/colors";

interface Props {
  visible: boolean;
  onClose: () => void;
  onManual: () => void;
  onAi: () => void;
  onBarcode: () => void;
  onVoice: () => void;
}

export function AddActionSheet({ visible, onClose, onManual, onAi, onBarcode, onVoice }: Props) {
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { paddingBottom: Math.max(16, insets.bottom + 8) }]} onPress={onClose}>
        <View style={styles.sheet}>
          <Text style={styles.title}>新增录入</Text>
          <Pressable style={styles.primaryBtn} onPress={onAi}>
            <Text style={styles.primaryText}>📷 AI 拍照归仓</Text>
          </Pressable>
          <View style={styles.row}>
            <Pressable style={styles.secondaryBtn} onPress={onManual}>
              <Text style={styles.secondaryText}>✍️ 手动填单</Text>
            </Pressable>
            <Pressable style={styles.secondaryBtn} onPress={onBarcode}>
              <Text style={styles.secondaryText}>🏷️ 扫码唤醒</Text>
            </Pressable>
          </View>
          <Pressable style={styles.voiceBtn} onPress={onVoice}>
            <Text style={styles.voiceBtnText}>🎙️ 语音记一笔（录音 + 手动转写）</Text>
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.35)",
    justifyContent: "flex-end",
    padding: 16,
  },
  sheet: {
    backgroundColor: "white",
    borderRadius: 24,
    padding: 16,
    gap: 12,
  },
  title: { fontWeight: "700", fontSize: 16, color: colors.text },
  primaryBtn: {
    backgroundColor: colors.primaryBlue,
    borderRadius: 16,
    padding: 14,
    alignItems: "center",
  },
  primaryText: { color: "white", fontWeight: "700" },
  row: { flexDirection: "row", gap: 10 },
  secondaryBtn: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 16,
    padding: 12,
    alignItems: "center",
    backgroundColor: "#F8FAFC",
  },
  secondaryText: { color: colors.text, fontWeight: "600" },
  voiceBtn: {
    borderWidth: 1,
    borderColor: colors.growthGreen,
    borderRadius: 16,
    padding: 12,
    alignItems: "center",
    backgroundColor: "#ECFDF5",
  },
  voiceBtnText: { color: colors.growthGreen, fontWeight: "800", fontSize: 14 },
});
