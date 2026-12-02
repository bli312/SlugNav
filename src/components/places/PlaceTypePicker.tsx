import React from "react";
import { StyleSheet, View } from "react-native";
import Choice from "../ui/Choice";
import { studentPlaceTypes } from "./places";

type Props = {
  value: string;
  disabled: boolean;
  onChange: (type: string) => void;
};

export default function PlaceTypePicker({ value, disabled, onChange }: Props) {
  return (
    <View style={styles.options}>
      {Object.entries(studentPlaceTypes).map(([type, label]) => (
        <Choice
          key={type}
          label={label}
          role="radio"
          checked={value === type}
          disabled={disabled}
          onPress={() => onChange(type)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  options: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
