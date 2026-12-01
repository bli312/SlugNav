import React, { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import { getSupabase } from "@/lib/supabase";
import Button from "../ui/Button";
import { colors, surfaces, typography } from "../ui/theme";
import { updateDisplayName } from "./leaderboard";

type Props = {
  userId: string;
  displayName: string;
  onUpdated: (nextName: string) => void;
  compact?: boolean;
};

export default function DisplayNameEditor({
  userId,
  displayName,
  onUpdated,
  compact = false,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [nameInput, setNameInput] = useState(displayName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) {
      setNameInput(displayName);
    }
  }, [displayName, editing]);

  async function handleSave() {
    setError(null);
    setSaving(true);
    try {
      const updated = await updateDisplayName(getSupabase(), userId, nameInput);
      onUpdated(updated);
      setEditing(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update display name.",
      );
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <View style={styles.editSection}>
        <TextInput
          accessibilityLabel="Enter display name"
          maxLength={32}
          onChangeText={setNameInput}
          placeholder="Choose a display name"
          style={surfaces.input}
          placeholderTextColor={colors.muted}
          value={nameInput}
        />
        {error && (
          <Text accessibilityRole="alert" style={styles.errorText}>
            {error}
          </Text>
        )}
        <View style={styles.buttonsRow}>
          <Button
            title={saving ? "Saving…" : "Save name"}
            accessibilityLabel="Save display name"
            disabled={saving}
            onPress={() => void handleSave()}
          />
          <Button
            title="Cancel"
            variant="secondary"
            accessibilityLabel="Cancel editing display name"
            disabled={saving}
            onPress={() => {
              setNameInput(displayName);
              setEditing(false);
              setError(null);
            }}
          />
        </View>
      </View>
    );
  }

  if (compact) {
    return (
      <View style={styles.compactRow}>
        <Text style={typography.detail}>Posting as: {displayName}</Text>
        <Button
          title="Edit name"
          variant="quiet"
          accessibilityLabel="Change your display name"
          onPress={() => setEditing(true)}
        />
      </View>
    );
  }

  return (
    <Button
      title="Edit display name"
      variant="secondary"
      accessibilityLabel="Change your display name"
      onPress={() => setEditing(true)}
    />
  );
}

const styles = StyleSheet.create({
  editSection: {
    gap: 8,
    marginTop: 4,
  },
  errorText: {
    ...typography.detail,
    color: colors.error,
  },
  buttonsRow: {
    flexDirection: "row",
    gap: 8,
    justifyContent: "flex-end",
  },
  compactRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
});
