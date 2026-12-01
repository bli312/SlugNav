import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { colors, typography } from "./theme";

type Props = {
  label: string;
  checked: boolean;
  onPress: () => void;
  role?: "checkbox" | "radio";
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

export default function Choice({
  label,
  checked,
  onPress,
  role = "checkbox",
  disabled,
  style,
}: Props) {
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.option, style]}
    >
      <Text
        aria-hidden
        style={[
          styles.check,
          role === "radio" && styles.radio,
          checked && styles.checked,
        ]}
      >
        {checked ? "✓" : ""}
      </Text>
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  option: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: 44 },
  label: { ...typography.detail, color: colors.text, flexShrink: 1 },
  check: {
    width: 22,
    height: 22,
    textAlign: "center",
    lineHeight: 20,
    color: colors.surface,
    borderWidth: 1,
    borderColor: colors.muted,
    borderRadius: 4,
  },
  radio: { borderRadius: 11 },
  checked: { backgroundColor: colors.primary, borderColor: colors.primary },
});
