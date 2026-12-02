import React, { useEffect, useState } from "react";
import {
  Image,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
} from "react-native";
import { MaterialDesignIcons as Icon } from "@react-native-vector-icons/material-design-icons";

import Button from "../ui/Button";
import { colors, surfaces, typography } from "../ui/theme";

export type WalkthroughTarget = "/classes" | "/" | "/settings" | "/login";

type Step = {
  id: string;
  icon: React.ComponentProps<typeof Icon>["name"];
  title: string;
  summary: string;
  bullets: string[];
  guestNote?: string;
  previewImage?: ImageSourcePropType;
  actionLabel?: string;
  actionTarget?: WalkthroughTarget;
};

/* eslint-disable @typescript-eslint/no-require-imports */
const STEPS: Step[] = [
  {
    id: "welcome",
    icon: "navigation-variant-outline",
    title: "Welcome to SlugNav",
    summary:
      "Your UCSC campus companion for finding classes, navigating buildings, and planning walking routes.",
    bullets: [
      "Add your quarter classes so your rooms and schedule stay in one place.",
      "Search classrooms, water fountains, restrooms, and study spots on the map.",
      "Get walking routes and optional reminders before class starts.",
    ],
    guestNote:
      "You are viewing the guided tour before signing in. Personal schedules, comments, likes, and photos are hidden until you sign in with your @ucsc.edu account.",
  },
  {
    id: "classes",
    icon: "google-classroom",
    title: "1. Add your schedule on Classes",
    summary:
      "Start on the Classes page to build your personal course schedule.",
    bullets: [
      "Open Browse classes to search official UCSC courses and tap Save.",
      "Use Add class to enter a custom class, section, or meeting time manually.",
      "Tap any saved class to see its room details and jump straight to it on the map.",
    ],
    previewImage: require("../../assets/slugnav-classes-preview.png"),
    actionLabel: "Go to Classes",
    actionTarget: "/classes",
  },
  {
    id: "map-search",
    icon: "map-search-outline",
    title: "2. Search on the campus map",
    summary:
      "Use the Map screen to locate classrooms and essential campus spots.",
    bullets: [
      "Type a class code, building name, or amenity into the search bar.",
      "Filter by category (classrooms, bathrooms, water fountains, and more) or enable Near me.",
      "Select a result to center the map pin and view location details.",
    ],
    guestNote:
      "Community comments, likes/votes, and uploaded place photos require a UCSC sign-in and are not displayed in preview mode.",
    previewImage: require("../../assets/slugnav-map-preview.png"),
    actionLabel: "Go to Map",
    actionTarget: "/",
  },
  {
    id: "routes",
    icon: "walk",
    title: "3. Plan walking routes",
    summary:
      "See how long it takes to walk across campus between classes or buildings.",
    bullets: [
      "Tap Get route next to the map search bar.",
      "Choose your starting location (or current GPS location) and destination.",
      "Follow the walking path and estimated travel time on the map.",
    ],
  },
  {
    id: "community-settings",
    icon: "bell-ring-outline",
    title: "4. Reminders & campus community",
    summary:
      "Stay on schedule with departure alerts and contribute helpful spots.",
    bullets: [
      "Open Settings to turn on class reminders before your lectures start.",
      "After signing in, use Add place on the map, upload photos, or leave helpful feedback.",
      "Earn points for verified contributions and check the Campus Leaderboard.",
    ],
    guestNote:
      "Sign in with your @ucsc.edu Google account to unlock comments, likes, photo uploads, reminders, and leaderboard rankings.",
    previewImage: require("../../assets/slugnav-leaderboard-preview.png"),
    actionLabel: "Open Settings",
    actionTarget: "/settings",
  },
];
/* eslint-enable @typescript-eslint/no-require-imports */

type Props = {
  visible: boolean;
  authenticated: boolean;
  stepIndex?: number;
  onStepChange?: (index: number) => void;
  onClose: () => void;
  onComplete?: () => void;
  onNavigate?: (target: WalkthroughTarget) => void;
  onAction?: (target: WalkthroughTarget) => void;
};

