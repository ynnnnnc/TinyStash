import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HomeScreen } from "../screens/HomeScreen";
import { WarehouseScreen } from "../screens/WarehouseScreen";
import { InsightsScreen } from "../screens/InsightsScreen";
import { ProfileScreen } from "../screens/ProfileScreen";
import { AddActionSheet } from "../components/AddActionSheet";
import { EntryManualScreen } from "../screens/EntryManualScreen";
import { EntryAiScreen } from "../screens/EntryAiScreen";
import { TimelineScreen } from "../screens/TimelineScreen";
import { ItemDetailScreen } from "../screens/ItemDetailScreen";
import { SpaceDetailScreen } from "../screens/SpaceDetailScreen";
import { PriorityFocusScreen } from "../screens/PriorityFocusScreen";
import { BarcodeScanScreen } from "../screens/BarcodeScanScreen";
import { VoiceEntryScreen } from "../screens/VoiceEntryScreen";
import { AchievementsScreen } from "../screens/AchievementsScreen";
import { colors } from "../theme/colors";

type RootStackParamList = {
  Tabs: undefined;
  EntryManual:
    | {
        itemId?: number;
        /** 保存后回到仓库并聚焦该 Tab */
        afterSaveFocus?: "items" | "containers" | "wish" | "disposed";
        initial?: {
          name?: string;
          original_price?: number;
          buy_date?: string;
          item_type?: number | null;
          is_durable?: number;
          status?: "stock" | "using" | "wish" | "disposed" | "idle";
          pao_months?: number | null;
          residual_estimate?: number;
          category_id?: number | null;
          container_id?: number | null;
          image_path?: string | null;
          icon_emoji?: string | null;
          barcode?: string | null;
          __voice_memo_uri?: string;
        };
      }
    | undefined;
  EntryAi: undefined;
  VoiceEntry: undefined;
  Achievements: undefined;
  BarcodeScan: undefined;
  Timeline: undefined;
  PriorityFocus: { lens?: "expiry" | "lowStock" | "dust" } | undefined;
  ItemDetail: { itemId: number };
  SpaceDetail: { containerId: number };
};

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator<RootStackParamList>();
const PlaceholderScreen = () => <View style={{ flex: 1, backgroundColor: colors.background }} />;

function Tabs() {
  const insets = useSafeAreaInsets();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [sheetOpen, setSheetOpen] = useState(false);
  const tabIconMap: Record<string, keyof typeof Ionicons.glyphMap> = {
    Home: "home-outline",
    Warehouse: "cube-outline",
    AddPlaceholder: "ellipse-outline",
    Insights: "bulb-outline",
    Me: "person-outline",
  };

  const headerPlus = useMemo(() => {
    return (
      <View style={styles.fabWrap} pointerEvents="box-none">
        <Pressable
          onPress={() => setSheetOpen(true)}
          style={({ pressed }) => [
            styles.fab,
            { bottom: Math.max(insets.bottom, 8) + 10 },
            pressed ? { opacity: 0.85 } : null,
          ]}
        >
          <View style={styles.fabInner}>
            <View style={styles.fabPlusH} />
            <View style={styles.fabPlusV} />
          </View>
        </Pressable>
      </View>
    );
  }, [insets.bottom]);

  return (
    <>
      <Tab.Navigator
        screenOptions={({ route }) => ({
          headerShown: false,
          tabBarStyle: [
            styles.tabBarStyle,
            {
              height: 66 + Math.max(insets.bottom, 8),
              paddingBottom: Math.max(insets.bottom, 8),
              paddingTop: 6,
            },
          ],
          tabBarActiveTintColor: colors.primaryBlue,
          tabBarInactiveTintColor: colors.textMuted,
          tabBarItemStyle: { paddingVertical: 2 },
          tabBarLabelStyle: { fontSize: 12, fontWeight: "600", marginBottom: 2 },
          tabBarIcon: ({ color, size, focused }) => {
            if (route.name === "AddPlaceholder") return <View style={{ width: size, height: size }} />;
            const icon = tabIconMap[route.name] ?? "ellipse-outline";
            const activeIcon =
              route.name === "Home"
                ? "home"
                : route.name === "Warehouse"
                  ? "cube"
                  : route.name === "AddPlaceholder"
                    ? "ellipse"
                    : route.name === "Insights"
                      ? "bulb"
                      : "person";
            return <Ionicons name={(focused ? activeIcon : icon) as any} color={color} size={size} />;
          },
        })}
      >
        <Tab.Screen name="Home" component={HomeScreen} options={{ title: "首页" }} />
        <Tab.Screen name="Warehouse" component={WarehouseScreen} options={{ title: "仓库" }} />
        <Tab.Screen
          name="AddPlaceholder"
          component={PlaceholderScreen}
          options={{
            title: "",
            tabBarButton: () => <View style={{ width: 64 }} />,
          }}
        />
        <Tab.Screen name="Insights" component={InsightsScreen} options={{ title: "洞察" }} />
        <Tab.Screen name="Me" component={ProfileScreen} options={{ title: "我的" }} />
      </Tab.Navigator>
      {headerPlus}
      <AddActionSheet
        visible={sheetOpen}
        onClose={() => setSheetOpen(false)}
        onManual={() => {
          setSheetOpen(false);
          navigation.navigate("EntryManual");
        }}
        onAi={() => {
          setSheetOpen(false);
          navigation.navigate("EntryAi");
        }}
        onBarcode={() => {
          setSheetOpen(false);
          navigation.navigate("BarcodeScan");
        }}
        onVoice={() => {
          setSheetOpen(false);
          navigation.navigate("VoiceEntry");
        }}
      />
    </>
  );
}

export function MainNavigator() {
  return (
    <>
      <Stack.Navigator screenOptions={{ headerShown: false }}>
        <Stack.Screen name="Tabs" component={Tabs} />
        <Stack.Screen name="EntryManual" component={EntryManualScreen} />
        <Stack.Screen name="EntryAi" component={EntryAiScreen} />
        <Stack.Screen name="VoiceEntry" component={VoiceEntryScreen} />
        <Stack.Screen name="Achievements" component={AchievementsScreen} />
        <Stack.Screen name="BarcodeScan" component={BarcodeScanScreen} />
        <Stack.Screen name="Timeline" component={TimelineScreen} />
        <Stack.Screen name="PriorityFocus" component={PriorityFocusScreen} />
        <Stack.Screen name="ItemDetail" component={ItemDetailScreen} />
        <Stack.Screen name="SpaceDetail" component={SpaceDetailScreen} />
      </Stack.Navigator>
    </>
  );
}

const styles = StyleSheet.create({
  tabBarStyle: {
    position: "absolute",
    left: 14,
    right: 14,
    borderTopWidth: 0,
    borderRadius: 22,
    backgroundColor: "rgba(255,253,245,0.98)",
    shadowColor: "#0B1220",
    shadowOpacity: 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 3 },
    elevation: 12,
  },
  fabWrap: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: "center",
  },
  fab: {
    position: "absolute",
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.primaryBlue,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: colors.primaryBlue,
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    borderWidth: 3,
    borderColor: "rgba(255,255,255,0.92)",
  },
  fabInner: { width: 24, height: 24, position: "relative" },
  fabPlusH: { position: "absolute", top: "50%", left: 0, right: 0, height: 3, backgroundColor: "white", transform: [{ translateY: -1.5 }] },
  fabPlusV: { position: "absolute", left: "50%", top: 0, bottom: 0, width: 3, backgroundColor: "white", transform: [{ translateX: -1.5 }] },
});

