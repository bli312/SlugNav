import React, { useRef, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import Button from "../ui/Button";
import { colors, surfaces, typography } from "../ui/theme";
import { getSupabase } from "@/lib/supabase";
import type { MapLocation } from "../leaflet/mapLocation";
import { createPlace, type Place } from "./places";
import PlaceTypePicker from "./PlaceTypePicker";
import { usePointsToast } from "../leaderboard/PointsToast";

type Props = {
  location: MapLocation | null;
  onSaved: (place: Place) => void;
  onCancel: () => void;
};

export default function AddPlaceForm({ location, onSaved, onCancel }: Props) {
  const { showPointsToast } = usePointsToast();
  const [name, setName] = useState("");
  const [type, setType] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  async function save() {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(null);
    try {
      const savedPlace = await createPlace(getSupabase(), name, type, location);
      showPointsToast(50, `Added campus place: ${savedPlace.name}`);
      onSaved(savedPlace);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save the place.",
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <View style={styles.form}>
      <Text style={typography.detail}>
        Places you add are visible to all UCSC users.
      </Text>

      <Text style={typography.body}>
        {location
          ? "Location selected. Tap the map to move the pin."
          : "Tap the map to choose a location."}
      </Text>
      <TextInput
        accessibilityLabel="Place name"
        placeholder="Place name, e.g. Physical Sciences 114"
        style={styles.input}
        value={name}
        onChangeText={setName}
        editable={!busy}
      />
      <PlaceTypePicker value={type} disabled={busy} onChange={setType} />
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      <View style={styles.actions}>
        <Button
          title={busy ? "Saving…" : "Save place"}
          disabled={busy}
          onPress={() => void save()}
        />
        <Button
          title="Cancel"
          variant="secondary"
          disabled={busy}
          onPress={onCancel}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { padding: 12, gap: 8, backgroundColor: colors.background },
  input: surfaces.input,
  actions: { flexDirection: "row", justifyContent: "space-between" },
  error: { ...typography.detail, color: colors.error },
});
