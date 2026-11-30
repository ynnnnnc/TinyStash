import { useEffect, useRef, useState } from "react";
import { Dimensions, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import ViewShot from "react-native-view-shot";
import { useSafeAreaInsets } from "react-native-safe-area-context";

type Props = {
  visible: boolean;
  uri: string | null;
  width?: number;
  height?: number;
  title?: string;
  onCancel: () => void;
  onConfirm: (uri: string) => void | Promise<void>;
};

/**
 * 使用 Gesture Handler 的原生缩放/拖动手势；Expo Go 可直接运行。
 * 裁剪框按原图比例显示，保存框内所见画面，不再依赖 iOS 固定方形裁剪。
 */
export function ImageReviewModal({
  visible,
  uri,
  width = 1,
  height = 1,
  title,
  onCancel,
  onConfirm,
}: Props) {
  const insets = useSafeAreaInsets();
  const shotRef = useRef<ViewShot>(null);
  const zoom = useSharedValue(1);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const pinchStart = useSharedValue(1);
  const panStartX = useSharedValue(0);
  const panStartY = useSharedValue(0);
  const [saving, setSaving] = useState(false);
  const sourceAspect = width / height;
  const maxStageHeight = Math.max(260, Dimensions.get("window").height - insets.top - insets.bottom - 150);
  const stageWidth = Math.min(360, maxStageHeight * sourceAspect);

  const reset = () => {
    zoom.value = 1;
    translateX.value = 0;
    translateY.value = 0;
  };

  useEffect(() => {
    reset();
  }, [uri]);

  const imageStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: translateX.value },
      { translateY: translateY.value },
      { scale: zoom.value },
    ],
  }));

  const pinch = Gesture.Pinch()
    .onBegin(() => {
      pinchStart.value = zoom.value;
    })
    .onUpdate((event) => {
      zoom.value = Math.max(1, Math.min(5, pinchStart.value * event.scale));
    });

  const pan = Gesture.Pan()
    .minDistance(1)
    .onBegin(() => {
      panStartX.value = translateX.value;
      panStartY.value = translateY.value;
    })
    .onUpdate((event) => {
      translateX.value = panStartX.value + event.translationX;
      translateY.value = panStartY.value + event.translationY;
    });

  const saveCrop = async () => {
    if (!shotRef.current || saving) return;
    try {
      setSaving(true);
      const croppedUri = await shotRef.current.capture?.();
      if (croppedUri) await onConfirm(croppedUri);
    } finally {
      setSaving(false);
    }
  };

  if (!uri) return null;

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onCancel}>
      <View style={[styles.overlay, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 14 }]}>
        <Text style={styles.title}>{title ?? "裁剪实物图"}</Text>
        <ViewShot
          ref={shotRef}
          options={{ format: "jpg", quality: 0.9, result: "tmpfile" }}
          style={[styles.preview, { width: stageWidth, aspectRatio: sourceAspect }]}
        >
          <GestureDetector gesture={Gesture.Simultaneous(pinch, pan)}>
            <View style={styles.stage}>
              <Animated.Image source={{ uri }} style={[styles.image, imageStyle]} resizeMode="cover" />
              <View pointerEvents="none" style={styles.cropFrame}>
                <View style={[styles.gridLine, styles.gridHorizontalFirst]} />
                <View style={[styles.gridLine, styles.gridHorizontalSecond]} />
                <View style={[styles.gridLine, styles.gridVerticalFirst]} />
                <View style={[styles.gridLine, styles.gridVerticalSecond]} />
              </View>
            </View>
          </GestureDetector>
        </ViewShot>
        <View style={styles.footer}>
          <Pressable style={[styles.btn, styles.cancelBtn]} onPress={onCancel} disabled={saving}>
            <Text style={styles.cancelText}>取消</Text>
          </Pressable>
          <Pressable style={[styles.btn, styles.resetBtn]} onPress={reset} disabled={saving}>
            <Text style={styles.resetText}>还原</Text>
          </Pressable>
          <Pressable style={[styles.btn, styles.confirmBtn]} onPress={() => void saveCrop()} disabled={saving}>
            <Text style={styles.confirmText}>{saving ? "保存中" : "使用此图"}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: "rgba(15,23,42,0.94)", paddingHorizontal: 16, gap: 14 },
  title: { fontSize: 18, fontWeight: "800", color: "#F8FAFC", textAlign: "center" },
  preview: { alignSelf: "center", borderRadius: 14, overflow: "hidden", backgroundColor: "#020617" },
  stage: { flex: 1, overflow: "hidden", backgroundColor: "#020617" },
  image: { width: "100%", height: "100%" },
  cropFrame: { ...StyleSheet.absoluteFillObject, borderWidth: 2, borderColor: "rgba(255,255,255,0.88)" },
  gridLine: { position: "absolute", backgroundColor: "rgba(255,255,255,0.42)" },
  gridHorizontalFirst: { left: 0, right: 0, top: "33.333%", height: 1 },
  gridHorizontalSecond: { left: 0, right: 0, top: "66.666%", height: 1 },
  gridVerticalFirst: { top: 0, bottom: 0, left: "33.333%", width: 1 },
  gridVerticalSecond: { top: 0, bottom: 0, left: "66.666%", width: 1 },
  footer: { flexDirection: "row", gap: 8 },
  btn: { flex: 1, paddingVertical: 14, borderRadius: 14, alignItems: "center" },
  cancelBtn: { borderWidth: 1, borderColor: "#475569" },
  cancelText: { color: "#E2E8F0", fontWeight: "700", fontSize: 16 },
  resetBtn: { backgroundColor: "#1E293B" },
  resetText: { color: "#E2E8F0", fontWeight: "700", fontSize: 16 },
  confirmBtn: { backgroundColor: "#38BDF8" },
  confirmText: { color: "#0F172A", fontWeight: "800", fontSize: 16 },
});
