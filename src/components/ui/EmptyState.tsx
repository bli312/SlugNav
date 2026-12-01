import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { typography } from "./theme";

export default function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { padding: 24, gap: 8, alignItems: "center" },
  title: { ...typography.title, textAlign: "center" },
  description: { ...typography.detail, textAlign: "center" },
});
