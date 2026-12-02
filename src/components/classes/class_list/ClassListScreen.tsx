import React, { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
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
import Tabs from "../../ui/Tabs";
import WeeklyCalendar from "../weekly-calendar/WeeklyCalendar";

export default function ClassListScreen() {
  const { session } = useAuth();
  return session ? (
    <ClassesForUser key={session.user.id} userId={session.user.id} />
  ) : null;
}

function ClassesForUser({ userId }: { userId: string }) {
  const {
    classes,
    loading,
    catalogLoading,
    loadCatalog,
    error,
    pendingIds,
    updateClass,
    addManualClass,
  } = useClasses(userId);
  const [view, setView] = useState<ClassView>("schedule");
  const [layout, setLayout] = useState<"calendar" | "list">("calendar");
  const [showManual, setShowManual] = useState(false);
  const [search, setSearch] = useState("");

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
  const filtered = classes.filter(
    (item) =>
      (view === "schedule"
        ? item.saved
        : !catalogLoading && item.ownerId === null) &&
      matchesClass(item, search),
  );
  const header = (
    <View style={styles.header}>
      <ClassListHeader
        view={view}
        onViewChange={(next) => {
          setView(next);
          if (next === "catalog") void loadCatalog();
        }}
        error={error}
        onAddManual={() => setShowManual(true)}
      />
      <Searchbar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search classes"
      />
      {view === "schedule" && (
        <Tabs
          options={[
            { value: "calendar", label: "Calendar view" },
            { value: "list", label: "List view" },
          ]}
          value={layout}
          onChange={setLayout}
        />
      )}
    </View>
  );
  const empty =
    view === "catalog" && catalogLoading ? (
      <ActivityIndicator
        color={colors.primary}
        accessibilityLabel="Loading classes"
      />
    ) : error ? undefined : (
      <Text style={styles.empty}>
        {search.trim()
          ? "No matching classes."
          : view === "schedule"
            ? "No saved classes yet."
            : "No classes available yet."}
      </Text>
    );
  if (view === "schedule" && layout === "calendar") {
    return (
      <ScrollView
        style={styles.screen}
        contentContainerStyle={[styles.list, styles.calendar]}
        keyboardShouldPersistTaps="handled"
      >
        {header}
        {filtered.length ? (
          <WeeklyCalendar
            classes={filtered}
            pendingIds={pendingIds}
            error={error}
            onRemove={(item) => void updateClass(item, true)}
          />
        ) : (
          empty
        )}
      </ScrollView>
    );
  }
  return (
    <FlatList
      style={styles.screen}
      data={filtered}
      keyExtractor={(item) => item.id}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={header}
      ListEmptyComponent={empty}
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
  calendar: { maxWidth: 1100 },
  empty: {
    ...typography.detail,
    paddingVertical: 20,
    textAlign: "center",
  },
});
