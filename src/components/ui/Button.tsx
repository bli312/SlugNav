import React from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { colors, typography } from "./theme";

type Props = Omit<PressableProps, "children" | "style"> & {
  title: string;
  variant?: "primary" | "secondary" | "quiet" | "danger";
  style?: StyleProp<ViewStyle>;
};

export default function Button({
  title,
  variant = "primary",
  disabled,
  accessibilityState,
  style,
  ...props
}: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      {...props}
      disabled={disabled}
      accessibilityState={{
        ...accessibilityState,
        disabled: Boolean(disabled),
      }}
      style={({ pressed }) => [
        styles.button,
        styles[variant],
        style,
        (pressed || disabled) && styles.dimmed,
      ]}
    >
      <Text
        style={[
          styles.label,
          variant === "primary" && styles.primaryLabel,
          variant === "danger" && styles.dangerLabel,
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
  },
  primary: { backgroundColor: colors.primary },
  secondary: { backgroundColor: colors.secondary },
  quiet: { backgroundColor: "transparent" },
  danger: { backgroundColor: "transparent" },
  label: {
    ...typography.detail,
    fontWeight: "600",
    color: colors.primary,
    textAlign: "center",
  },
  primaryLabel: { color: colors.surface },
  dangerLabel: { color: colors.error },
  dimmed: { opacity: 0.55 },
});
