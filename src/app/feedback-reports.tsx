import { Stack, useRouter } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text } from "react-native";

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
          headerRight: () => (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push("/my-photos")}
              style={styles.myPhotos}
            >
              <Text style={styles.myPhotosText}>My photos</Text>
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

const styles = StyleSheet.create({
  myPhotos: { paddingHorizontal: 12, paddingVertical: 6 },
  myPhotosText: { color: colors.primary, fontSize: 15, fontWeight: "600" },
});
