import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Swipeable } from "react-native-gesture-handler";
import { colors } from "../theme/colors";
import type { Item } from "../types";
import { isConsumableDepleted } from "../state/status";
import { shouldAllowFractionByUnit } from "../utils/consumption";
import { getItemTypeCode } from "../utils/itemType";

type Props = {
  item: Item;
  children: ReactNode;
  onMarkOpen: (id: number) => void | Promise<void>;
  onMarkUse: (id: number, amount?: number) => void | Promise<void>;
  onPromptConsume: (item: Item) => void;
  onReplenish?: (item: Item) => void;
};

export function WarehouseItemSwipe({ item, children, onMarkOpen, onMarkUse, onPromptConsume, onReplenish }: Props) {
  const hasRemaining = (item.quantity_remaining ?? 0) > 0;
  const depleted = isConsumableDepleted(item);
  const fractional = shouldAllowFractionByUnit(item.unit_label);
  const type = getItemTypeCode(item as any);

  const renderRight = () => {
    if (item.status === "wish" || item.status === "disposed") return null;

    if (type === 1 && item.status === "using") {
      return (
        <View style={styles.actionsCol}>
          <Pressable style={[styles.act, styles.actBlue]} onPress={() => void onMarkUse(item.id)}>
            <Text style={styles.actText}>+1 使用</Text>
          </Pressable>
        </View>
      );
    }

    if (type === 0 && item.status === "stock") {
      return (
        <View style={styles.actionsCol}>
          <Pressable style={[styles.act, styles.actGreen]} onPress={() => void onMarkOpen(item.id)}>
            <Text style={styles.actText}>开封</Text>
          </Pressable>
        </View>
      );
    }

    if (type === 0 && depleted && onReplenish) {
      return (
        <View style={styles.actionsCol}>
          <Pressable style={[styles.act, styles.actGreenDark]} onPress={() => onReplenish(item)}>
            <Text style={styles.actText}>补货</Text>
          </Pressable>
        </View>
      );
    }

    if (type === 0 && item.status === "using" && hasRemaining) {
      return (
        <View style={styles.actionsCol}>
          {!fractional ? (
            <Pressable style={[styles.act, styles.actGreen]} onPress={() => void onMarkUse(item.id, 1)}>
              <Text style={styles.actText}>−1</Text>
            </Pressable>
          ) : null}
          <Pressable style={[styles.act, styles.actGreenDark]} onPress={() => onPromptConsume(item)}>
            <Text style={styles.actText}>消耗</Text>
          </Pressable>
        </View>
      );
    }

    if (type === 2 && item.status === "using") {
      return (
        <View style={styles.actionsCol}>
          <Pressable style={[styles.act, styles.actBlue]} onPress={() => void onMarkUse(item.id)}>
            <Text style={styles.actText}>+1 次</Text>
          </Pressable>
        </View>
      );
    }

    return null;
  };

  const right = renderRight();
  if (!right) return <>{children}</>;

  return (
    <Swipeable
      friction={2}
      overshootRight={false}
      renderRightActions={() => <View style={styles.wrap}>{right}</View>}
    >
      {children}
    </Swipeable>
  );
}

const styles = StyleSheet.create({
  wrap: { justifyContent: "center", paddingLeft: 8 },
  actionsCol: { gap: 6, justifyContent: "center", minHeight: 72 },
  act: {
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    minWidth: 72,
  },
  actBlue: { backgroundColor: colors.primaryBlue },
  actGreen: { backgroundColor: "#22C55E" },
  actGreenDark: { backgroundColor: "#15803D" },
  actText: { color: "white", fontWeight: "900", fontSize: 14 },
});
