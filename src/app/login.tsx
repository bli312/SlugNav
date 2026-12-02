import React from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialDesignIcons as Icon } from "@react-native-vector-icons/material-design-icons";

import { isSupabaseConfigured } from "@/lib/supabase";
import { useAuth } from "@/providers/auth-provider";

import LoginButton from "@/components/login_page/LoginButton";
import LandingImages from "@/components/login_page/LandingImages";

export default function LoginScreen() {
  const { signIn, busy, error } = useAuth();
  const configured = isSupabaseConfigured();

  return (
    <SafeAreaView style={styles.screen}>
      <View style={styles.content}>
        <View style={{ flexDirection: "row", gap: 5 }}>
          <Icon name={"navigation-variant-outline"} size={25} color="#174B35" />
          <Text style={styles.wordmark}>SlugNav</Text>
        </View>
        <Text style={styles.title}>Your campus, on the palm of your hand.</Text>
        <Text style={styles.description}>
          Accessing your class information and locations has never been easier!
        </Text>
        <LoginButton signIn={signIn} configured={configured} busy={busy} />
        {busy && (
          <ActivityIndicator accessibilityLabel="Signing in" color="#174B35" />
        )}
        <Text style={styles.note}>Available to only UCSC Google Accounts.</Text>
        {error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
        {!configured && (
          <Text style={styles.note}>
            Sign-in is not configured in this app yet.
          </Text>
        )}
      </View>
      <LandingImages />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 2,
    backgroundColor: "#F6F8F5",
  },
  content: {
    flex: 1,
    justifyContent: "center",
    alignSelf: "center",
    width: "100%",
    maxWidth: 480,
    paddingLeft: 32,
    paddingRight: 32,
    gap: 15,
  },
  wordmark: {
    flexDirection: "row",
    color: "#174B35",
    fontSize: 28,
    fontWeight: "700",
  },
  title: {
    color: "#1D2E24",
    fontSize: 36,
    fontWeight: "700",
  },
  description: {
    color: "#526259",
    fontSize: 18,
    lineHeight: 26,
  },
  note: {
    color: "#526259",
    fontSize: 14,
    fontWeight: "bold",
    lineHeight: 21,
  },
  error: {
    color: "#A12828",
    fontSize: 15,
    lineHeight: 22,
  },
});
