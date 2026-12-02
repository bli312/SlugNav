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
  reportedPhotoIds?: number[];
  onOpen: (index: number) => void;
  onDelete: (photo: PlacePhoto) => void;
  onReport?: (photo: PlacePhoto) => void;
};

// A sideways-scrolling row of a place's photos. Tapping one opens it full
// screen; your own photos get Delete, and others can be reported.
export default function PhotoThumbnails({
  photos,
  placeName,
  userId,
  currentUserName,
  reportedPhotoIds = [],
  onOpen,
  onDelete,
  onReport,
}: Props) {
  return (
    <ScrollView horizontal contentContainerStyle={styles.photos}>
      {photos.map((photo, index) => {
        const uploaderLabel =
          photo.userId === userId
            ? currentUserName || photo.authorName || "You"
            : photo.authorName || getAnonymousSlug(photo.userId);
        const isReported = reportedPhotoIds.includes(photo.id);
        return (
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
            <Text style={styles.author} numberOfLines={1}>
              By {uploaderLabel}
            </Text>
            {photo.userId === userId ? (
              <Button
                title="Delete"
                variant="danger"
                accessibilityLabel="Delete your photo"
                onPress={() => onDelete(photo)}
                style={styles.deleteButton}
              />
            ) : onReport ? (
              isReported ? (
                <Text style={styles.author}>Reported</Text>
              ) : (
                <Button
                  title="Report"
                  variant="quiet"
                  accessibilityLabel={`Report photo ${index + 1}`}
                  onPress={() => onReport(photo)}
                  style={styles.deleteButton}
                />
              )
            ) : null}
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  photos: { gap: 8 },
  photo: { gap: 4, maxWidth: 120 },
  image: {
    width: 120,
    height: 120,
    borderRadius: 6,
    backgroundColor: colors.border,
  },
  author: {
    ...typography.detail,
    fontSize: 12,
  },
  deleteButton: { alignSelf: "flex-start" },
});
