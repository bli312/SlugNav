import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Button from "../../ui/Button";
import { colors, typography } from "../../ui/theme";
import Tabs from "../../ui/Tabs";
import type { ClassView } from "./types.ts";

type Props = {
  view: ClassView;
  onViewChange: (view: ClassView) => void;
  onAddManual: () => void;
  error: string | null;
};

export default function ClassListHeader({
  view,
  onViewChange,
  onAddManual,
  error,
}: Props) {
  return (
    <View style={styles.header}>
      <Tabs
        options={[
          { value: "schedule", label: "My schedule" },
          { value: "catalog", label: "Browse classes" },
        ]}
        value={view}
        onChange={onViewChange}
      />
      {view === "schedule" && (
        <Button title="Add a manual class" onPress={onAddManual} />
      )}
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: 12, marginBottom: 12 },
  error: { ...typography.detail, color: colors.error },
});
