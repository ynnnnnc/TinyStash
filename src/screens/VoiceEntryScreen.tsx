import { useEffect, useRef, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Audio } from "expo-av";
import { useNavigation } from "@react-navigation/native";
import { ScreenBackBar } from "../components/ScreenBackBar";
import { colors } from "../theme/colors";

const VOICE_EXAMPLES = [
  "入仓 维达抽纸 三包 29块9 放卫生间镜柜",
  "记录使用 iPad 一次",
  "补货 高露洁牙膏 两支 18元",
  "加入心愿 戴森吸尘器 2999",
  "移动 运动相机 到客厅抽屉",
  "处置 旧耳机 回血 50元",
];

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function parseVoiceDraft(text: string) {
  const raw = text.trim();
  if (!raw) return {};
  const words = raw.split(/\s+/);
  const joined = raw.replace(/\s+/g, "");
  const status: "stock" | "using" | "wish" =
    /心愿|想买|加入心愿/.test(raw) ? "wish" : /记录使用|使用/.test(raw) ? "using" : "stock";
  const is_durable = /牙膏|抽纸|纸巾|洗发|面霜|精华|补货|瓶|包|支|盒|ml|g/.test(raw) ? 0 : 1;
  const priceMatch = joined.match(/(\d+(?:\.\d+)?)(元|块|块钱)?(?:\d)?/);
  const quantityMatch = joined.match(/(\d+)(包|支|瓶|盒|件|提)/);
  const firstActionIdx = words.findIndex((w) =>
    ["入仓", "记录使用", "补货", "加入心愿", "移动", "处置"].some((k) => w.includes(k))
  );
  const fallbackName = firstActionIdx >= 0 && words[firstActionIdx + 1] ? words[firstActionIdx + 1] : words[0];
  return {
    name: fallbackName?.trim() || undefined,
    status,
    is_durable,
    buy_date: todayIso(),
    original_price: priceMatch ? Number(priceMatch[1]) : undefined,
    quantity_total: quantityMatch ? Number(quantityMatch[1]) : undefined,
    unit_label: quantityMatch ? quantityMatch[2] : undefined,
  };
}

