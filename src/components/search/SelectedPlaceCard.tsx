import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Button from "../ui/Button";
import ListRow from "../ui/ListRow";
import { typography } from "../ui/theme";
import { placeTypes, type Place } from "../places/places";

type Props = {
  place: Place;
  onFeedback: () => void;
};

export default function SelectedPlaceCard({ place, onFeedback }: Props) {
  return (
    <ListRow style={styles.container}>
      <View style={styles.details}>
        <Text style={styles.title}>{place.name}</Text>
        <Text style={styles.subtitle}>{placeTypes[place.type]}</Text>
      </View>
      <Button
        title="Feedback & Votes"
        variant="secondary"
        accessibilityLabel={`Feedback & Votes for ${place.name}`}
        onPress={onFeedback}
      />
    </ListRow>
  );
}

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 12,
    marginBottom: 8,
  },
  details: { flex: 1, marginRight: 8 },
  title: typography.title,
  subtitle: typography.detail,
});
