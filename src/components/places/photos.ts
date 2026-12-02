import type { SupabaseClient } from "@supabase/supabase-js";
import {
  getAnonymousSlug,
  getDisplayNamesMap,
} from "../leaderboard/leaderboard.ts";

export const PLACE_PHOTOS_BUCKET = "place-photos";
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const SIGNED_URL_SECONDS = 3600;

export const photoReportReasons = {
  inappropriate: "Inappropriate or offensive content",
  inaccurate: "Wrong place or misleading photo",
  blurry: "Blurry or unusable photo",
  duplicate: "Duplicate photo",
  other: "Other issue",
} as const;

export type PhotoReportReason = keyof typeof photoReportReasons;

// The photo types the bucket accepts, and the file extension for each.
const photoExtensions: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export type PhotoFile = { data: ArrayBuffer; contentType: string };

export type PlacePhoto = {
  id: number;
  placeId: number;
  userId: string;
  authorName?: string;
  storagePath: string;
  createdAt: string;
  url: string;
};

type PhotoRow = {
  id: number;
  place_id: number;
  user_id: string;
  storage_path: string;
  created_at: string;
};

const photoColumns = "id, place_id, user_id, storage_path, created_at";

const toPhoto = (row: PhotoRow, url: string): PlacePhoto => ({
  id: row.id,
  placeId: row.place_id,
  userId: row.user_id,
  storagePath: row.storage_path,
  createdAt: row.created_at,
  url,
});

// Only keeps file names unique within a user's folder; not security-sensitive.
function randomId(): string {
  return (
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
  );
}

async function signedInUserId(
  client: SupabaseClient,
  signedOutMessage = "Sign in to add photos.",
): Promise<string> {
  const {
    data: { session },
  } = await client.auth.getSession();
  if (!session?.user.id) throw new Error(signedOutMessage);
  return session.user.id;
}

// Checks the photo before anything is uploaded; returns its file extension.
function photoExtension(photo: PhotoFile): string {
  const extension = photoExtensions[photo.contentType];
  if (!extension) throw new Error("Use a JPEG, PNG, or WebP photo.");
  if (photo.data.byteLength > MAX_PHOTO_BYTES)
    throw new Error("Photos must be 5 MB or smaller.");
  return extension;
}

type PhotoBucket = ReturnType<SupabaseClient["storage"]["from"]>;

async function uploadFile(
  bucket: PhotoBucket,
  storagePath: string,
  photo: PhotoFile,
): Promise<void> {
  const { error } = await bucket.upload(storagePath, photo.data, {
    contentType: photo.contentType,
    upsert: false,
  });
  if (error) throw new Error("Could not upload the photo. Please try again.");
}

// Saves the photo's row. If that fails, removes the already-uploaded file so
// no file is left behind without a row.
async function savePhotoRow(
  client: SupabaseClient,
  bucket: PhotoBucket,
  row: Pick<PhotoRow, "place_id" | "user_id" | "storage_path">,
): Promise<PhotoRow> {
  const { data, error } = await client
    .from("place_photos")
    .insert(row)
    .select(photoColumns)
    .single();
  if (error || !data) {
    await bucket.remove([row.storage_path]);
    throw new Error("Could not save the photo. Please try again.");
  }
  return data as PhotoRow;
}

// Uploads the file to <user id>/<place id>/<random id>.<extension>, then saves
// its row, and returns the photo with a signed URL.
export async function uploadPlacePhoto(
  client: SupabaseClient,
  placeId: number,
  photo: PhotoFile,
): Promise<PlacePhoto> {
  const userId = await signedInUserId(client);
  const extension = photoExtension(photo);
  const storagePath = `${userId}/${placeId}/${randomId()}.${extension}`;
  const bucket = client.storage.from(PLACE_PHOTOS_BUCKET);
  await uploadFile(bucket, storagePath, photo);
  const row = await savePhotoRow(client, bucket, {
    place_id: placeId,
    user_id: userId,
    storage_path: storagePath,
  });
  const { data: signed } = await bucket.createSignedUrl(
    storagePath,
    SIGNED_URL_SECONDS,
  );
  return toPhoto(row, signed?.signedUrl ?? "");
}

