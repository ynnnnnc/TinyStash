import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../theme/colors";

type Props = {
  /** 可选：右侧说明，避免与页面大标题重复时可省略 */
  subtitle?: string;
  /** 可选：右侧操作（如时间线「扫码」） */
  right?: ReactNode;
};

export function ScreenBackBar({ subtitle, right }: Props) {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();

  const onBack = () => {
    if (navigation.canGoBack()) {
      navigation.goBack();
      return;
    }
    navigation.navigate("Tabs");
  };

  return (
    <View style={[styles.wrap, { paddingTop: Math.max(insets.top, 8) }]}>
      <Pressable
        onPress={onBack}
        style={({ pressed }) => [styles.btn, pressed && { opacity: 0.75 }]}
        hitSlop={12}
        accessibilityRole="button"
        accessibilityLabel="返回"
      >
        <Text style={styles.chevron}>‹</Text>
      </Pressable>
      {subtitle ? (
        <Text style={styles.sub}>{subtitle}</Text>
      ) : (
        <View style={styles.subSpacer} />
      )}
      {right}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 8,
    gap: 10,
  },
  btn: { alignItems: "center", justifyContent: "center", paddingVertical: 6, paddingHorizontal: 4, minWidth: 36 },
  chevron: { fontSize: 28, color: colors.primaryBlue, fontWeight: "600", lineHeight: 32 },
  sub: { flex: 1, fontSize: 13, color: colors.textMuted, fontWeight: "600" },
  subSpacer: { flex: 1 },
});
