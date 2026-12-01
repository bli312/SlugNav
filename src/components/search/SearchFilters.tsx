import React, { useState } from "react";
import { Keyboard, StyleSheet, Text, View } from "react-native";
import Button from "../ui/Button";
import Choice from "../ui/Choice";
import Sheet from "../ui/Sheet";
import { typography } from "../ui/theme";
import { NEARBY_RADIUS_FEET } from "../places/nearby";
import { searchCategories, type SearchCategory } from "./searchResults";

type Props = {
  selected: SearchCategory[];
  onChange: (categories: SearchCategory[]) => void;
  nearMe: boolean;
  onNearMeChange: (nearMe: boolean) => void;
  // Related actions stay visible when the category choices are collapsed.
  children?: React.ReactNode;
};

export default function SearchFilters({
  selected,
  onChange,
  nearMe,
  onNearMeChange,
  children,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const categories = Object.keys(searchCategories) as SearchCategory[];
  const allSelected = selected.length === categories.length;
  return (
    <View style={styles.container}>
      <View style={styles.toolbar}>
        <Button
          title={`${allSelected ? "Filters" : `Filters (${selected.length}/${categories.length})`}${nearMe ? " · Near me" : ""}`}
          variant="secondary"
          accessibilityState={{ expanded }}
          onPress={() => {
            Keyboard.dismiss();
            setExpanded(!expanded);
          }}
        />
        {children}
      </View>
      <Sheet
        visible={expanded}
        title="Filters"
        closeLabel="Close filters"
        onClose={() => setExpanded(false)}
      >
        <View style={styles.toolbar}>
          <Text style={styles.heading}>Categories</Text>
          <Button
            title="Select all"
            variant="quiet"
            disabled={allSelected}
            onPress={() => onChange(categories)}
          />
        </View>
        <View style={styles.filters}>
          {categories.map((category) => {
            const checked = selected.includes(category);
            return (
              <Choice
                key={category}
                label={searchCategories[category]}
                checked={checked}
                onPress={() =>
                  onChange(
                    checked
                      ? selected.filter((item) => item !== category)
                      : [...selected, category],
                  )
                }
                style={styles.option}
              />
            );
          })}
        </View>
        <Text style={styles.heading}>Distance</Text>
        <Choice
          role="radio"
          label="All places"
          checked={!nearMe}
          onPress={() => onNearMeChange(false)}
        />
        <Choice
          role="radio"
          label={`Near me (within ${NEARBY_RADIUS_FEET.toLocaleString("en-US")} ft)`}
          checked={nearMe}
          onPress={() => onNearMeChange(true)}
        />
        <Text style={typography.detail}>
          Category and distance filters apply together to search results. Near
          me only includes mapped places, using straight-line distance.
        </Text>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8 },
  toolbar: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
  },
  heading: { ...typography.title, flexGrow: 1 },
  filters: { flexDirection: "row", flexWrap: "wrap", columnGap: 12 },
  option: { flexBasis: "45%", flexGrow: 1 },
});
