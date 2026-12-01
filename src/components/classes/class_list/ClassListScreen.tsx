import React, { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useAuth } from "@/providers/auth-provider";
import ClassCard from "./ClassCard";
import ClassListHeader from "./ClassListHeader";
import ManualClassForm from "./ManualClassForm";
import useClasses from "./useClasses";
import type { ClassView } from "./types.ts";
import Searchbar from "../../search/Searchbar";
import { matchesClass } from "./classData";
import { colors, typography } from "../../ui/theme";

export default function ClassListScreen() {
  const { session } = useAuth();
  return session ? (
    <ClassesForUser key={session.user.id} userId={session.user.id} />
  ) : null;
}

function ClassesForUser({ userId }: { userId: string }) {
  const { classes, loading, error, pendingIds, updateClass, addManualClass } =
    useClasses(userId);
  const [view, setView] = useState<ClassView>("schedule");
  const [showManual, setShowManual] = useState(false);
  const [search, setSearch] = useState("");

  function handleViewChange(nextView: ClassView) {
    if (nextView === view) return;
    setView(nextView);
    setSearch("");
  }

  if (showManual) {
    return (
      <ManualClassForm
        onCancel={() => setShowManual(false)}
        onSave={async (draft) => {
          await addManualClass(draft);
          setShowManual(false);
        }}
      />
    );
  }
  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator
          color={colors.primary}
          accessibilityLabel="Loading classes"
        />
      </View>
    );
  }
  return (
    <FlatList
      style={styles.screen}
      data={classes.filter(
        (item) =>
          (view === "schedule" ? item.saved : item.ownerId === null) &&
          matchesClass(item, search),
      )}
      keyExtractor={(item) => item.id}
      contentContainerStyle={styles.list}
      ListHeaderComponent={
        <View style={styles.header}>
          <ClassListHeader
            view={view}
            onViewChange={handleViewChange}
            error={error}
            onAddManual={() => setShowManual(true)}
          />
          <Searchbar
            search={search}
            onSearchChange={setSearch}
            placeholder="Search classes"
          />
        </View>
      }
      ListEmptyComponent={
        error ? undefined : (
          <Text style={styles.empty}>
            {search.trim()
              ? "No matching classes."
              : view === "schedule"
                ? "No saved classes yet. Browse classes or add your own."
                : "No classes available yet."}
          </Text>
        )
      }
      renderItem={({ item }) => (
        <ClassCard
          item={item}
          view={view}
          pending={pendingIds.has(item.id)}
          onPress={() => void updateClass(item, view === "schedule")}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  header: { gap: 8 },
  screen: { flex: 1, backgroundColor: colors.background },
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
    backgroundColor: colors.background,
  },
  list: {
    padding: 16,
    gap: 12,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
  },
  empty: {
    ...typography.detail,
    paddingVertical: 20,
    textAlign: "center",
  },
});
