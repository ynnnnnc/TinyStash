import { NavigationContainer } from "@react-navigation/native";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import { useCallback, useEffect, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";
import * as Notifications from "expo-notifications";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { AppErrorBoundary } from "./src/components/AppErrorBoundary";
import { MainNavigator } from "./src/navigation/MainNavigator";
import { navigationRef } from "./src/navigation/navigationRef";
import { AppDataProvider, useAppData } from "./src/state/AppDataContext";
import { colors } from "./src/theme/colors";

/** 品牌开屏展示时长（毫秒），到点即进主页，不等待数据库 */
const SPLASH_MS = 600;

function handleNotificationNav(response: Notifications.NotificationResponse) {
  const data = response.notification.request.content.data as { itemId?: number; kind?: string } | undefined;
  if (!navigationRef.isReady()) return;
  if (data?.itemId != null && Number.isFinite(Number(data.itemId))) {
    (navigationRef as any).navigate("ItemDetail", { itemId: Number(data.itemId) });
    return;
  }
  if (data?.kind === "digest") {
    (navigationRef as any).navigate("Tabs", { screen: "Insights" });
  }
}

function BrandedSplash() {
  return (
    <View style={styles.splashRoot} accessibilityLabel="开屏">
      <Image
        source={require("./assets/splash-paw.png")}
        style={styles.splashImage}
        resizeMode="contain"
      />
    </View>
  );
}

function BootFailure({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View style={styles.bootRoot}>
      <Text style={styles.bootTitle}>小仓暂时打不开</Text>
      <Text style={styles.bootHint}>本地数据初始化失败。你的记录仍在手机里，点重试通常能恢复。</Text>
      <Text style={styles.bootDetail} numberOfLines={5}>
        {message}
      </Text>
      <Pressable style={styles.bootBtn} onPress={onRetry}>
        <Text style={styles.bootBtnText}>重试</Text>
      </Pressable>
    </View>
  );
}

function AppShell() {
  const { bootError, retryBootstrap } = useAppData();
  const [showSplash, setShowSplash] = useState(true);
  const [boundaryKey, setBoundaryKey] = useState(0);
  const lastNavKey = useRef<string>("");

  useEffect(() => {
    void SplashScreen.hideAsync().catch(() => {});
    const t = setTimeout(() => setShowSplash(false), SPLASH_MS);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    void Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const key = JSON.stringify(response.notification.request.content.data ?? {});
      if (key === lastNavKey.current) return;
      lastNavKey.current = key;
      handleNotificationNav(response);
    });
    return () => sub.remove();
  }, []);

  if (showSplash) {
    return <BrandedSplash />;
  }

  if (bootError) {
    return <BootFailure message={bootError} onRetry={retryBootstrap} />;
  }

  return (
    <AppErrorBoundary onReset={() => setBoundaryKey((k) => k + 1)} key={boundaryKey}>
      <NavigationContainer
        ref={navigationRef}
        onReady={() => {
          void Notifications.getLastNotificationResponseAsync().then((r) => {
            if (!r) return;
            const key = JSON.stringify(r.notification.request.content.data ?? {});
            if (key === lastNavKey.current) return;
            lastNavKey.current = key;
            handleNotificationNav(r);
          });
        }}
      >
        <StatusBar style="dark" />
        <MainNavigator />
      </NavigationContainer>
    </AppErrorBoundary>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <AppDataProvider>
          <AppShell />
        </AppDataProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.background },
  splashRoot: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
  splashImage: { width: 220, height: 220 },
  bootRoot: {
    flex: 1,
    backgroundColor: colors.background,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    gap: 12,
  },
  bootTitle: { fontSize: 20, fontWeight: "800", color: colors.text },
  bootHint: { fontSize: 15, color: colors.textMuted, textAlign: "center", lineHeight: 22 },
  bootDetail: { fontSize: 12, color: "#94A3B8", textAlign: "center" },
  bootBtn: {
    marginTop: 8,
    backgroundColor: colors.primaryBlue,
    borderRadius: 999,
    paddingHorizontal: 28,
    paddingVertical: 14,
  },
  bootBtnText: { color: "white", fontWeight: "800", fontSize: 16 },
});