// A place's photos, newest first, each with a signed URL valid for one hour.
export async function getPlacePhotos(
  client: SupabaseClient,
  placeId: number,
): Promise<PlacePhoto[]> {
  const { data, error } = await client
    .from("place_photos")
    .select(photoColumns)
    .eq("place_id", placeId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) throw new Error("Could not load photos.");
  const rows = (data ?? []) as PhotoRow[];
  if (!rows.length) return [];
  const urls = await signedUrls(client, rows, "Could not load photos.");
  const namesMap = await getDisplayNamesMap(
    client,
    rows.map((row) => row.user_id),
  );
  return rows.map((row) => ({
    ...toPhoto(row, urls.get(row.storage_path) ?? ""),
    authorName: namesMap[row.user_id] ?? getAnonymousSlug(row.user_id),
  }));
}

export type MyPhoto = PlacePhoto & { placeName: string };

// The signed-in student's own photos across all places, newest first, each
// with its place's name and a signed URL valid for one hour.
export async function getMyPhotos(client: SupabaseClient): Promise<MyPhoto[]> {
  const userId = await signedInUserId(client, "Sign in to see your photos.");
  const { data, error } = await client
    .from("place_photos")
    .select(`${photoColumns}, places(name)`)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: false });
  if (error) throw new Error("Could not load your photos.");
  const rows = (data ?? []) as Array<PhotoRow & { places: PlaceName }>;
  if (!rows.length) return [];
  const urls = await signedUrls(client, rows, "Could not load your photos.");
  return rows.map((row) => ({
    ...toPhoto(row, urls.get(row.storage_path) ?? ""),
    placeName: placeNameOf(row.places),
  }));
}

// Supabase returns one place per photo; without generated database types its
// type says a list, so accept either.
type PlaceName = { name: string } | { name: string }[] | null;

function placeNameOf(place: PlaceName): string {
  const first = Array.isArray(place) ? place[0] : place;
  return first?.name ?? "Unknown place";
}

// Signed URLs (valid for one hour) for each row's file, keyed by its path.
async function signedUrls(
  client: SupabaseClient,
  rows: PhotoRow[],
  errorMessage: string,
): Promise<Map<string | null, string | null>> {
  const { data, error } = await client.storage
    .from(PLACE_PHOTOS_BUCKET)
    .createSignedUrls(
      rows.map((row) => row.storage_path),
      SIGNED_URL_SECONDS,
    );
  if (error) throw new Error(errorMessage);
  return new Map((data ?? []).map((item) => [item.path, item.signedUrl]));
}

// Deletes the row first: access rules only let the uploader delete it, so if
// no row was deleted the file is left alone.
export async function deletePlacePhoto(
  client: SupabaseClient,
  photo: Pick<PlacePhoto, "id" | "storagePath">,
): Promise<void> {
  const { data, error } = await client
    .from("place_photos")
    .delete()
    .eq("id", photo.id)
    .select("id");
  if (error || !data?.length) throw new Error("Could not delete the photo.");
  const { error: removeError } = await client.storage
    .from(PLACE_PHOTOS_BUCKET)
    .remove([photo.storagePath]);
  if (removeError) throw new Error("Could not delete the photo.");
}

export async function getUserReportedPhotoIds(
  client: SupabaseClient,
  userId: string | undefined,
  photoIds: number[],
): Promise<number[]> {
  if (!userId || !photoIds.length || typeof client?.from !== "function") {
    return [];
  }
  try {
    const query = client
      .from("photo_reports")
      .select("photo_id")
      .eq("user_id", userId)
      .in("photo_id", photoIds);
    const { data, error } =
      typeof (query as unknown as { is?: unknown }).is === "function"
        ? await query.is("closed_at", null)
        : await query;
    if (error || !Array.isArray(data)) return [];
    return data.map((row: { photo_id: number }) => Number(row.photo_id));
  } catch {
    return [];
  }
}

export async function submitPhotoReport(
  client: SupabaseClient,
  photoId: number,
  reason: PhotoReportReason,
  details?: string,
): Promise<void> {
  if (!Object.hasOwn(photoReportReasons, reason)) {
    throw new Error("Invalid photo report reason.");
  }
  const text = details?.trim() || null;
  if (text && text.length > 500) {
    throw new Error("Details must be 500 characters or fewer.");
  }

  const { error } = await client.from("photo_reports").insert({
    photo_id: photoId,
    reason,
    details: text,
  });

  if (error) throw new Error(error.message || "Could not submit photo report.");
}
