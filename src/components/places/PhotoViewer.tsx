import React, { useEffect, useMemo } from "react";
import {
  Image,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import type { PlacePhoto } from "./photos";
import { keyStep, stepIndex, swipeStep } from "./photoViewerInput";

type Props = {
  photos: PlacePhoto[];
  // The open photo's position in `photos`, or null when the viewer is closed.
  index: number | null;
  placeName: string;
  onIndexChange: (index: number) => void;
  onClose: () => void;
};

// Shows one of a place's photos full screen, with Previous, Next, and Close.
export default function PhotoViewer({
  photos,
  index,
  placeName,
  onIndexChange,
  onClose,
}: Props) {
  const photo = index === null ? undefined : photos[index];
  const open = index !== null && photo !== undefined;

  // On the web, the left and right arrow keys move between photos.
  useEffect(() => {
    if (!open || index === null || Platform.OS !== "web") return;
    const onKeyDown = (event: KeyboardEvent) => {
      const next = stepIndex(index, photos.length, keyStep(event.key));
      if (next !== index) onIndexChange(next);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, index, photos.length, onIndexChange]);

  // Swiping the photo sideways (a finger, or a mouse drag on the web) moves
  // between photos; taps still reach the photo and buttons.
  const swipeHandlers = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Math.abs(gesture.dx) > 10 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy),
        onPanResponderRelease: (_event, gesture) => {
          if (index === null) return;
          const step = swipeStep(gesture.dx, gesture.dy);
          const next = stepIndex(index, photos.length, step);
          if (next !== index) onIndexChange(next);
        },
      }).panHandlers,
    [index, photos.length, onIndexChange],
  );

  if (index === null || !photo) return null;
  const position = `${index + 1} of ${photos.length}`;

  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={styles.screen}>
        {/* Behind the content, so it never takes gestures from the photo:
            taps on the dark area fall through to it and close the viewer. */}
        <Pressable
          testID="photo-viewer-backdrop"
          accessible={false}
          onPress={onClose}
          style={StyleSheet.absoluteFill}
        />
        <View pointerEvents="box-none" style={styles.content}>
          <View pointerEvents="box-none" style={styles.image}>
            <View
              testID="photo-swipe-area"
              style={styles.fill}
              {...swipeHandlers}
            >
              <Image
                accessibilityLabel={`Photo ${position} of ${placeName}`}
                source={{ uri: photo.url }}
                resizeMode="contain"
                style={styles.fill}
              />
            </View>
          </View>
          <Text style={styles.position}>{position}</Text>
          <View style={styles.controls}>
            <ViewerButton
              label="Previous"
              disabled={index === 0}
              onPress={() => onIndexChange(index - 1)}
            />
            <ViewerButton label="Close" onPress={onClose} />
            <ViewerButton
              label="Next"
              disabled={index === photos.length - 1}
              onPress={() => onIndexChange(index + 1)}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

function ViewerButton({
  label,
  disabled = false,
  onPress,
}: {
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, disabled && styles.buttonDisabled]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#000",
    padding: 12,
    alignItems: "center",
  },
  // Narrower than wide screens, so there is dark space to click on the sides.
  content: { flex: 1, width: "100%", maxWidth: 960, gap: 12 },
  image: { flex: 1, width: "100%" },
  fill: { width: "100%", height: "100%" },
  position: { color: "#FFFFFF", textAlign: "center", fontSize: 15 },
  controls: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  button: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 12,
    borderRadius: 6,
    backgroundColor: "#174B35",
  },
  buttonDisabled: { opacity: 0.4 },
  buttonText: { color: "#FFFFFF", fontSize: 15, fontWeight: "600" },
});