export default function WalkthroughModal({
  visible,
  authenticated,
  stepIndex: controlledStepIndex,
  onStepChange,
  onClose,
  onComplete,
  onNavigate,
  onAction,
}: Props) {
  const [internalStepIndex, setInternalStepIndex] = useState(0);
  const isControlled = controlledStepIndex !== undefined;
  const rawStepIndex = isControlled ? controlledStepIndex : internalStepIndex;
  const stepIndex = Math.max(0, Math.min(STEPS.length - 1, rawStepIndex));

  useEffect(() => {
    if (visible && !isControlled) setInternalStepIndex(0);
  }, [visible, isControlled]);

  if (!visible) return null;

  const step = STEPS[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === STEPS.length - 1;

  function updateStep(next: number) {
    const clamped = Math.max(0, Math.min(STEPS.length - 1, next));
    if (isControlled) {
      onStepChange?.(clamped);
    } else {
      setInternalStepIndex(clamped);
    }
  }

  function handleDismiss() {
    onComplete?.();
    onClose();
  }

  function handleAction(target: WalkthroughTarget) {
    if (onAction) {
      onAction(target);
      return;
    }
    onComplete?.();
    onClose();
    onNavigate?.(target);
  }

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={handleDismiss}
    >
      <View style={styles.overlay}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.iconBadge}>
                <Icon name={step.icon} size={22} color={colors.primary} />
              </View>
              <View style={styles.headerText}>
                <Text style={styles.stepCount}>
                  Step {stepIndex + 1} of {STEPS.length}
                  {!authenticated ? " · Preview" : ""}
                </Text>
                <Text accessibilityRole="header" style={typography.title}>
                  {step.title}
                </Text>
              </View>
            </View>
            <Button
              title="Skip"
              variant="quiet"
              accessibilityLabel="Skip walkthrough"
              onPress={handleDismiss}
            />
          </View>

          <ScrollView contentContainerStyle={styles.body}>
            <Text style={typography.body}>{step.summary}</Text>

            <View style={styles.bullets}>
              {step.bullets.map((bullet) => (
                <View key={bullet} style={styles.bulletRow}>
                  <Text style={styles.bulletDot}>•</Text>
                  <Text style={styles.bulletText}>{bullet}</Text>
                </View>
              ))}
            </View>

            {!authenticated && step.guestNote && (
              <View style={styles.noticeBox}>
                <Icon name="lock-outline" size={18} color={colors.primary} />
                <Text style={styles.noticeText}>{step.guestNote}</Text>
              </View>
            )}

            {step.previewImage && (
              <View style={styles.previewWrap}>
                <Image
                  source={step.previewImage}
                  style={styles.previewImage}
                  resizeMode="contain"
                  accessible={false}
                />
              </View>
            )}

            {authenticated &&
              step.actionLabel &&
              step.actionTarget &&
              (onAction || onNavigate) && (
                <Button
                  title={step.actionLabel}
                  variant="secondary"
                  onPress={() => handleAction(step.actionTarget!)}
                />
              )}

            {!authenticated && isLast && (onAction || onNavigate) && (
              <Button
                title="Go to Sign In"
                variant="secondary"
                onPress={() => handleAction("/login")}
              />
            )}
          </ScrollView>

          <View style={styles.footer}>
            <View style={styles.dots} accessible={false}>
              {STEPS.map((item, idx) => (
                <View
                  key={item.id}
                  style={[styles.dot, idx === stepIndex && styles.dotActive]}
                />
              ))}
            </View>
            <View style={styles.navButtons}>
              <Button
                title="Back"
                variant="quiet"
                disabled={isFirst}
                onPress={() => updateStep(stepIndex - 1)}
              />
              {isLast ? (
                <Button title="Done" onPress={handleDismiss} />
              ) : (
                <Button
                  title="Next"
                  onPress={() => updateStep(stepIndex + 1)}
                />
              )}
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.45)",
    justifyContent: "center",
    padding: 16,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    width: "100%",
    maxWidth: 520,
    maxHeight: "88%",
    alignSelf: "center",
    overflow: "hidden",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerLeft: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.secondary,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1, gap: 2 },
  stepCount: {
    ...typography.detail,
    color: colors.primary,
    fontWeight: "600",
  },
  body: {
    padding: 16,
    gap: 14,
  },
  bullets: { gap: 8 },
  bulletRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  bulletDot: {
    ...typography.body,
    color: colors.primary,
    fontWeight: "700",
  },
  bulletText: {
    ...typography.body,
    flex: 1,
  },
  noticeBox: {
    ...surfaces.card,
    backgroundColor: colors.secondary,
    borderColor: colors.border,
    padding: 12,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
  },
  noticeText: {
    ...typography.detail,
    color: colors.text,
    flex: 1,
  },
  previewWrap: {
    alignItems: "center",
    backgroundColor: colors.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  previewImage: {
    width: "100%",
    height: 180,
  },
  footer: {
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    gap: 12,
  },
  dots: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.border,
  },
  dotActive: {
    backgroundColor: colors.primary,
    width: 18,
  },
  navButtons: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
  },
});
