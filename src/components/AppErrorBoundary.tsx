import { Component, type ErrorInfo, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors } from "../theme/colors";

type Props = {
  children: ReactNode;
  onReset?: () => void;
};

type State = {
  error: Error | null;
};

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[AppErrorBoundary]", error, info.componentStack);
  }

  private reset = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render() {
    if (this.state.error) {
      return (
        <View style={styles.root}>
          <Text style={styles.title}>页面出了点问题</Text>
          <Text style={styles.hint}>可能是临时异常，点下方按钮重试。若反复出现，请重启 App。</Text>
          <Text style={styles.detail} numberOfLines={4}>
            {this.state.error.message}
          </Text>
          <Pressable style={styles.btn} onPress={this.reset}>
            <Text style={styles.btnText}>重试</Text>
          </Pressable>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 12,
  },
  title: { fontSize: 20, fontWeight: "800", color: colors.text },
  hint: { fontSize: 15, color: colors.textMuted, textAlign: "center", lineHeight: 22 },
  detail: { fontSize: 12, color: "#94A3B8", textAlign: "center" },
  btn: {
    marginTop: 8,
    backgroundColor: colors.primaryBlue,
    borderRadius: 999,
    paddingHorizontal: 28,
    paddingVertical: 14,
  },
  btnText: { color: "white", fontWeight: "800", fontSize: 16 },
});
