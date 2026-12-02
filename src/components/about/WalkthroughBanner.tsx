import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { MaterialDesignIcons as Icon } from "@react-native-vector-icons/material-design-icons";

import { useOptionalWalkthrough } from "@/providers/walkthrough-provider";
import Button from "../ui/Button";
import { colors, typography } from "../ui/theme";

type Props = {
  screen: "classes" | "map";
};

const COPY: Record<
  Props["screen"],
  {
    stepLabel: string;
    message: string;
    nextLabel: string;
    nextStepIndex: number;
  }
> = {
  classes: {
    stepLabel: "Walkthrough · Step 2 of 5",
    message:
      "Open Browse classes or tap Add a manual class to build your schedule, then continue to the map.",
    nextLabel: "Next: Map & Search",
    nextStepIndex: 2,
  },
  map: {
    stepLabel: "Walkthrough · Step 3 of 5",
    message:
      "Try searching for a class or campus spot above, then continue for walking routes.",
    nextLabel: "Next: Walking Routes",
    nextStepIndex: 3,
  },
};

export default function WalkthroughBanner({ screen }: Props) {
  const walkthrough = useOptionalWalkthrough();
  if (!walkthrough || walkthrough.banner !== screen) return null;

  const content = COPY[screen];

  return (
    <View style={styles.banner}>
      <View style={styles.textWrap}>
        <View style={styles.titleRow}>
          <Icon name="compass-outline" size={18} color={colors.primary} />
          <Text style={styles.label}>{content.stepLabel}</Text>
        </View>
        <Text style={styles.message}>{content.message}</Text>
      </View>
      <View style={styles.actions}>
        <Button
          title={content.nextLabel}
          onPress={() => walkthrough.resumeFromBanner(content.nextStepIndex)}
        />
        <Button
          title="Skip"
          variant="quiet"
          accessibilityLabel="Skip walkthrough"
          onPress={walkthrough.closeAndComplete}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.secondary,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
  },
  textWrap: {
    gap: 4,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  label: {
    ...typography.detail,
    color: colors.primary,
    fontWeight: "700",
  },
  message: {
    ...typography.detail,
    color: colors.text,
  },
  actions: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
});
