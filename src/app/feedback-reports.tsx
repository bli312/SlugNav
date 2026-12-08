import { Stack, useRouter } from "expo-router";
import React from "react";
import { Pressable, Text } from "react-native";

import FeedbackReportsScreen from "@/components/places/FeedbackReportsScreen";
import { colors } from "@/components/ui/theme";

export default function FeedbackReportsRoute() {
  const router = useRouter();
  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: "Feedback and Reports",
          headerBackVisible: false,
          headerLeft: () => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back to map"
              onPress={() => {
                if (router.canGoBack()) {
                  router.back();
                } else {
                  router.replace("/");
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
      <FeedbackReportsScreen
        onViewPlaceOnMap={(placeId) =>
          router.push({ pathname: "/", params: { placeId: String(placeId) } })
        }
      />
    </>
  );
}
