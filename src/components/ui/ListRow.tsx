import React from "react";
import { StyleSheet, View, type ViewProps } from "react-native";
import { colors } from "./theme";

export default function ListRow({
  highlighted = false,
  style,
  ...props
}: ViewProps & { highlighted?: boolean }) {
  return (
    <View
      {...props}
      style={[styles.row, highlighted && styles.highlighted, style]}
    />
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    paddingHorizontal: 12,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  highlighted: { backgroundColor: colors.secondary },
});
