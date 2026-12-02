import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Button from "../ui/Button";
import ListRow from "../ui/ListRow";
import { colors, typography } from "../ui/theme";
import {
  formatPlaceReportSummary,
  placeTypes,
  REPORT_WARNING_THRESHOLD,
  type Place,
  type PlaceReportSummary,
} from "../places/places";

type Props = {
  place: Place;
  reportSummary?: PlaceReportSummary;
  onFeedback: () => void;
};

export default function SelectedPlaceCard({
  place,
  reportSummary,
  onFeedback,
}: Props) {
  const flagged =
    Boolean(reportSummary) &&
    reportSummary!.totalReports >= REPORT_WARNING_THRESHOLD;

  return (
    <ListRow style={styles.container}>
      <View style={styles.details}>
        <Text style={styles.title}>{place.name}</Text>
        <Text style={styles.subtitle}>{placeTypes[place.type]}</Text>
        {flagged && (
          <Text style={styles.warningText}>
            {formatPlaceReportSummary(reportSummary!)}
          </Text>
        )}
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
  warningText: {
    ...typography.detail,
    color: colors.error,
    marginTop: 2,
  },
});
