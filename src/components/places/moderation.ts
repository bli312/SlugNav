import type { SupabaseClient } from "@supabase/supabase-js";
import { PLACE_PHOTOS_BUCKET } from "./photos.ts";

export type ModeratorRole = "owner" | "developer" | "reviewer";

export interface ModeratorProfile {
  isMod: boolean;
  role: ModeratorRole | null;
  email: string | null;
}

export interface ReportedPlaceModerationItem {
  placeId: number;
  placeName: string;
  placeType: string;
  reportCount: number;
  reasonsSummary: string;
  latestReportedAt: string;
}

export interface ReportedCommentModerationItem {
  commentId: number;
  placeId: number;
  placeName: string;
  content: string;
  authorName: string;
  reportCount: number;
  reasonsSummary: string;
  latestReportedAt: string;
}

export interface ReportedPhotoModerationItem {
  photoId: number;
  placeId: number;
  placeName: string;
  storagePath: string;
  authorName: string;
  reportCount: number;
  reasonsSummary: string;
  latestReportedAt: string;
  url?: string;
}

export interface ModeratorEntry {
  email: string;
  role: ModeratorRole;
  createdAt: string;
}

export interface ModerationHistoryItem {
  id: number;
  targetType: "place" | "comment" | "photo";
  targetId: number;
  targetLabel: string;
  actionType: "remove" | "dismiss";
  actorEmail: string;
  actorRole: ModeratorRole;
  penaltyPoints: number;
  undoneAt: string | null;
  undoneByEmail: string | null;
  createdAt: string;
}

export interface ModerationQueueData {
  places: ReportedPlaceModerationItem[];
  comments: ReportedCommentModerationItem[];
  photos: ReportedPhotoModerationItem[];
  moderators: ModeratorEntry[];
}

export async function getMyModeratorProfile(
  client: SupabaseClient,
): Promise<ModeratorProfile> {
  if (typeof client?.rpc !== "function") {
    return { isMod: false, role: null, email: null };
  }
  try {
    const { data, error } = await client.rpc("get_my_moderator_profile");
    if (!error && Array.isArray(data) && data.length > 0) {
      const row = data[0] as Record<string, unknown>;
      return {
        isMod: Boolean(row.is_mod),
        role: (row.role as ModeratorRole | null) ?? null,
        email: (row.email as string | null) ?? null,
      };
    }
    const { data: fallback, error: fallbackError } =
      await client.rpc("is_moderator");
    if (!fallbackError && Boolean(fallback)) {
      return { isMod: true, role: "reviewer", email: null };
    }
    return { isMod: false, role: null, email: null };
  } catch {
    return { isMod: false, role: null, email: null };
  }
}

export async function isCurrentUserModerator(
  client: SupabaseClient,
): Promise<boolean> {
  const profile = await getMyModeratorProfile(client);
  return profile.isMod;
}

export async function getModerationQueue(
  client: SupabaseClient,
): Promise<ModerationQueueData> {
  const [placesRes, commentsRes, photosRes, modsRes] = await Promise.all([
    client.rpc("get_reported_places_for_moderation"),
    client.rpc("get_reported_comments_for_moderation"),
    client.rpc("get_reported_photos_for_moderation"),
    client.rpc("list_moderators"),
  ]);

  if (placesRes.error) {
    throw new Error(placesRes.error.message || "Could not load reported places.");
  }
  if (commentsRes.error) {
    throw new Error(
      commentsRes.error.message || "Could not load reported comments.",
    );
  }
  if (modsRes.error) {
    throw new Error(modsRes.error.message || "Could not load moderators.");
  }

  const places: ReportedPlaceModerationItem[] = (
    (placesRes.data as Record<string, unknown>[]) ?? []
  ).map((row) => ({
    placeId: Number(row.place_id),
    placeName: String(row.place_name ?? ""),
    placeType: String(row.place_type ?? ""),
    reportCount: Number(row.report_count ?? 0),
    reasonsSummary: String(row.reasons_summary ?? ""),
    latestReportedAt: String(row.latest_reported_at ?? ""),
  }));

  const comments: ReportedCommentModerationItem[] = (
    (commentsRes.data as Record<string, unknown>[]) ?? []
  ).map((row) => ({
    commentId: Number(row.comment_id),
    placeId: Number(row.place_id),
    placeName: String(row.place_name ?? ""),
    content: String(row.content ?? ""),
    authorName: String(row.author_name ?? ""),
    reportCount: Number(row.report_count ?? 0),
    reasonsSummary: String(row.reasons_summary ?? ""),
    latestReportedAt: String(row.latest_reported_at ?? ""),
  }));

  const rawPhotos =
    !photosRes.error && Array.isArray(photosRes.data)
      ? (photosRes.data as Record<string, unknown>[])
      : [];
  const urlMap = new Map<string, string>();
  if (rawPhotos.length > 0 && typeof client.storage?.from === "function") {
    try {
      const { data: signed } = await client.storage
        .from(PLACE_PHOTOS_BUCKET)
        .createSignedUrls(
          rawPhotos.map((r) => String(r.storage_path ?? "")),
          3600,
        );
      for (const item of signed ?? []) {
        if (item.path && item.signedUrl) urlMap.set(item.path, item.signedUrl);
      }
    } catch {
      // Non-fatal: preview thumbnail can be omitted if signing fails.
    }
  }

  const photos: ReportedPhotoModerationItem[] = rawPhotos.map((row) => {
    const storagePath = String(row.storage_path ?? "");
    return {
      photoId: Number(row.photo_id),
      placeId: Number(row.place_id),
      placeName: String(row.place_name ?? ""),
      storagePath,
      authorName: String(row.author_name ?? ""),
      reportCount: Number(row.report_count ?? 0),
      reasonsSummary: String(row.reasons_summary ?? ""),
      latestReportedAt: String(row.latest_reported_at ?? ""),
      url: urlMap.get(storagePath),
    };
  });

  const moderators: ModeratorEntry[] = (
    (modsRes.data as Record<string, unknown>[]) ?? []
  ).map((row) => ({
    email: String(row.email ?? ""),
    role: (row.role as ModeratorRole | undefined) ?? "reviewer",
    createdAt: String(row.created_at ?? ""),
  }));

  return { places, comments, photos, moderators };
}

