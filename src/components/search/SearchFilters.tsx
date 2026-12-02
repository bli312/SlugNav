import React, { useState } from "react";
import { Keyboard, StyleSheet, Text, View } from "react-native";
import Button from "../ui/Button";
import Choice from "../ui/Choice";
import Sheet from "../ui/Sheet";
import { typography } from "../ui/theme";
import { NEARBY_RADIUS_FEET } from "../places/nearby";
import { CURRENT_TERM, termLabel } from "../classes/class_list/classData";
import type { Class } from "../classes/class_list/types";
import type { SearchFilterState } from "./useSearchFilters";
import { searchCategories, type SearchCategory } from "./searchResults";

type Props = {
  classes: Class[];
  term: number | null;
  onTermChange: (term: number | null) => void;
  placeFilters?: Pick<
    SearchFilterState,
    "categories" | "setCategories" | "nearMe" | "setNearMe"
  >;
  // Related actions stay visible when the category choices are collapsed.
  children?: React.ReactNode;
};

export default function SearchFilters({
  classes,
  term,
  onTermChange,
  placeFilters,
  children,
}: Props) {
  const [expanded, setExpanded] = useState(false);
  const categories = Object.keys(searchCategories) as SearchCategory[];
  const allSelected = placeFilters?.categories.length === categories.length;
  const terms = [
    ...new Set([
      CURRENT_TERM,
      ...classes.flatMap((item) => (item.term === null ? [] : [item.term])),
    ]),
  ].sort((a, b) => b - a);
  const categorySummary =
    placeFilters && !allSelected
      ? ` (${placeFilters.categories.length}/${categories.length})`
      : "";
  return (
    <View style={styles.container}>
      <View style={styles.toolbar}>
        <Button
          title={`Filters${categorySummary}${placeFilters?.nearMe ? " · Near me" : ""}`}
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
        <Text style={styles.heading}>Class term</Text>
        {[null, ...terms].map((value) => (
          <Choice
            key={value ?? "all"}
            role="radio"
            label={value === null ? "All terms" : termLabel(value)}
            checked={term === value}
            onPress={() => onTermChange(value)}
          />
        ))}
        {placeFilters && (
          <>
            <View style={styles.toolbar}>
              <Text style={styles.heading}>Categories</Text>
              <Button
                title="Select all"
                variant="quiet"
                disabled={allSelected}
                onPress={() => placeFilters.setCategories(categories)}
              />
            </View>
            <View style={styles.filters}>
              {categories.map((category) => {
                const checked = placeFilters.categories.includes(category);
                return (
                  <Choice
                    key={category}
                    label={searchCategories[category]}
                    checked={checked}
                    onPress={() =>
                      placeFilters.setCategories(
                        checked
                          ? placeFilters.categories.filter(
                              (item) => item !== category,
                            )
                          : [...placeFilters.categories, category],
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
              checked={!placeFilters.nearMe}
              onPress={() => placeFilters.setNearMe(false)}
            />
            <Choice
              role="radio"
              label={`Near me (within ${NEARBY_RADIUS_FEET.toLocaleString("en-US")} ft)`}
              checked={placeFilters.nearMe}
              onPress={() => placeFilters.setNearMe(true)}
            />
            <Text style={typography.detail}>
              Category and distance filters apply together to search results.
              Near me only includes mapped places, using straight-line distance.
            </Text>
          </>
        )}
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