export function VoiceEntryScreen() {
  const navigation = useNavigation<any>();
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [busy, setBusy] = useState(false);
  const [memoUri, setMemoUri] = useState<string | null>(null);
  const [spokenDraft, setSpokenDraft] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [sound, setSound] = useState<Audio.Sound | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const recordingRef = useRef<Audio.Recording | null>(null);
  const soundRef = useRef<Audio.Sound | null>(null);

  useEffect(() => () => {
    const activeRecording = recordingRef.current;
    const activeSound = soundRef.current;
    if (activeRecording) void activeRecording.stopAndUnloadAsync().catch(() => undefined);
    if (activeSound) void activeSound.unloadAsync().catch(() => undefined);
  }, []);

  const startRecord = async () => {
    if (Platform.OS === "web") {
      Alert.alert("暂不支持", "语音备忘请在 iOS / Android 真机或模拟器上使用。");
      return;
    }
    try {
      setBusy(true);
      const perm = await Audio.requestPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("需要麦克风权限", "请在系统设置中允许录音。");
        return;
      }
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
        staysActiveInBackground: false,
        shouldDuckAndroid: true,
        playThroughEarpieceAndroid: false,
      });
      const { recording: rec } = await Audio.Recording.createAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      recordingRef.current = rec;
      setRecording(rec);
    } catch (e: any) {
      Alert.alert("无法录音", e?.message ?? "请重试");
    } finally {
      setBusy(false);
    }
  };

  const stopRecord = async () => {
    if (!recording) return;
    try {
      setBusy(true);
      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      recordingRef.current = null;
      setRecording(null);
      setMemoUri(uri);
      try {
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: false,
          playsInSilentModeIOS: true,
          staysActiveInBackground: false,
          shouldDuckAndroid: false,
          playThroughEarpieceAndroid: false,
        });
      } catch {
        /* ignore */
      }
      Alert.alert(
        "录音已保存",
        "可以点击播放按钮回听录音，然后根据回忆在下方填写品名，或稍后在手动填单里补全。"
      );
    } catch (e: any) {
      Alert.alert("停止失败", e?.message ?? "请重试");
    } finally {
      setBusy(false);
    }
  };

  const cancelRecord = async () => {
    if (!recording) return;
    try {
      setBusy(true);
      await recording.stopAndUnloadAsync();
    } catch {
      // 录音可能已被系统中断，仍需清理页面状态。
    } finally {
      recordingRef.current = null;
      setRecording(null);
      setBusy(false);
    }
  };

  const playSound = async () => {
    if (!memoUri) return;
    try {
      setBusy(true);
      const { sound: newSound } = await Audio.Sound.createAsync(
        { uri: memoUri },
        { shouldPlay: true }
      );
      soundRef.current = newSound;
      setSound(newSound);
      setIsPlaying(true);

      newSound.setOnPlaybackStatusUpdate((status) => {
        if (status.isLoaded && status.didJustFinish) {
          setIsPlaying(false);
          soundRef.current = null;
          void newSound.unloadAsync().catch(() => undefined);
          setSound(null);
        }
      });
    } catch (e: any) {
      Alert.alert("播放失败", e?.message ?? "请重试");
    } finally {
      setBusy(false);
    }
  };

  const stopSound = async () => {
    if (sound) {
      await sound.stopAsync();
      await sound.unloadAsync();
      soundRef.current = null;
      setSound(null);
      setIsPlaying(false);
    }
  };

  const goManual = () => {
    const parsed = parseVoiceDraft(spokenDraft);
    navigation.navigate("EntryManual", {
      initial: {
        ...parsed,
        name: nameDraft.trim() || parsed.name,
        __voice_memo_uri: memoUri ?? undefined,
      },
    });
  };

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={styles.container}>
      <ScreenBackBar />
      <Text style={styles.title}>语音记一笔</Text>
      <Text style={styles.sub}>
        先录一段备忘（如品名、价格口述）；识别需自行转写或后续接入 ASR 服务。
      </Text>

      <View style={styles.guideCard}>
        <Text style={styles.guideTitle}>你可以这样说</Text>
        <Text style={styles.guideLine}>顺序建议：动作 + 物品名 + 数量/金额 + 位置（可选）</Text>
        <Text style={styles.guideLine}>至少要说：动作 + 物品名</Text>
        <Text style={styles.guideHint}>示例（点击可填入下方转写框）</Text>
        <View style={styles.exampleWrap}>
          {VOICE_EXAMPLES.map((example) => (
            <Pressable
              key={example}
              onPress={() => setSpokenDraft(example)}
              style={({ pressed }) => [styles.exampleChip, pressed && { opacity: 0.85 }]}
            >
              <Text style={styles.exampleChipText}>{example}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      <View style={styles.card}>
        {!recording ? (
          <Pressable
            style={[styles.primary, busy && styles.disabled]}
            onPress={() => void startRecord()}
            disabled={busy}
          >
            <Text style={styles.primaryText}>{memoUri ? "重新录音" : "开始录音"}</Text>
          </Pressable>
        ) : (
          <View style={styles.playbackRow}>
            <Pressable style={styles.danger} onPress={() => void stopRecord()} disabled={busy}>
              <Text style={styles.dangerText}>停止并保存</Text>
            </Pressable>
            <Pressable style={styles.secondary} onPress={() => void cancelRecord()} disabled={busy}>
              <Text style={styles.secondaryText}>取消录音</Text>
            </Pressable>
          </View>
        )}
        {memoUri ? (
          <>
            <Text style={styles.meta}>已保存一条本地录音{recording ? "（录制中…）" : ""}</Text>
            {!recording && (
              <View style={styles.playbackRow}>
                {!isPlaying ? (
                  <Pressable
                    style={[styles.secondary, busy && styles.disabled]}
                    onPress={() => void playSound()}
                    disabled={busy}
                  >
                    <Text style={styles.secondaryText}>▶️ 播放录音</Text>
                  </Pressable>
                ) : (
                  <Pressable
                    style={[styles.secondary, busy && styles.disabled]}
                    onPress={() => void stopSound()}
                    disabled={busy}
                  >
                    <Text style={styles.secondaryText}>⏹️ 停止播放</Text>
                  </Pressable>
                )}
              </View>
            )}
          </>
        ) : null}
      </View>

      <Text style={styles.label}>转写内容（可选）</Text>
      <TextInput
        style={[styles.input, styles.inputMultiline]}
        value={spokenDraft}
        onChangeText={setSpokenDraft}
        multiline
        placeholder="先把语音内容转成一句文本，例如：入仓 维达抽纸 三包 29块9 放卫生间镜柜"
        placeholderTextColor="#94A3B8"
      />

      <Text style={styles.label}>提炼物品名（建议填写）</Text>
      <TextInput
        style={styles.input}
        value={nameDraft}
        onChangeText={setNameDraft}
        placeholder="例如：维达抽纸"
        placeholderTextColor="#94A3B8"
      />

      <Pressable
        style={[styles.secondary, (!memoUri && !nameDraft.trim() && !spokenDraft.trim()) && styles.disabled]}
        onPress={goManual}
      >
        <Text style={styles.secondaryText}>下一步：手动填单</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.background },
  container: { padding: 16, paddingBottom: 120, gap: 12 },
  title: { fontSize: 24, fontWeight: "800", color: colors.text },
  sub: { color: colors.textMuted, lineHeight: 20 },
  guideCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#C7D2FE",
    backgroundColor: "#EEF2FF",
    padding: 12,
    gap: 8,
  },
  guideTitle: { color: "#3730A3", fontWeight: "900", fontSize: 15 },
  guideLine: { color: "#4338CA", fontWeight: "700", fontSize: 13 },
  guideHint: { color: "#6366F1", fontSize: 12, fontWeight: "700", marginTop: 2 },
  exampleWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  exampleChip: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#A5B4FC",
    backgroundColor: "rgba(255,255,255,0.85)",
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  exampleChipText: { color: "#3730A3", fontSize: 12, fontWeight: "700" },
  card: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 10,
    backgroundColor: colors.card,
  },
  primary: {
    backgroundColor: colors.primaryBlue,
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
  },
  primaryText: { color: "white", fontWeight: "900" },
  danger: {
    backgroundColor: "#B91C1C",
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
  },
  dangerText: { color: "white", fontWeight: "900" },
  disabled: { opacity: 0.55 },
  meta: { color: colors.textMuted, fontSize: 13 },
  playbackRow: { marginTop: 8 },
  label: { fontWeight: "700", color: colors.text },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 12,
    backgroundColor: "#F8FAFC",
    fontSize: 16,
  },
  inputMultiline: { minHeight: 88, textAlignVertical: "top" },
  secondary: {
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    borderWidth: 1,
    borderColor: colors.primaryBlue,
    backgroundColor: "#EEF2FF",
  },
  secondaryText: { color: colors.primaryBlue, fontWeight: "900" },
});
