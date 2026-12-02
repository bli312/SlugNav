import React from "react";
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import Button from "../ui/Button";
import { colors, typography } from "../ui/theme";
import { getAnonymousSlug } from "../leaderboard/leaderboard";

import type { PlacePhoto } from "./photos";

type Props = {
  photos: PlacePhoto[];
  placeName: string;
  userId?: string;
  currentUserName?: string;
  onOpen: (index: number) => void;
  onDelete: (photo: PlacePhoto) => void;
};

// A sideways-scrolling row of a place's photos. Tapping one opens it full
// screen; your own photos also get Delete.
export default function PhotoThumbnails({
  photos,
  placeName,
  userId,
  currentUserName,
  onOpen,
  onDelete,
}: Props) {
  return (
    <ScrollView horizontal contentContainerStyle={styles.photos}>
      {photos.map((photo, index) => (
        <View key={photo.id} style={styles.photo}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open photo ${index + 1} of ${photos.length}`}
            onPress={() => onOpen(index)}
          >
            <Image
              accessibilityLabel={`Photo of ${placeName}`}
              source={{ uri: photo.url }}
              style={styles.image}
            />
          </Pressable>
          <Text numberOfLines={1} style={styles.authorText}>
            {photo.userId === userId
              ? currentUserName || photo.authorName || "You"
              : photo.authorName || getAnonymousSlug(photo.userId)}
          </Text>
          {photo.userId === userId && (
            <Button
              title="Delete"
              variant="danger"
              accessibilityLabel="Delete your photo"
              onPress={() => onDelete(photo)}
              style={styles.deleteButton}
            />
          )}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  photos: { gap: 8 },
  photo: { gap: 4 },
  image: {
    width: 120,
    height: 120,
    borderRadius: 6,
    backgroundColor: colors.border,
  },
  authorText: {
    ...typography.detail,
    maxWidth: 120,
  },
  deleteButton: { alignSelf: "flex-start" },
});