export async function getModerationHistory(
  client: SupabaseClient,
  filterScope: "all" | "my" = "all",
  limit = 50,
): Promise<ModerationHistoryItem[]> {
  if (typeof client?.rpc !== "function") return [];
  const { data, error } = await client.rpc("get_moderation_history", {
    filter_scope: filterScope,
    limit_count: limit,
  });
  if (error) {
    throw new Error(error.message || "Could not load moderation history.");
  }

  return ((data as Record<string, unknown>[]) ?? []).map((row) => ({
    id: Number(row.id),
    targetType: row.target_type as "place" | "comment" | "photo",
    targetId: Number(row.target_id),
    targetLabel: String(row.target_label ?? ""),
    actionType: row.action_type as "remove" | "dismiss",
    actorEmail: String(row.actor_email ?? ""),
    actorRole: (row.actor_role as ModeratorRole) ?? "reviewer",
    penaltyPoints: Number(row.penalty_points ?? 0),
    undoneAt: (row.undone_at as string | null) ?? null,
    undoneByEmail: (row.undone_by_email as string | null) ?? null,
    createdAt: String(row.created_at ?? ""),
  }));
}

export async function undoModerationAction(
  client: SupabaseClient,
  actionId: number,
): Promise<void> {
  const { error } = await client.rpc("undo_moderation_action", {
    p_action_id: actionId,
  });
  if (error) {
    throw new Error(error.message || "Could not undo moderation action.");
  }
}

export async function addModerator(
  client: SupabaseClient,
  rawEmail: string,
  role: "developer" | "reviewer" = "reviewer",
): Promise<string> {
  const email = rawEmail.trim().toLowerCase();
  if (!/^[^\s@]+@ucsc\.edu$/.test(email)) {
    throw new Error("Moderator email must be a valid @ucsc.edu address.");
  }
  const { data, error } = await client.rpc("add_moderator", {
    new_email: email,
    new_role: role,
  });
  if (error) {
    throw new Error(error.message || "Could not add moderator.");
  }
  return String(data ?? email);
}

export async function updateModeratorRole(
  client: SupabaseClient,
  targetEmail: string,
  newRole: "developer" | "reviewer",
): Promise<void> {
  const { error } = await client.rpc("update_moderator_role", {
    target_email: targetEmail.trim().toLowerCase(),
    new_role: newRole,
  });
  if (error) {
    throw new Error(error.message || "Could not update moderator role.");
  }
}

export async function removeModerator(
  client: SupabaseClient,
  targetEmail: string,
): Promise<void> {
  const { error } = await client.rpc("remove_moderator", {
    target_email: targetEmail.trim().toLowerCase(),
  });
  if (error) {
    throw new Error(error.message || "Could not remove moderator.");
  }
}

export async function moderateRemovePlace(
  client: SupabaseClient,
  placeId: number,
): Promise<void> {
  const { error } = await client.rpc("moderate_remove_place", {
    p_place_id: placeId,
  });
  if (error) throw new Error(error.message || "Could not remove place.");
}

export async function moderateDismissPlaceReports(
  client: SupabaseClient,
  placeId: number,
): Promise<void> {
  const { error } = await client.rpc("moderate_dismiss_place_reports", {
    p_place_id: placeId,
  });
  if (error) throw new Error(error.message || "Could not dismiss reports.");
}

export async function moderateRemoveComment(
  client: SupabaseClient,
  commentId: number,
): Promise<void> {
  const { error } = await client.rpc("moderate_remove_comment", {
    p_comment_id: commentId,
  });
  if (error) throw new Error(error.message || "Could not remove comment.");
}

export async function moderateDismissCommentReports(
  client: SupabaseClient,
  commentId: number,
): Promise<void> {
  const { error } = await client.rpc("moderate_dismiss_comment_reports", {
    p_comment_id: commentId,
  });
  if (error) throw new Error(error.message || "Could not dismiss reports.");
}

export async function moderateRemovePhoto(
  client: SupabaseClient,
  photoId: number,
): Promise<void> {
  const { error } = await client.rpc("moderate_remove_photo", {
    p_photo_id: photoId,
  });
  if (error) throw new Error(error.message || "Could not remove photo.");
}

export async function moderateDismissPhotoReports(
  client: SupabaseClient,
  photoId: number,
): Promise<void> {
  const { error } = await client.rpc("moderate_dismiss_photo_reports", {
    p_photo_id: photoId,
  });
  if (error) throw new Error(error.message || "Could not dismiss reports.");
}
