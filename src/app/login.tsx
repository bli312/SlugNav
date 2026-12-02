import React, { useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  Image,
  Pressable,
} from "react-native";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialDesignIcons as Icon } from "@react-native-vector-icons/material-design-icons";

import WalkthroughModal from "@/components/about/WalkthroughModal";
import Button from "@/components/ui/Button";
import { isSupabaseConfigured } from "@/lib/supabase";
import { useAuth } from "@/providers/auth-provider";

/* eslint-disable @typescript-eslint/no-require-imports */
export default function LoginScreen() {
  const { signIn, busy, error } = useAuth();
  const router = useRouter();
  const [walkthroughOpen, setWalkthroughOpen] = useState(false);
  const configured = isSupabaseConfigured();
  const disabled = busy || !configured;

  // image urls
  const landing = "../assets/slugnav-map-preview.png";
  const classes = "../assets/slugnav-classes-preview.png";
  const leaderboard = "../assets/slugnav-leaderboard-preview.png";
  const slugNavLogo = "../assets/slugnav-logo.png";
  const login = "../assets/google-sign-in.png";

  return (
    <SafeAreaView style={{ flex: 2, backgroundColor: "#F6F8F5" }}>
      <View style={textStyles.content}>
        <View style={{ flexDirection: "row", gap: 5 }}>
          <Icon name={"navigation-variant-outline"} size={25} color="#174B35" />
          <Text style={textStyles.wordmark}>SlugNav</Text>
        </View>
        <Text style={textStyles.title}>
          Your campus, on the palm of your hand.
        </Text>
        <Text style={textStyles.description}>
          Accessing your class information and locations has never been easier!
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="sign in"
          accessibilityState={{ disabled, busy }}
          disabled={disabled}
          onPress={() => void signIn()}
          style={({ pressed }) => [
            loginStyles.button,
            (pressed || disabled) && loginStyles.buttonDimmed,
          ]}
        >
          <Image
            source={require(login)}
            style={loginStyles.googleButton}
            accessible={false}
          />
        </Pressable>
        {busy && (
          <ActivityIndicator accessibilityLabel="Signing in" color="#174B35" />
        )}
        <Text style={textStyles.note}>
          Available to only UCSC Google Accounts.
        </Text>
        <View style={loginStyles.guideRow}>
          <Button
            title="About & Instructions"
            variant="secondary"
            onPress={() => router.push("/about")}
          />
          <Button
            title="Preview Walkthrough"
            variant="quiet"
            onPress={() => setWalkthroughOpen(true)}
          />
        </View>
        {error && (
          <Text accessibilityRole="alert" style={textStyles.error}>
            {error}
          </Text>
        )}
        {!configured && (
          <Text style={textStyles.note}>
            Sign-in is not configured in this app yet.
          </Text>
        )}
      </View>
      <View style={imageStyles.content}>
        <Image
          source={require(landing)}
          style={imageStyles.landing}
          accessible={false}
        />
        <Image
          source={require(classes)}
          style={[imageStyles.classes, imageStyles.absolute, imageStyles.phone]}
          accessible={false}
        />
        <Image
          source={require(leaderboard)}
          style={[
            imageStyles.leaderboard,
            imageStyles.absolute,
            imageStyles.phone,
          ]}
          accessible={false}
        />
        <Image
          source={require(slugNavLogo)}
          style={[imageStyles.logo, imageStyles.absolute]}
          accessible={false}
        />
      </View>
      <WalkthroughModal
        visible={walkthroughOpen}
        authenticated={false}
        onClose={() => setWalkthroughOpen(false)}
      />
    </SafeAreaView>
  );
}

const textStyles = StyleSheet.create({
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

const loginStyles = StyleSheet.create({
  button: {
    alignSelf: "flex-start",
    justifyContent: "center",
    minHeight: 48,
  },
  buttonDimmed: {
    opacity: 0.55,
  },
  googleButton: {
    width: 180,
    height: 40,
  },
  guideRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
  },
});

const imageStyles = StyleSheet.create({
  content: {
    flex: 1,
    justifyContent: "flex-start",
    alignSelf: "center",
  },
  absolute: {
    position: "absolute",
  },
  phone: {
    borderWidth: 5,
    borderRadius: 10,
    width: 125, // originally 390
    height: 275, // originally 860
  },
  classes: {
    borderColor: "green",
    transform: [
      { translateX: -2.5 },
      { translateY: -27.5 },
      { rotateZ: "2.5deg" },
    ],
  },
  leaderboard: {
    borderColor: "green",
    transform: [
      { translateX: 245 },
      { translateY: 140 },
      { rotateZ: "-3.9deg" },
    ],
  },
  landing: {
    borderRadius: 15,
    borderColor: "rgba(0, 0, 0, 0.0)",
    width: 375, // originally 1000
    height: 375, // originally 600
  },
  logo: {
    transform: [
      { translateX: 5 },
      { translateY: 275 },
      { rotateZ: "-12.5deg" },
    ],
    width: 125, // originally 2048
    height: 125, // originally 2048
  },
});
