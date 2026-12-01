import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { colors, typography } from "./theme";

type Props<T extends string> = {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
};

export default function Tabs<T extends string>({
  options,
  value,
  onChange,
}: Props<T>) {
  return (
    <View accessibilityRole="tablist" style={styles.tabs}>
      {options.map((option) => (
        <Pressable
          key={option.value}
          accessibilityRole="tab"
          accessibilityState={{ selected: value === option.value }}
          onPress={() => onChange(option.value)}
          style={[styles.tab, value === option.value && styles.selected]}
        >
          <Text
            style={[
              styles.label,
              value === option.value && styles.selectedLabel,
            ]}
          >
            {option.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  tabs: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  tab: {
    flex: 1,
    minHeight: 44,
    padding: 10,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  selected: { borderBottomColor: colors.primary },
  label: { ...typography.detail, textAlign: "center" },
  selectedLabel: { color: colors.primary, fontWeight: "600" },
});
