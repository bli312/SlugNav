import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, View } from "react-native";
import Button from "../ui/Button";
import LeafletDisplay from "../leaflet/LeafletDisplay";
import type Marker from "../leaflet/LeafletMarker";
import type { MapLocation } from "../leaflet/mapLocation";
import type { WalkingRoute } from "../../lib/walkingRoute";
import AddPlaceForm from "./AddPlaceForm";
import type { Place } from "./places";

type Props = {
  markers: Marker[];
  userLocation?: MapLocation | null;
  route?: WalkingRoute["geometry"] | null;
  // Hides the map (and Add place) so children can fill the screen, such as
  // full-screen search results. The map stays loaded, so it doesn't reload.
  mapHidden?: boolean;
  onPlaceAdded: (place: Place) => void;
  children?: React.ReactNode;
};

export default function PlaceMap({
  markers,
  userLocation,
  route,
  mapHidden = false,
  onPlaceAdded,
  children,
}: Props) {
  const [adding, setAdding] = useState(false);
  const [location, setLocation] = useState<MapLocation | null>(null);

  function finish(place?: Place) {
    setAdding(false);
    setLocation(null);
    if (place) onPlaceAdded(place);
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      {!adding && children}
      <View
        testID="map-area"
        style={mapHidden ? styles.hidden : styles.mapArea}
      >
        <LeafletDisplay
          markers={markers}
          onLocationSelect={adding ? setLocation : undefined}
          userLocation={userLocation}
          route={route}
        />
      </View>
      {mapHidden ? null : adding ? (
        <AddPlaceForm
          location={location}
          onSaved={finish}
          onCancel={() => finish()}
        />
      ) : (
        <Button
          title="Add place"
          variant="secondary"
          style={styles.addButton}
          onPress={() => setAdding(true)}
        />
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  mapArea: { flex: 1 },
  hidden: { display: "none" },
  addButton: { margin: 12 },
});
