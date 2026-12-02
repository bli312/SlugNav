import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Button from "../ui/Button";
import { colors, surfaces, typography } from "../ui/theme";
import type { WalkingRoute } from "../../lib/walkingRoute";
import type { Class } from "../classes/class_list/types";
import type { Place } from "../places/places";
import SearchPanel from "../search/SearchPanel";
import type { SearchFilterState } from "../search/useSearchFilters";
import useRoutePlanner, { type RouteField } from "./useRoutePlanner";

type Props = {
  classes: Class[];
  filters: SearchFilterState;
  destination: Place | null;
  loading: boolean;
  searchError: string | null;
  route: WalkingRoute | null;
  onRouteChange: (route: WalkingRoute | null) => void;
  onClose: () => void;
  editing: RouteField | null;
  onEdit: (field: RouteField | null) => void;
};

export default function RoutePlanner({
  classes,
  filters,
  destination,
  loading,
  searchError,
  route,
  onRouteChange,
  onClose,
  editing,
  onEdit,
}: Props) {
  const planner = useRoutePlanner(destination, onRouteChange, editing, onEdit);
  const values = {
    From: planner.startLabel || "Choose starting point",
    To: planner.destination?.name || "Choose destination",
  };

  if (editing)
    return (
      <SearchPanel
        classes={classes}
        filters={filters}
        query={planner.query}
        onQueryChange={planner.setQuery}
        loading={loading}
        error={searchError}
        open
        onSelect={planner.select}
        onClose={() => onEdit(null)}
        closeLabel="Back to route"
      >
        {editing === "From" && (
          <Button
            title="Current location"
            variant="secondary"
            disabled={!planner.currentLocation}
            onPress={() => planner.select("current")}
          />
        )}
      </SearchPanel>
    );

  return (
    <View style={styles.container}>
      {(["From", "To"] as const).map((field) => (
        <Pressable
          key={field}
          accessibilityRole="button"
          accessibilityLabel={field}
          disabled={planner.busy}
          onPress={() => planner.edit(field)}
          style={styles.field}
        >
          <Text style={styles.label}>{field}</Text>
          <Text style={styles.text}>{values[field]}</Text>
        </Pressable>
      ))}
      <View style={styles.buttons}>
        <Button title="Close route" variant="secondary" onPress={onClose} />
        <Button
          title="Get route"
          disabled={!planner.canRequest}
          onPress={planner.request}
        />
      </View>
      {planner.busy && (
        <Text style={typography.detail} accessibilityLiveRegion="polite">
          Getting route…
        </Text>
      )}
      {planner.error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {planner.error}
        </Text>
      )}
      {route && (
        <Text style={styles.label} accessibilityLiveRegion="polite">
          Estimated walk: {Math.ceil(route.durationSeconds / 60)} min
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 12, gap: 8 },
  field: surfaces.input,
  label: typography.title,
  text: typography.body,
  buttons: { flexDirection: "row", justifyContent: "space-between" },
  error: { ...typography.detail, color: colors.error },
});
