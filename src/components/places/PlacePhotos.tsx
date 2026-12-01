import React, { useEffect, useState } from "react";
import { Image, ScrollView, StyleSheet, Text, View } from "react-native";
import Button from "../ui/Button";
import { colors, typography } from "../ui/theme";
import * as ImagePicker from "expo-image-picker";

import { getSupabase } from "@/lib/supabase";
import {
  deletePlacePhoto,
  getPlacePhotos,
  uploadPlacePhoto,
  type PlacePhoto,
} from "./photos";
import type { Place } from "./places";
import { preparePhoto } from "./preparePhoto";

type Props = {
  place: Place;
  userId?: string;
  // Called after a successful upload, e.g. to show the points pop-up.
  onPhotoAdded?: () => void;
};

// The Photos section of a place's details: view, add, and delete your photos.
export default function PlacePhotos({ place, userId, onPhotoAdded }: Props) {
  const [photos, setPhotos] = useState<PlacePhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(false);
    getPlacePhotos(getSupabase(), place.id)
      .then((result) => {
        if (active) setPhotos(result);
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [place.id]);

  async function addPhoto() {
    setActionError(null);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
      });
      const asset = result.assets?.[0];
      if (result.canceled || !asset) return;
      setUploading(true);
      const photo = await preparePhoto(asset.uri, asset.width);
      const saved = await uploadPlacePhoto(getSupabase(), place.id, photo);
      setPhotos((current) => [saved, ...current]);
      onPhotoAdded?.();
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Could not add the photo.",
      );
    } finally {
      setUploading(false);
    }
  }

  async function removePhoto(photo: PlacePhoto) {
    setActionError(null);
    try {
      await deletePlacePhoto(getSupabase(), photo);
      setPhotos((current) => current.filter((item) => item.id !== photo.id));
    } catch {
      setActionError("Could not delete the photo.");
    }
  }

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={styles.heading}>Photos</Text>
        <Button
          title={uploading ? "Uploading…" : "Add photo"}
          variant="secondary"
          disabled={uploading}
          onPress={() => void addPhoto()}
        />
      </View>
      {actionError && (
        <Text accessibilityRole="alert" style={styles.error}>
          {actionError}
        </Text>
      )}
      {loading ? (
        <Text style={styles.message}>Loading photos…</Text>
      ) : loadError ? (
        <Text accessibilityRole="alert" style={styles.error}>
          Could not load photos.
        </Text>
      ) : photos.length === 0 ? (
        <Text style={styles.message}>
          No photos yet. Be the first to add one.
        </Text>
      ) : (
        <ScrollView horizontal contentContainerStyle={styles.photos}>
          {photos.map((photo) => (
            <View key={photo.id} style={styles.photo}>
              <Image
                accessibilityLabel={`Photo of ${place.name}`}
                source={{ uri: photo.url }}
                style={styles.image}
              />
              {photo.userId === userId && (
                <Button
                  title="Delete"
                  variant="danger"
                  accessibilityLabel="Delete your photo"
                  onPress={() => void removePhoto(photo)}
                  style={styles.deleteButton}
                />
              )}
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { paddingVertical: 12, gap: 8 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  heading: typography.title,
  message: typography.detail,
  error: { ...typography.detail, color: colors.error },
  photos: { gap: 8 },
  photo: { gap: 4 },
  image: {
    width: 120,
    height: 120,
    borderRadius: 6,
    backgroundColor: colors.border,
  },
  deleteButton: { alignSelf: "flex-start" },
});
