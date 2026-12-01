import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Button from "./ui/Button";
import { colors, typography } from "./ui/theme";

interface AccountHeaderProps {
  userEmail?: string;
  busy: boolean;
  onSignOut: () => void;
  onNavigateClasses: () => void;
  onNavigateFeedbackReports?: () => void;
  onNavigateLeaderboard?: () => void;
  onNavigateSettings?: () => void;
}

export default function AccountHeader({
  userEmail,
  busy,
  onSignOut,
  onNavigateClasses,
  onNavigateFeedbackReports,
  onNavigateLeaderboard,
  onNavigateSettings,
}: AccountHeaderProps) {
  return (
    <View style={styles.account}>
      <View style={styles.identity}>
        <Text accessibilityRole="header" style={styles.title}>
          SlugNav
        </Text>
        <Text numberOfLines={1} style={typography.detail}>
          {userEmail}
        </Text>
      </View>
      {onNavigateLeaderboard && (
        <Button
          title="Leaderboard"
          variant="secondary"
          onPress={onNavigateLeaderboard}
        />
      )}
      {onNavigateFeedbackReports && (
        <Button
          variant="secondary"
          title="Feedback and Report"
          onPress={onNavigateFeedbackReports}
        />
      )}
      <Button title="Classes" variant="secondary" onPress={onNavigateClasses} />
      {onNavigateSettings && (
        <Button
          title="Settings"
          variant="secondary"
          onPress={onNavigateSettings}
        />
      )}
      <Button
        title="Sign Out"
        variant="quiet"
        disabled={busy}
        onPress={onSignOut}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  account: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    padding: 16,
    backgroundColor: colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  identity: {
    flex: 1,
    minWidth: 180,
    gap: 4,
  },
  title: {
    ...typography.heading,
    color: colors.primary,
  },
});
