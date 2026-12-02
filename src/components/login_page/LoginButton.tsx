/* eslint-disable @typescript-eslint/no-require-imports */
import React from "react";
import { Image, Pressable, StyleSheet } from "react-native";

interface Props {
  signIn: () => Promise<void>;
  configured: boolean;
  busy: boolean;
}

export default function LoginButton({ signIn, configured, busy }: Props) {
  const disabled = busy || !configured;
  const url = "../../assets/google-sign-in.png";

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Sign in with Google"
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={() => void signIn()}
      style={({ pressed }) => [
        styles.button,
        (pressed || disabled) && styles.buttonDimmed,
      ]}
    >
      <Image
        source={require(url)}
        style={styles.googleButton}
        accessible={false}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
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
});
