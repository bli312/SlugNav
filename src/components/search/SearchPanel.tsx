import React from "react";
import { Keyboard, StyleSheet, Text, View } from "react-native";
import type { Class } from "../classes/class_list/types";
import type { SearchFilterState } from "./useSearchFilters";
import { distanceMeters } from "../places/nearby";
import type { Place } from "../places/places";
import { searchResults } from "./searchResults";
import { formatDistance } from "./explore";
import Searchbar from "./Searchbar";
import SearchFilters from "./SearchFilters";
import FlatListSearch from "./FlatListSearch";
import Button from "../ui/Button";
import { colors, typography } from "../ui/theme";

type Props = {
  classes: Class[];
  filters: SearchFilterState;
  query: string;
  onQueryChange: (query: string) => void;
  onFocus?: () => void;
  loading: boolean;
  error: string | null;
  open: boolean;
  onSelect: (place: Place) => void;
  onClose: () => void;
  closeLabel?: string;
  children?: React.ReactNode;
};

export default function SearchPanel({
  classes,
  filters,
  query,
  onQueryChange,
  onFocus,
  loading,
  error,
  open,
  onSelect,
  onClose,
  closeLabel = "Back to map",
  children,
}: Props) {
  const results = searchResults(
    classes,
    filters.places,
    query,
    filters.categories,
  )
    .filter((result) => !filters.nearMe || result.place)
    .map((result) => ({
      ...result,
      detail:
        result.place && filters.nearMe && filters.location.status === "found"
          ? `${result.detail} · ${formatDistance(distanceMeters(filters.location.location, result.place))}`
          : result.detail,
    }));
  const message = loading
    ? "Loading search results…"
    : error || filters.locationMessage;
  return (
    <View style={open ? styles.open : undefined}>
      <View style={styles.controls}>
        <Searchbar
          search={query}
          placeholder="Search classes and places"
          onSearchChange={onQueryChange}
          onFocus={onFocus}
        />
        <SearchFilters
          selected={filters.categories}
          onChange={filters.setCategories}
          nearMe={filters.nearMe}
          onNearMeChange={filters.setNearMe}
        >
          {children}
        </SearchFilters>
      </View>
      {open && (
        <View style={styles.resultsHeader}>
          <Text style={typography.detail}>
            {message
              ? "Search results"
              : `${results.length} ${results.length === 1 ? "result" : "results"}`}
          </Text>
          <Button
            title={closeLabel}
            variant="quiet"
            onPress={() => {
              Keyboard.dismiss();
              onClose();
            }}
          />
        </View>
      )}
      {message && (open || filters.nearMe) && (
        <Text
          accessibilityRole={
            loading || filters.location.status === "finding"
              ? undefined
              : "alert"
          }
          style={styles.message}
        >
          {message}
        </Text>
      )}
      {open && !message && (
        <FlatListSearch results={results} onSelect={onSelect} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  open: { flex: 1 },
  controls: { padding: 12, gap: 8, backgroundColor: colors.surface },
  resultsHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
  },
  message: { ...typography.detail, padding: 12 },
});
