import React from "react";
import { StyleSheet, View, Image } from "react-native";

/* eslint-disable @typescript-eslint/no-require-imports */
export default function LandingImages() {
  const landing = "../../assets/slugnav-map-preview.png";
  const classes = "../../assets/slugnav-classes-preview.png";
  const leaderboard = "../../assets/slugnav-leaderboard-preview.png";
  const slugNavLogo = "../../assets/slugnav-logo.png";

  return (
    <View style={styles.content}>
      <Image
        source={require(landing)}
        style={styles.landing}
        accessible={false}
      />
      <Image
        source={require(classes)}
        style={[styles.classes, styles.absolute, styles.phone]}
        accessible={false}
      />
      <Image
        source={require(leaderboard)}
        style={[styles.leaderboard, styles.absolute, styles.phone]}
        accessible={false}
      />
      <Image
        source={require(slugNavLogo)}
        style={[styles.logo, styles.absolute]}
        accessible={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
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
      { translateY: -25 },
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
      { translateX: -10 },
      { translateY: 275 },
      { rotateZ: "-12.5deg" },
    ],
    width: 125, // originally 2048
    height: 125, // originally 2048
  },
});
