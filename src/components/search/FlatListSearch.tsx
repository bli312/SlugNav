import React from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import ListRow from "../ui/ListRow";
import { colors, typography } from "../ui/theme";
import type { Place } from "../places/places";
import type { SearchResult } from "./searchResults";

interface FlatListSearchProps {
  results: SearchResult[];
  onSelect: (place: Place) => void;
}

export default function FlatListSearch({
  results,
  onSelect,
}: FlatListSearchProps) {
  return (
    <FlatList
      data={results}
      keyExtractor={(item) => item.key}
      keyboardShouldPersistTaps="handled"
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole={item.place ? "button" : undefined}
          accessible={Boolean(item.place)}
          accessibilityLabel={`${item.title} ${item.detail}`}
          accessibilityHint={item.place ? "Show on map" : undefined}
          disabled={!item.place}
          onPress={() => item.place && onSelect(item.place)}
        >
          <ListRow>
            <View style={styles.item}>
              <Text style={styles.title}>{item.title}</Text>
              <Text style={styles.detail}>{item.detail}</Text>
              {!item.place && (
                <Text style={styles.detail}>Map location unavailable</Text>
              )}
            </View>
            {item.place && (
              <Text aria-hidden style={styles.chevron}>
                ›
              </Text>
            )}
          </ListRow>
        </Pressable>
      )}
      ListEmptyComponent={
        <Text style={styles.detail}>No matching results.</Text>
      }
      style={styles.listContainer}
    />
  );
}

const styles = StyleSheet.create({
  listContainer: {
    flex: 1,
    paddingHorizontal: 12,
    backgroundColor: colors.background,
  },
  item: { flex: 1, minHeight: 44, justifyContent: "center", gap: 2 },
  title: typography.title,
  detail: typography.detail,
  chevron: { fontSize: 24, color: colors.primary },
});
