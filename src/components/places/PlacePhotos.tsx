import React, { useEffect, useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";
import Button from "../ui/Button";
import Choice from "../ui/Choice";
import { colors, surfaces, typography } from "../ui/theme";
import * as ImagePicker from "expo-image-picker";

import { getSupabase } from "@/lib/supabase";
import {
  deletePlacePhoto,
  getPlacePhotos,
  getUserReportedPhotoIds,
  photoReportReasons,
  submitPhotoReport,
  uploadPlacePhoto,
  type PhotoReportReason,
  type PlacePhoto,
} from "./photos";
import type { Place } from "./places";
import PhotoThumbnails from "./PhotoThumbnails";
import PhotoViewer from "./PhotoViewer";
import { preparePhoto } from "./preparePhoto";

type Props = {
  place: Place;
  userId?: string;
  currentUserName?: string;
  // Called after a successful upload, e.g. to show the points pop-up.
  onPhotoAdded?: (photo: PlacePhoto) => void;
};

// The Photos section of a place's details: view, add, and delete your photos.
export default function PlacePhotos({
  place,
  userId,
  currentUserName,
  onPhotoAdded,
}: Props) {
  const [photos, setPhotos] = useState<PlacePhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // The photo open full screen, as a position in `photos`; null when closed.
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [reportedPhotoIds, setReportedPhotoIds] = useState<number[]>([]);
  const [reportingPhoto, setReportingPhoto] = useState<PlacePhoto | null>(null);
  const [reportReason, setReportReason] =
    useState<PhotoReportReason>("inappropriate");
  const [reportDetails, setReportDetails] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(false);
    setReportingPhoto(null);
    const client = getSupabase();
    getPlacePhotos(client, place.id)
      .then(async (result) => {
        if (!active) return;
        setPhotos(result);
        if (userId && result.length > 0 && typeof getUserReportedPhotoIds === "function") {
          const ids = await getUserReportedPhotoIds(
            client,
            userId,
            result.map((p) => p.id),
          );
          if (active) setReportedPhotoIds(ids);
        } else if (active) {
          setReportedPhotoIds([]);
        }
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
  }, [place.id, userId]);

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
      setPhotos((current) => [
        { ...saved, authorName: currentUserName || saved.authorName },
        ...current,
      ]);
      onPhotoAdded?.(saved);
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

  async function handleSubmitPhotoReport() {
    if (!reportingPhoto || submittingReport) return;
    setActionError(null);
    setSubmittingReport(true);
    try {
      await submitPhotoReport(
        getSupabase(),
        reportingPhoto.id,
        reportReason,
        reportDetails,
      );
      setReportedPhotoIds((prev) => [...prev, reportingPhoto.id]);
      setReportingPhoto(null);
      setReportDetails("");
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Could not report photo.",
      );
    } finally {
      setSubmittingReport(false);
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
        <PhotoThumbnails
          photos={photos}
          placeName={place.name}
          userId={userId}
          currentUserName={currentUserName}
          reportedPhotoIds={reportedPhotoIds}
          onOpen={setOpenIndex}
          onDelete={(photo) => void removePhoto(photo)}
          onReport={
            userId
              ? (photo) => {
                  setReportingPhoto(photo);
                  setReportReason("inappropriate");
                  setReportDetails("");
                }
              : undefined
          }
        />
      )}
      {reportingPhoto && (
        <View style={styles.reportForm}>
          <Text style={styles.heading}>Report photo</Text>
          <View style={styles.reasonsList}>
            {Object.entries(photoReportReasons).map(([rKey, rLabel]) => (
              <Choice
                key={rKey}
                role="radio"
                label={rLabel}
                checked={reportReason === rKey}
                onPress={() => setReportReason(rKey as PhotoReportReason)}
              />
            ))}
          </View>
          <TextInput
            accessibilityLabel="Photo report details"
            placeholder="Additional details (optional)..."
            value={reportDetails}
            onChangeText={setReportDetails}
            style={surfaces.input}
          />
          <View style={styles.reportActions}>
            <Button
              title={submittingReport ? "Submitting…" : "Submit photo report"}
              accessibilityLabel="Submit photo report"
              disabled={submittingReport}
              onPress={() => void handleSubmitPhotoReport()}
            />
            <Button
              title="Cancel"
              variant="secondary"
              accessibilityLabel="Cancel photo report"
              onPress={() => setReportingPhoto(null)}
            />
          </View>
        </View>
      )}
      <PhotoViewer
        photos={photos}
        index={openIndex}
        placeName={place.name}
        onIndexChange={setOpenIndex}
        onClose={() => setOpenIndex(null)}
      />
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
  reportForm: {
    backgroundColor: colors.background,
    padding: 12,
    borderRadius: 8,
    gap: 8,
  },
  reasonsList: { gap: 6 },
  reportActions: { flexDirection: "row", gap: 8, justifyContent: "flex-end" },
});
