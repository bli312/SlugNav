import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Button from "../../ui/Button";
import { typography } from "../../ui/theme";
import { weekdays } from "./manualClass";

type Props = {
  days: number[];
  meetingNumber: number;
  disabled: boolean;
  onChange: (days: number[]) => void;
};

export default function WeekdayPicker({
  days,
  meetingNumber,
  disabled,
  onChange,
}: Props) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>Days</Text>
      <View style={styles.days}>
        {weekdays.map((day, i) => {
          const checked = days.includes(i + 1);
          return (
            <Button
              key={day}
              title={day}
              variant={checked ? "primary" : "secondary"}
              accessibilityRole="checkbox"
              disabled={disabled}
              accessibilityLabel={`${day}, meeting ${meetingNumber}`}
              accessibilityState={{ checked, disabled }}
              style={styles.day}
              onPress={() =>
                onChange(
                  checked
                    ? days.filter((value) => value !== i + 1)
                    : [...days, i + 1],
                )
              }
            />
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 8 },
  label: typography.body,
  days: { flexDirection: "row", gap: 4 },
  day: { flex: 1, paddingHorizontal: 0 },
});
