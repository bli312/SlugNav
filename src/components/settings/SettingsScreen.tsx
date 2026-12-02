import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import Button from "../ui/Button";
import { colors, surfaces, typography } from "../ui/theme";
import { useReminders } from "@/providers/reminder-provider";

export default function SettingsScreen() {
  const { settings, loading, canSave, saveSettings } = useReminders();
  const [enabled, setEnabled] = useState(false);
  const [minutes, setMinutes] = useState("30");
  const [validation, setValidation] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const edited = useRef(false);
  const native = Platform.OS !== "web";
  const disabled = loading || !canSave;
  useEffect(() => {
    if (!settings) {
      edited.current = false;
      setEnabled(false);
      setMinutes("30");
      setValidation(null);
      setSaved(false);
    } else if (!edited.current) {
      // A background refresh must not discard an unsaved or failed-save draft.
      setEnabled(settings.enabled);
      setMinutes(String(settings.minutesBefore));
    }
  }, [settings]);

  async function save() {
    setSaved(false);
    const value = Number(minutes.trim());
    if (
      !/^\d+$/.test(minutes.trim()) ||
      !Number.isSafeInteger(value) ||
      value <= 0
    ) {
      setValidation(
        "Enter a positive whole number of minutes within the supported range.",
      );
      return;
    }
    setValidation(null);
    const success = await saveSettings({ enabled, minutesBefore: value });
    if (success) edited.current = false;
    setSaved(success);
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text accessibilityRole="header" style={styles.title}>
        Notifications
      </Text>
      {!native && (
        <Text style={typography.detail}>
          You can save reminder preferences here. Notifications are delivered on
          iOS and Android.
        </Text>
      )}
      <View style={styles.row}>
        <Text style={typography.body}>Class reminders</Text>
        <Switch
          accessibilityLabel="Notifications"
          trackColor={{ false: colors.border, true: colors.primary }}
          value={enabled}
          disabled={disabled}
          accessibilityState={{ disabled, checked: enabled }}
          onValueChange={(value) => {
            edited.current = true;
            setEnabled(value);
            setSaved(false);
          }}
        />
      </View>
      <Text style={typography.body}>Minutes before class</Text>
      <TextInput
        accessibilityLabel="Minutes before class"
        keyboardType="number-pad"
        value={minutes}
        editable={!disabled}
        accessibilityState={{ disabled }}
        style={surfaces.input}
        onChangeText={(value) => {
          edited.current = true;
          setMinutes(value);
          setSaved(false);
        }}
      />
      {validation && (
        <Text accessibilityRole="alert" style={styles.error}>
          {validation}
        </Text>
      )}
      {loading && (
        <ActivityIndicator
          color={colors.primary}
          accessibilityLabel="Updating notification settings"
        />
      )}
      <Button
        title="Save settings"
        disabled={disabled}
        onPress={() => void save()}
      />
      {saved && (
        <Text style={typography.body} accessibilityLiveRegion="polite">
          Settings saved.
        </Text>
      )}
      <Text style={typography.detail}>
        Preferences apply to your account. Other devices update when you next
        open or return to SlugNav.
      </Text>
      <Text style={typography.detail}>
        Reminders repeat weekly, including breaks, until you change your
        schedule or turn them off. Class times are Pacific.
        {Platform.OS === "android" &&
          " Reopen SlugNav after a time zone or daylight saving change to refresh reminders."}{" "}
        Your phone's notification settings may delay or silence alerts.
      </Text>
    </ScrollView>
  );
}
const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 16,
    backgroundColor: colors.background,
    flexGrow: 1,
  },
  title: typography.heading,
  row: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  error: { ...typography.detail, color: colors.error },
});
