import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Button from "../../ui/Button";
import { colors, surfaces, typography } from "../../ui/theme";
import { termLabel } from "./classData";
import type { ClassView, Class, ClassError } from "./types.ts";

type Props = {
  item: Class;
  view: ClassView;
  pending: boolean;
  onPress: () => void;
  error: ClassError | null;
};

export default function ClassCard({
  item,
  view,
  pending,
  onPress,
  error,
}: Props) {
  const removing = view === "schedule";
  const saved = !removing && item.saved;
  let label = removing ? "Remove" : "Save";
  if (pending) label = removing ? "Removing…" : "Saving…";
  if (saved) label = "Saved";

  return (
    <View style={styles.card}>
      {item.courseCode && (
        <Text style={styles.courseCode}>{item.courseCode}</Text>
      )}
      <Text style={styles.title}>{item.title}</Text>
      {item.term != null && (
        <Text style={styles.detail}>{termLabel(item.term)}</Text>
      )}
      {item.instructor && <Text style={styles.detail}>{item.instructor}</Text>}
      {item.ownerId && (
        <Text style={styles.detail}>Manual class · Only you</Text>
      )}
      {item.meetings.length ? (
        item.meetings.map((meeting, index) => (
          <View key={index}>
            <Text style={styles.location}>
              {meeting.location || "Location TBA"}
            </Text>
            <Text style={styles.detail}>
              {[meeting.days, meeting.time].filter(Boolean).join(" · ") ||
                "Meeting time TBA"}
            </Text>
          </View>
        ))
      ) : (
        <Text style={styles.detail}>Meeting details TBA</Text>
      )}
      {removing && item.ownerId && (
        <Text style={styles.detail}>
          Removing this class deletes its private details.
        </Text>
      )}
      <Button
        title={label}
        variant="secondary"
        style={styles.action}
        disabled={saved || pending}
        onPress={onPress}
      />
      {error?.classId === item.id && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error.message}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: surfaces.card,
  courseCode: typography.title,
  title: { ...typography.body, marginTop: 2 },
  location: { ...typography.body, marginTop: 8, fontWeight: "600" },
  detail: { ...typography.detail, marginTop: 2 },
  error: { ...typography.detail, color: colors.error, marginTop: 8 },
  action: { alignSelf: "flex-start", marginTop: 12 },
});
