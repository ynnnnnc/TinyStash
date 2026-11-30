import { useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { colors } from "../theme/colors";

type Props = {
  imagePath: string | null | undefined;
  iconEmoji?: string | null;
  size?: number;
};

/** 优先实物图，否则代表 emoji，否则占位 📦；实物图完整显示并以柔和同图背景填充留白。 */
export function ItemCover({ imagePath, iconEmoji, size = 48 }: Props) {
  const s = size;
  const emoji = (iconEmoji ?? "").trim();
  const [imageError, setImageError] = useState(false);
  
  if (imagePath && !imageError) {
    return (
      <View style={[styles.wrap, { width: s, height: s, borderRadius: s * 0.22 }]}>
        <Image
          source={{ uri: imagePath }}
          style={[StyleSheet.absoluteFillObject, styles.backdrop]}
          resizeMode="cover"
          blurRadius={8}
        />
        <View style={[StyleSheet.absoluteFillObject, styles.tint]} />
        <Image
          source={{ uri: imagePath }}
          style={StyleSheet.absoluteFillObject}
          resizeMode="contain"
          onError={() => setImageError(true)}
        />
      </View>
    );
  }
  if (emoji.length > 0) {
    return (
      <View style={[styles.wrap, styles.emojiWrap, { width: s, height: s, borderRadius: s * 0.22 }]}>
        <Text style={{ fontSize: Math.max(18, s * 0.52) }}>{emoji}</Text>
      </View>
    );
  }
  return (
    <View style={[styles.wrap, styles.emojiWrap, { width: s, height: s, borderRadius: s * 0.22 }]}>
      <Text style={{ fontSize: Math.max(18, s * 0.52) }}>📦</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    overflow: "hidden",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    backgroundColor: "#E8EEF8",
  },
  backdrop: { opacity: 0.46, transform: [{ scale: 1.16 }] },
  tint: { backgroundColor: "rgba(15, 23, 42, 0.08)" },
  emojiWrap: {
    alignItems: "center",
    justifyContent: "center",
  },
});
