import { StyleSheet } from "react-native";

export const colors = {
  primary: "#174B35",
  secondary: "#EAF3ED",
  text: "#1D2E24",
  muted: "#526259",
  border: "#D7DFD8",
  background: "#F6F8F5",
  surface: "#FFFFFF",
  error: "#A12828",
};

// Use the platform's system font throughout; no extra font download is needed.
export const typography = StyleSheet.create({
  heading: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "700",
    color: colors.text,
  },
  title: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: "600",
    color: colors.text,
  },
  body: { fontSize: 15, lineHeight: 22, color: colors.text },
  detail: { fontSize: 14, lineHeight: 20, color: colors.muted },
});

export const surfaces = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: 8,
    padding: 16,
  },
  input: {
    ...typography.body,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
});
