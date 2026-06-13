import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Gesture, GestureDetector, GestureHandlerRootView } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { captureRef } from "react-native-view-shot";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get("window");
/** 允许缩得更小，便于整张合照留出边缘 */
const MIN_SCALE = 0.22;
const MAX_SCALE = 5;

type Props = {
  visible: boolean;
  uri: string | null;
  title?: string;
  onCancel: () => void;
  onConfirm: (uri: string) => void | Promise<void>;
};

export function ImageReviewModal({ visible, uri, title, onCancel, onConfirm }: Props) {
  const insets = useSafeAreaInsets();
  const shotRef = useRef<View>(null);
  const [busy, setBusy] = useState(false);

  const scale = useSharedValue(1);
  const savedScale = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const startTx = useSharedValue(0);
  const startTy = useSharedValue(0);

  useEffect(() => {
    if (!visible || !uri) return;
    scale.value = 1;
    savedScale.value = 1;
    translateX.value = 0;
    translateY.value = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- shared values are stable refs
  }, [visible, uri]);

  const resetZoom = () => {
    scale.value = withTiming(1);
    savedScale.value = 1;
    translateX.value = withTiming(0);
    translateY.value = withTiming(0);
  };

  const pinch = Gesture.Pinch()
    .onBegin(() => {
      savedScale.value = scale.value;
    })
    .onUpdate((e) => {
      const next = Math.min(MAX_SCALE, Math.max(MIN_SCALE, savedScale.value * e.scale));
      scale.value = next;
    })
    .onEnd(() => {
      savedScale.value = scale.value;
    });

  const pan = Gesture.Pan()
    .onBegin(() => {
      startTx.value = translateX.value;
      startTy.value = translateY.value;
    })
    .onUpdate((e) => {
      translateX.value = startTx.value + e.translationX;
      translateY.value = startTy.value + e.translationY;
    });

  const composed = Gesture.Simultaneous(pinch, pan);

  const imageAnim = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: scale.value },
    ],
  }));

  const confirmCrop = async () => {
    if (!uri) return;
    if (Platform.OS === "web") {
      await Promise.resolve(onConfirm(uri)).catch(() => {});
      return;
    }

    const target = shotRef.current;
    if (!target) {
      await Promise.resolve(onConfirm(uri)).catch(() => {});
      return;
    }

    setBusy(true);
    try {
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const outPath = await captureRef(target, {
        format: "jpg",
        quality: 0.92,
        result: "tmpfile",
      });
      await Promise.resolve(onConfirm(outPath)).catch(() => {});
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      Alert.alert(
        "导出预览失败",
        `${msg}\n将改为使用原始照片（未裁切）。`,
        [
          { text: "取消", style: "cancel" },
          { text: "使用原图", onPress: () => void Promise.resolve(onConfirm(uri)).catch(() => {}) },
        ]
      );
    } finally {
      setBusy(false);
    }
  };

  if (!uri) return null;

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel}>
      <GestureHandlerRootView style={styles.gestureRoot}>
        <View style={[styles.overlay, { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 }]}>
          <Text style={styles.title}>{title ?? "预览图片"}</Text>
          <Text style={styles.hint}>
            框内为最终封面区域；双指缩放（最小约 {Math.round(MIN_SCALE * 100)}%）· 单指拖动对齐
            {Platform.OS === "web" ? "（网页端保存为整图）" : ""}
          </Text>
          <Pressable style={styles.resetBtn} onPress={resetZoom} hitSlop={12} disabled={busy}>
            <Text style={styles.resetBtnText}>还原缩放</Text>
          </Pressable>

          <View style={styles.stageWrap}>
            <View style={styles.stageClip}>
              <View
                ref={shotRef}
                collapsable={false}
                style={styles.shotTarget}
                accessibilityLabel="取景裁切区域"
              >
                <GestureDetector gesture={composed}>
                  <Animated.View style={[styles.imageStage, imageAnim]}>
                    <Image source={{ uri }} style={styles.image} resizeMode="cover" />
                  </Animated.View>
                </GestureDetector>
              </View>
            </View>
            <Text style={styles.frameCaption}>
              点「使用此图」将导出框内所见像素（含缩放与位移）。
              {Platform.OS === "web" ? " Web 不支持像素导出，将使用原图文件。" : ""}
            </Text>
          </View>

          <View style={styles.footer}>
            <Pressable style={[styles.btn, styles.btnGhost]} onPress={onCancel} disabled={busy}>
              <Text style={styles.btnGhostText}>取消</Text>
            </Pressable>
            <Pressable
              style={[styles.btn, styles.btnPrimary, busy && styles.btnDisabled]}
              onPress={() => void confirmCrop()}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator color="#0F172A" />
              ) : (
                <Text style={styles.btnPrimaryText}>使用此图</Text>
              )}
            </Pressable>
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const stageH = Math.min(SCREEN_H * 0.62, SCREEN_W * 1.1);

const styles = StyleSheet.create({
  gestureRoot: { flex: 1 },
  overlay: {
    flex: 1,
    backgroundColor: "rgba(15,23,42,0.94)",
    paddingHorizontal: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: "800",
    color: "#F8FAFC",
    textAlign: "center",
  },
  hint: {
    marginTop: 6,
    fontSize: 13,
    color: "#94A3B8",
    textAlign: "center",
  },
  stageWrap: {
    flex: 1,
    minHeight: 0,
    justifyContent: "center",
    marginTop: 8,
    gap: 8,
  },
  stageClip: {
    alignSelf: "center",
    width: SCREEN_W - 32,
    height: stageH,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: "#F1F5F9",
    overflow: "hidden",
    backgroundColor: "#020617",
  },
  /** 实际截图区域（不含外层描边） */
  shotTarget: {
    flex: 1,
    width: "100%",
    height: "100%",
    overflow: "hidden",
  },
  frameCaption: {
    fontSize: 11,
    fontWeight: "600",
    color: "#64748B",
    textAlign: "center",
    paddingHorizontal: 8,
  },
  resetBtn: {
    alignSelf: "center",
    marginTop: 6,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  resetBtnText: {
    fontSize: 14,
    fontWeight: "700",
    color: "#7DD3FC",
  },
  imageStage: {
    width: "100%",
    height: "100%",
    justifyContent: "center",
    alignItems: "center",
  },
  image: {
    width: "100%",
    height: "100%",
  },
  footer: {
    flexDirection: "row",
    gap: 12,
    paddingTop: 12,
  },
  btn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  btnDisabled: { opacity: 0.65 },
  btnGhost: {
    borderWidth: 1,
    borderColor: "#475569",
    backgroundColor: "transparent",
  },
  btnGhostText: {
    fontSize: 16,
    fontWeight: "700",
    color: "#E2E8F0",
  },
  btnPrimary: {
    backgroundColor: "#38BDF8",
  },
  btnPrimaryText: {
    fontSize: 16,
    fontWeight: "800",
    color: "#0F172A",
  },
});
