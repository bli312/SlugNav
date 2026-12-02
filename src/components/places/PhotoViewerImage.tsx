import React, { useState } from "react";
import {
  Image,
  StyleSheet,
  View,
  type GestureResponderHandlers,
  type ImageLoadEvent,
  type LayoutChangeEvent,
} from "react-native";

import { containSize, loadedSize, type Size } from "./photoLayout";

type Props = {
  uri: string;
  label: string;
  swipeHandlers: GestureResponderHandlers;
};

// The full-screen photo. Its touch area is only as big as the photo as drawn,
// so taps on the dark bars around it fall through and close the viewer.
export default function PhotoViewerImage({ uri, label, swipeHandlers }: Props) {
  const [area, setArea] = useState<Size | null>(null);
  // Remember which photo the size belongs to, so it resets on Next/Previous.
  const [loaded, setLoaded] = useState<(Size & { uri: string }) | null>(null);
  const drawn = containSize(area, loaded?.uri === uri ? loaded : null);

  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setArea({ width, height });
  };
  const onLoad = (event: ImageLoadEvent) => {
    const size = loadedSize(event.nativeEvent);
    if (size) setLoaded({ uri, ...size });
  };

  return (
    <View
      testID="photo-area"
      pointerEvents="box-none"
      style={styles.area}
      onLayout={onLayout}
    >
      <View
        testID="photo-swipe-area"
        // Until the sizes are known, cover the whole area like before.
        style={drawn ?? styles.fill}
        {...swipeHandlers}
      >
        <Image
          accessibilityLabel={label}
          source={{ uri }}
          resizeMode="contain"
          onLoad={onLoad}
          style={styles.fill}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  area: {
    flex: 1,
    width: "100%",
    alignItems: "center",
    justifyContent: "center",
  },
  fill: { width: "100%", height: "100%" },
});
