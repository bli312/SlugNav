import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useEffect } from "react";
import { StyleSheet, Text } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/providers/auth-provider";
import { useOptionalWalkthrough } from "@/providers/walkthrough-provider";

import WalkthroughBanner from "@/components/about/WalkthroughBanner";
import AccountHeader from "@/components/account_header/AccountHeader";
import CampusSearch from "@/components/search/CampusSearch";

export default function CampusMap() {
  const { session, signOut, busy, error } = useAuth();
  const walkthrough = useOptionalWalkthrough();
  const router = useRouter();
  const { placeId } = useLocalSearchParams<{ placeId?: string }>();
  const parsedPlaceId =
    typeof placeId === "string" && /^\d+$/.test(placeId)
      ? Number(placeId)
      : undefined;

  const userId = session?.user?.id;
  const checkNewUser = walkthrough?.checkNewUser;
  useEffect(() => {
    if (userId && checkNewUser) {
      checkNewUser(userId);
    }
  }, [userId, checkNewUser]);

  return (
    <SafeAreaView style={styles.container}>
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      {/* Navigation Bar (NavBar) */}
      <AccountHeader
        userEmail={session?.user.email}
        busy={busy}
        onSignOut={() => void signOut()}
        onNavigateClasses={() => router.push("/classes")}
        onNavigateFeedbackReports={() => router.push("/feedback-reports")}
        onNavigateLeaderboard={() => router.push("/leaderboard")}
        onNavigateSettings={() => router.push("/settings")}
        onNavigateAbout={() => router.push("/about")}
      />
      <WalkthroughBanner screen="map" />
      <CampusSearch initialPlaceId={parsedPlaceId} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  error: { color: "#A12828", paddingHorizontal: 16, paddingBottom: 12 },
});
