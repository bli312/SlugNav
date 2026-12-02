import { Stack, useRouter } from "expo-router";
import React from "react";
import { Pressable, Text } from "react-native";

import AboutScreen from "@/components/about/AboutScreen";
import { colors } from "@/components/ui/theme";
import { useOptionalAuth } from "@/providers/auth-provider";

export default function AboutRoute() {
  const router = useRouter();
  const auth = useOptionalAuth();
  const fallback = auth?.session ? "/" : "/login";

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: "About",
          headerBackVisible: false,
          headerLeft: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={() => {
                if (router.canGoBack()) {
                  router.back();
                } else {
                  router.replace(fallback);
                }
              }}
              style={{ paddingHorizontal: 12, paddingVertical: 6 }}
            >
              <Text
                style={{
                  color: colors.primary,
                  fontSize: 22,
                  fontWeight: "600",
                }}
              >
                ←
              </Text>
            </Pressable>
          ),
        }}
      />
      <AboutScreen />
    </>
  );
}
