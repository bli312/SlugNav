import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, View } from "react-native";
import React from "react";
import { colors } from "@/components/ui/theme";

import { useSupabaseAutoRefresh } from "@/hooks/use-supabase-auto-refresh";
import { AuthProvider, useAuth } from "@/providers/auth-provider";
import { PointsToastProvider } from "@/components/leaderboard/PointsToast";
import { ReminderProvider } from "@/providers/reminder-provider";
import { WalkthroughProvider } from "@/providers/walkthrough-provider";

export default function RootLayout() {
  return (
    <AuthProvider>
      <ReminderProvider>
        <PointsToastProvider>
          <WalkthroughProvider>
            <RootNavigator />
          </WalkthroughProvider>
        </PointsToastProvider>
      </ReminderProvider>
    </AuthProvider>
  );
}

function RootNavigator() {
  useSupabaseAutoRefresh();
  const { session, loading } = useAuth();

  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: "center",
          backgroundColor: "#F6F8F5",
        }}
      >
        <ActivityIndicator
          accessibilityLabel="Restoring your session"
          color="#174B35"
        />
      </View>
    );
  }

  return (
    <>
      <StatusBar style="dark" />
      <Stack
        screenOptions={{
          headerShown: false,
          headerTintColor: colors.primary,
          headerStyle: { backgroundColor: colors.surface },
          headerTitleStyle: { fontSize: 18, fontWeight: "600" },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: colors.background },
        }}
      >
        <Stack.Protected guard={Boolean(session)} redirectTo="/login">
          <Stack.Screen name="index" />
          <Stack.Screen name="classes" />
          <Stack.Screen name="feedback-reports" />
          <Stack.Screen name="my-photos" />
          <Stack.Screen name="leaderboard" />
          <Stack.Screen name="settings" />
        </Stack.Protected>
        <Stack.Protected guard={!session}>
          <Stack.Screen name="login" />
        </Stack.Protected>
        <Stack.Screen name="about" />
        <Stack.Screen name="auth/callback" />
      </Stack>
    </>
  );
}
