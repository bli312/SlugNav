import React, { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { MaterialDesignIcons as Icon } from "@react-native-vector-icons/material-design-icons";

import { useOptionalAuth } from "@/providers/auth-provider";
import { useOptionalWalkthrough } from "@/providers/walkthrough-provider";
import Button from "../ui/Button";
import { colors, surfaces, typography } from "../ui/theme";
import WalkthroughModal, { type WalkthroughTarget } from "./WalkthroughModal";

type GuideItem = {
  icon: React.ComponentProps<typeof Icon>["name"];
  title: string;
  description: string;
};

const GUIDE_ITEMS: GuideItem[] = [
  {
    icon: "google-classroom",
    title: "1. Classes & Schedule",
    description:
      "Open the Classes page to browse UCSC courses or tap Add a manual class. Save courses to build your schedule, then open the map and search for your class code to find its classroom.",
  },
  {
    icon: "map-search-outline",
    title: "2. Map & Search",
    description:
      "Search for classes, classrooms, restrooms, water fountains, and study spots on the map. Use category filters or Near me to find places closest to you.",
  },
  {
    icon: "walk",
    title: "3. Walking Routes",
    description:
      "Tap Get route next to the map search bar to calculate walking directions and estimated travel time across campus.",
  },
  {
    icon: "comment-account-outline",
    title: "4. Community & Leaderboard",
    description:
      "Once signed in with your @ucsc.edu account, add missing campus spots, upload photos, read or post comments and likes, and earn points on the Campus Leaderboard.",
  },
  {
    icon: "bell-outline",
    title: "5. Class Reminders",
    description:
      "Visit Settings to enable departure reminders so you get notified ahead of time when you need to head to class.",
  },
];

export default function AboutScreen() {
  const router = useRouter();
  const auth = useOptionalAuth();
  const walkthrough = useOptionalWalkthrough();
  const authenticated = Boolean(auth?.session);
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);

  function handleStartWalkthrough() {
    if (walkthrough) {
      walkthrough.startWalkthrough(0);
      return;
    }
    setWalkthroughOpen(true);
  }

  function handleNavigate(target: WalkthroughTarget) {
    if (target === "/login" && authenticated) {
      router.replace("/");
      return;
    }
    router.push(target);
  }

  return (
    <>
      <ScrollView contentContainerStyle={styles.container}>
        <View style={styles.content}>
          <View style={surfaces.card}>
            <View style={styles.brandRow}>
              <Icon
                name="navigation-variant-outline"
                size={26}
                color={colors.primary}
              />
              <Text accessibilityRole="header" style={styles.heading}>
                About SlugNav
              </Text>
            </View>
            <Text style={styles.lead}>
              SlugNav helps UCSC students keep their class schedule, campus map,
              walking routes, and classroom details in one place.
            </Text>
          </View>

          <View style={[surfaces.card, styles.tourCard]}>
            <Text accessibilityRole="header" style={typography.title}>
              Interactive App Walkthrough
            </Text>
            <Text style={typography.body}>
              {authenticated
                ? "New to SlugNav or want a quick refresher? Step through the guided walkthrough anytime."
                : "Explore how SlugNav works before signing in. Comments, likes, photos, and personal schedules stay hidden until you sign in with a UCSC account."}
            </Text>
            <View style={styles.buttonRow}>
              <Button
                title="Start Walkthrough"
                onPress={handleStartWalkthrough}
              />
              {!authenticated && (
                <Button
                  title="Sign in with UCSC"
                  variant="secondary"
                  onPress={() => router.replace("/login")}
                />
              )}
            </View>
          </View>

          <View style={surfaces.card}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>
              How to Use SlugNav
            </Text>
            <View style={styles.guideList}>
              {GUIDE_ITEMS.map((item) => (
                <View key={item.title} style={styles.guideRow}>
                  <View style={styles.guideIcon}>
                    <Icon name={item.icon} size={20} color={colors.primary} />
                  </View>
                  <View style={styles.guideText}>
                    <Text style={typography.title}>{item.title}</Text>
                    <Text style={typography.detail}>{item.description}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>

          <View style={surfaces.card}>
            <View style={styles.privacyHeader}>
              <Icon name="shield-account-outline" size={20} color={colors.primary} />
              <Text accessibilityRole="header" style={typography.title}>
                Privacy & Account Access
              </Text>
            </View>
            <Text style={typography.detail}>
              SlugNav requires a @ucsc.edu Google account to save personal class
              schedules, view or post community comments, likes, and photos, and
              appear on the leaderboard. Your class schedule is private to your
              account.
            </Text>
          </View>
        </View>
      </ScrollView>

      <WalkthroughModal
        visible={walkthroughOpen}
        authenticated={authenticated}
        onClose={() => setWalkthroughOpen(false)}
        onNavigate={handleNavigate}
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    backgroundColor: colors.background,
    flexGrow: 1,
  },
  content: {
    width: "100%",
    maxWidth: 640,
    alignSelf: "center",
    gap: 16,
  },
  brandRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 8,
  },
  heading: {
    ...typography.heading,
    color: colors.primary,
  },
  lead: {
    ...typography.body,
  },
  tourCard: {
    gap: 10,
    backgroundColor: colors.secondary,
  },
  buttonRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 4,
  },
  sectionTitle: {
    ...typography.title,
    marginBottom: 12,
  },
  guideList: {
    gap: 14,
  },
  guideRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  guideIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: colors.secondary,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 2,
  },
  guideText: {
    flex: 1,
    gap: 3,
  },
  privacyHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
});
