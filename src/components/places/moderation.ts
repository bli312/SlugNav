import type { SupabaseClient } from "@supabase/supabase-js";
import type { ThreadMessage } from "../leaderboard/leaderboard.ts";
import { PLACE_PHOTOS_BUCKET } from "./photos.ts";

export type ModeratorRole = "owner" | "developer" | "reviewer";

export interface ModeratorProfile {
  isMod: boolean;
  role: ModeratorRole | null;
  email: string | null;
  displayName?: string | null;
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
  displayName?: string | null;
  createdAt: string;
}

export interface ModerationReportThread {
  reportId: number;
  reporterName: string;
  reason?: string;
  closedAt: string | null;
  messages?: ThreadMessage[];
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
  reportIds?: number[];
  reportThreads?: ModerationReportThread[];
  anyOpenReport?: boolean;
  hasUserMessage?: boolean;
  messages?: ThreadMessage[];
  undoneAt: string | null;
  undoneByEmail: string | null;
  createdAt: string;
}

export interface ReportFollowupItem {
  reportType: "place" | "comment" | "photo";
  reportId: number;
  targetId: number;
  targetLabel: string;
  reporterName: string;
  status: string;
  reason: string;
  closedAt: string | null;
  createdAt: string;
  messages?: ThreadMessage[];
}

export interface ModerationAppealItem {
  appealId: number;
  pointEntryId: number | null;
  appellantName: string;
  penaltyPoints: number;
  penaltyDescription: string;
  targetType: string;
  targetId: number | null;
  appealReason: string;
  status: string;
  reviewerReply: string | null;
  reviewedByEmail: string | null;
  closedAt?: string | null;
  closedByEmail?: string | null;
  needsModeratorAttention?: boolean;
  messages?: ThreadMessage[];
  createdAt: string;
}

export interface ModerationQueueData {
  places: ReportedPlaceModerationItem[];
  comments: ReportedCommentModerationItem[];
  photos: ReportedPhotoModerationItem[];
  followups?: ReportFollowupItem[];
  appeals?: ModerationAppealItem[];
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
        displayName: (row.display_name as string | null) ?? null,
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
  const [placesRes, commentsRes, photosRes, followupsRes, appealsRes, modsRes] =
    await Promise.all([
      client.rpc("get_reported_places_for_moderation"),
      client.rpc("get_reported_comments_for_moderation"),
      client.rpc("get_reported_photos_for_moderation"),
      client.rpc("get_report_followups_for_moderation"),
      client.rpc("get_appeals_for_moderation"),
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
    displayName: (row.display_name as string | null) ?? null,
    createdAt: String(row.created_at ?? ""),
  }));

  const followups: ReportFollowupItem[] =
    !followupsRes?.error && Array.isArray(followupsRes?.data)
      ? (followupsRes.data as Record<string, unknown>[]).map((row) => ({
          reportType: row.report_type as ReportFollowupItem["reportType"],
          reportId: Number(row.report_id),
          targetId: Number(row.target_id),
          targetLabel: String(row.target_label ?? ""),
          reporterName: String(row.reporter_name ?? ""),
          status: String(row.status ?? "pending"),
          reason: String(row.reason ?? ""),
          closedAt: (row.closed_at as string | null) ?? null,
          createdAt: String(row.created_at ?? ""),
        }))
      : [];

  if (followups.length > 0 && typeof client?.from === "function") {
    try {
      const { data: msgRows } = await client
        .from("report_messages")
        .select(
          "id, report_type, report_id, sender_role, sender_label, body, created_at",
        )
        .in(
          "report_id",
          followups.map((f) => f.reportId),
        )
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });
      if (Array.isArray(msgRows)) {
        const grouped = new Map<string, ThreadMessage[]>();
        for (const m of msgRows as Record<string, unknown>[]) {
          const key = `${String(m.report_type)}-${Number(m.report_id)}`;
          const list = grouped.get(key) ?? [];
          list.push({
            id: Number(m.id),
            senderRole: String(m.sender_role ?? "user"),
            senderLabel: String(m.sender_label ?? ""),
            body: String(m.body ?? ""),
            createdAt: String(m.created_at ?? ""),
          });
          grouped.set(key, list);
        }
        for (const f of followups) {
          f.messages = grouped.get(`${f.reportType}-${f.reportId}`);
        }
      }
    } catch {
      // Safe fallback.
    }
  }

  const appeals: ModerationAppealItem[] =
    !appealsRes.error && Array.isArray(appealsRes.data)
      ? (appealsRes.data as Record<string, unknown>[]).map((row) => ({
          appealId: Number(row.appeal_id),
          pointEntryId:
            row.point_entry_id != null ? Number(row.point_entry_id) : null,
          appellantName: String(row.appellant_name ?? ""),
          penaltyPoints: Number(row.penalty_points ?? 0),
          penaltyDescription: String(row.penalty_description ?? ""),
          targetType: String(row.target_type ?? ""),
          targetId: row.target_id != null ? Number(row.target_id) : null,
          appealReason: String(row.appeal_reason ?? ""),
          status: String(row.status ?? "pending"),
          reviewerReply: (row.reviewer_reply as string | null) ?? null,
          reviewedByEmail: (row.reviewed_by_email as string | null) ?? null,
          closedAt: (row.closed_at as string | null) ?? null,
          needsModeratorAttention: Boolean(row.needs_moderator_attention),
          createdAt: String(row.created_at ?? ""),
        }))
      : [];

  if (appeals.length > 0 && typeof client?.from === "function") {
    try {
      const { data: msgRows } = await client
        .from("appeal_messages")
        .select("id, appeal_id, sender_role, sender_label, body, created_at")
        .in(
          "appeal_id",
          appeals.map((a) => a.appealId),
        )
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });
      if (Array.isArray(msgRows)) {
        const grouped = new Map<number, ThreadMessage[]>();
        for (const m of msgRows as Record<string, unknown>[]) {
          const aid = Number(m.appeal_id);
          const list = grouped.get(aid) ?? [];
          list.push({
            id: Number(m.id),
            senderRole: String(m.sender_role ?? "user"),
            senderLabel: String(m.sender_label ?? ""),
            body: String(m.body ?? ""),
            createdAt: String(m.created_at ?? ""),
          });
          grouped.set(aid, list);
        }
        for (const a of appeals) {
          a.messages = grouped.get(a.appealId);
        }
      }
    } catch {
      // Safe fallback.
    }
  }

  return { places, comments, photos, followups, appeals, moderators };
}

export async function getModerationHistory(
  client: SupabaseClient,
  scope: "all" | "my" = "all",
  limit = 50,
): Promise<ModerationHistoryItem[]> {
  if (typeof client?.rpc !== "function") return [];
  const { data, error } = await client.rpc("get_moderation_history", {
    filter_scope: scope,
    limit_count: limit,
  });
  if (error || !Array.isArray(data)) {
    throw new Error(error?.message || "Could not load moderation history.");
  }
  const items: ModerationHistoryItem[] = data.map(
    (row: Record<string, unknown>) => {
      const reportIds = Array.isArray(row.report_ids)
        ? (row.report_ids as number[]).map(Number)
        : [];
      const rawThreads = Array.isArray(row.report_threads)
        ? (row.report_threads as Record<string, unknown>[])
        : [];
      const anyOpen =
        row.any_open_report !== undefined ? Boolean(row.any_open_report) : true;
      const reportThreads: ModerationReportThread[] =
        rawThreads.length > 0
          ? rawThreads.map((t) => ({
              reportId: Number(t.report_id),
              reporterName: String(t.reporter_name ?? "Reporter"),
              reason: t.reason != null ? String(t.reason) : undefined,
              closedAt: (t.closed_at as string | null) ?? null,
            }))
          : reportIds.map((rid, idx) => ({
              reportId: rid,
              reporterName:
                reportIds.length > 1 ? `Reporter #${idx + 1}` : "Reporter",
              closedAt: anyOpen ? null : String(row.created_at ?? ""),
            }));

      return {
        id: Number(row.id),
        targetType: row.target_type as ModerationHistoryItem["targetType"],
        targetId: Number(row.target_id),
        targetLabel: String(row.target_label ?? ""),
        actionType: row.action_type as ModerationHistoryItem["actionType"],
        actorEmail: String(row.actor_email ?? ""),
        actorRole: (row.actor_role as ModeratorRole | undefined) ?? "reviewer",
        penaltyPoints: Number(row.penalty_points ?? 0),
        reportIds,
        reportThreads,
        anyOpenReport: anyOpen,
        hasUserMessage:
          row.has_user_message !== undefined
            ? Boolean(row.has_user_message)
            : false,
        undoneAt: (row.undone_at as string | null) ?? null,
        undoneByEmail: (row.undone_by_email as string | null) ?? null,
        createdAt: String(row.created_at ?? ""),
      };
    },
  );

  const allReportIds = Array.from(
    new Set(
      items.flatMap((i) => [
        ...(i.reportIds ?? []),
        ...(i.reportThreads?.map((t) => t.reportId) ?? []),
      ]),
    ),
  );
  if (allReportIds.length > 0 && typeof client?.from === "function") {
    try {
      const { data: msgRows } = await client
        .from("report_messages")
        .select(
          "id, report_type, report_id, sender_role, sender_label, body, created_at",
        )
        .in("report_id", allReportIds)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });
      if (Array.isArray(msgRows)) {
        const grouped = new Map<string, ThreadMessage[]>();
        for (const m of msgRows as Record<string, unknown>[]) {
          const key = `${String(m.report_type)}-${Number(m.report_id)}`;
          const list = grouped.get(key) ?? [];
          list.push({
            id: Number(m.id),
            senderRole: String(m.sender_role ?? "user"),
            senderLabel: String(m.sender_label ?? ""),
            body: String(m.body ?? ""),
            createdAt: String(m.created_at ?? ""),
          });
          grouped.set(key, list);
        }
        for (const item of items) {
          for (const thread of item.reportThreads ?? []) {
            thread.messages = grouped.get(
              `${item.targetType}-${thread.reportId}`,
            );
          }
          const firstReportId = item.reportThreads?.[0]?.reportId;
          if (firstReportId != null) {
            item.messages = grouped.get(`${item.targetType}-${firstReportId}`);
          }
        }
      }
    } catch {
      // Safe fallback.
    }
  }

  return items;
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
    throw new Error("Enter a valid @ucsc.edu email address.");
  }
  const { data, error } = await client.rpc("add_moderator", {
    new_email: email,
    new_role: role,
  });
  if (error) {
    throw new Error(error.message || "Could not add moderator.");
  }
  return String(data || email);
}

export async function updateModeratorRole(
  client: SupabaseClient,
  email: string,
  role: "developer" | "reviewer",
): Promise<void> {
  const { error } = await client.rpc("update_moderator_role", {
    target_email: email,
    new_role: role,
  });
  if (error) {
    throw new Error(error.message || "Could not update moderator role.");
  }
}

export async function removeModerator(
  client: SupabaseClient,
  email: string,
): Promise<void> {
  const { error } = await client.rpc("remove_moderator", {
    target_email: email,
  });
  if (error) {
    throw new Error(error.message || "Could not remove moderator.");
  }
}

export async function moderateRemovePlace(
  client: SupabaseClient,
  placeId: number,
  reply?: string,
): Promise<void> {
  const trimmed = reply?.trim();
  const { error } = await client.rpc("moderate_remove_place", {
    p_place_id: placeId,
    ...(trimmed ? { p_reply: trimmed } : {}),
  });
  if (error) throw new Error(error.message || "Could not remove place.");
}

export async function moderateDismissPlaceReports(
  client: SupabaseClient,
  placeId: number,
  reply?: string,
): Promise<void> {
  const trimmed = reply?.trim();
  const { error } = await client.rpc("moderate_dismiss_place_reports", {
    p_place_id: placeId,
    ...(trimmed ? { p_reply: trimmed } : {}),
  });
  if (error) throw new Error(error.message || "Could not dismiss reports.");
}

export async function moderateRemoveComment(
  client: SupabaseClient,
  commentId: number,
  reply?: string,
): Promise<void> {
  const trimmed = reply?.trim();
  const { error } = await client.rpc("moderate_remove_comment", {
    p_comment_id: commentId,
    ...(trimmed ? { p_reply: trimmed } : {}),
  });
  if (error) throw new Error(error.message || "Could not remove comment.");
}

export async function moderateDismissCommentReports(
  client: SupabaseClient,
  commentId: number,
  reply?: string,
): Promise<void> {
  const trimmed = reply?.trim();
  const { error } = await client.rpc("moderate_dismiss_comment_reports", {
    p_comment_id: commentId,
    ...(trimmed ? { p_reply: trimmed } : {}),
  });
  if (error) throw new Error(error.message || "Could not dismiss reports.");
}

export async function moderateRemovePhoto(
  client: SupabaseClient,
  photoId: number,
  reply?: string,
): Promise<void> {
  const trimmed = reply?.trim();
  const { error } = await client.rpc("moderate_remove_photo", {
    p_photo_id: photoId,
    ...(trimmed ? { p_reply: trimmed } : {}),
  });
  if (error) throw new Error(error.message || "Could not remove photo.");
}

export async function moderateDismissPhotoReports(
  client: SupabaseClient,
  photoId: number,
  reply?: string,
): Promise<void> {
  const trimmed = reply?.trim();
  const { error } = await client.rpc("moderate_dismiss_photo_reports", {
    p_photo_id: photoId,
    ...(trimmed ? { p_reply: trimmed } : {}),
  });
  if (error) throw new Error(error.message || "Could not dismiss reports.");
}

export async function reviewPointAppeal(
  client: SupabaseClient,
  appealId: number,
  decision: "approved" | "rejected",
  reply?: string,
): Promise<void> {
  const trimmed = reply?.trim();
  const { error } = await client.rpc("review_point_appeal", {
    p_appeal_id: appealId,
    p_decision: decision,
    ...(trimmed ? { p_reply: trimmed } : {}),
  });
  if (error) throw new Error(error.message || "Could not review appeal.");
}

export async function replyToPointAppealAsModerator(
  client: SupabaseClient,
  appealId: number,
  rawBody: string,
): Promise<void> {
  const body = rawBody.trim();
  if (!body) throw new Error("Reply cannot be empty.");
  const { error } = await client.rpc("reply_to_point_appeal", {
    p_appeal_id: appealId,
    p_body: body,
  });
  if (error) throw new Error(error.message || "Could not send reply.");
}

export async function closePointAppeal(
  client: SupabaseClient,
  appealId: number,
): Promise<void> {
  const { error } = await client.rpc("close_point_appeal", {
    p_appeal_id: appealId,
  });
  if (error) throw new Error(error.message || "Could not close appeal.");
}

export async function replyToReportAsModerator(
  client: SupabaseClient,
  reportType: "place" | "comment" | "photo",
  reportId: number,
  rawBody: string,
): Promise<void> {
  const body = rawBody.trim();
  if (!body) throw new Error("Reply cannot be empty.");
  const { error } = await client.rpc("reply_to_report", {
    p_report_type: reportType,
    p_report_id: reportId,
    p_body: body,
  });
  if (error) throw new Error(error.message || "Could not send reply.");
}

export async function getAppealHistory(
  client: SupabaseClient,
  scope: "all" | "my" = "all",
  limit = 50,
): Promise<ModerationAppealItem[]> {
  if (typeof client?.rpc !== "function") return [];
  const { data, error } = await client.rpc(
    "get_appeal_history_for_moderation",
    {
      filter_scope: scope,
      limit_count: limit,
    },
  );
  if (error || !Array.isArray(data)) {
    throw new Error(error?.message || "Could not load appeal history.");
  }

  const appeals: ModerationAppealItem[] = (
    data as Record<string, unknown>[]
  ).map((row) => ({
    appealId: Number(row.appeal_id),
    pointEntryId:
      row.point_entry_id != null ? Number(row.point_entry_id) : null,
    appellantName: String(row.appellant_name ?? ""),
    penaltyPoints: Number(row.penalty_points ?? 0),
    penaltyDescription: String(row.penalty_description ?? ""),
    targetType: String(row.target_type ?? ""),
    targetId: row.target_id != null ? Number(row.target_id) : null,
    appealReason: String(row.appeal_reason ?? ""),
    status: String(row.status ?? "pending"),
    reviewerReply: (row.reviewer_reply as string | null) ?? null,
    reviewedByEmail: (row.reviewed_by_email as string | null) ?? null,
    closedAt: (row.closed_at as string | null) ?? null,
    closedByEmail: (row.closed_by_email as string | null) ?? null,
    needsModeratorAttention: Boolean(row.needs_moderator_attention),
    createdAt: String(row.created_at ?? ""),
  }));

  if (appeals.length > 0 && typeof client?.from === "function") {
    try {
      const { data: msgRows } = await client
        .from("appeal_messages")
        .select("id, appeal_id, sender_role, sender_label, body, created_at")
        .in(
          "appeal_id",
          appeals.map((a) => a.appealId),
        )
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });
      if (Array.isArray(msgRows)) {
        const grouped = new Map<number, ThreadMessage[]>();
        for (const m of msgRows as Record<string, unknown>[]) {
          const aid = Number(m.appeal_id);
          const list = grouped.get(aid) ?? [];
          list.push({
            id: Number(m.id),
            senderRole: String(m.sender_role ?? "user"),
            senderLabel: String(m.sender_label ?? ""),
            body: String(m.body ?? ""),
            createdAt: String(m.created_at ?? ""),
          });
          grouped.set(aid, list);
        }
        for (const a of appeals) {
          a.messages = grouped.get(a.appealId);
        }
      }
    } catch {
      // Safe fallback.
    }
  }

  return appeals;
}

export async function reopenPointAppeal(
  client: SupabaseClient,
  appealId: number,
): Promise<void> {
  const { error } = await client.rpc("reopen_point_appeal", {
    p_appeal_id: appealId,
  });
  if (error) throw new Error(error.message || "Could not reopen appeal.");
}

export async function reopenReportThread(
  client: SupabaseClient,
  reportType: "place" | "comment" | "photo",
  reportId: number,
): Promise<void> {
  const { error } = await client.rpc("reopen_report", {
    p_report_type: reportType,
    p_report_id: reportId,
  });
  if (error) throw new Error(error.message || "Could not reopen report.");
}

export async function closeReportThread(
  client: SupabaseClient,
  reportType: "place" | "comment" | "photo",
  reportId: number,
): Promise<void> {
  const { error } = await client.rpc("close_report", {
    p_report_type: reportType,
    p_report_id: reportId,
  });
  if (error) throw new Error(error.message || "Could not close report.");
}

export function formatThreadSender(
  senderLabel: string,
  senderRole: string,
): string {
  const cleanLabel = senderLabel.trim();
  const cleanRole = senderRole.trim();
  if (!cleanLabel) {
    return cleanRole
      ? cleanRole.charAt(0).toUpperCase() + cleanRole.slice(1)
      : "Moderator";
  }
  if (!cleanRole || cleanLabel.toLowerCase() === cleanRole.toLowerCase()) {
    return cleanLabel;
  }
  return `${cleanLabel} (${cleanRole})`;
}

export async function updateModeratorDisplayName(
  client: SupabaseClient,
  rawName: string,
): Promise<string> {
  const trimmed = rawName.trim().replace(/\s+/g, " ");
  if (trimmed.length < 1 || trimmed.length > 32) {
    throw new Error("Moderator display name must be between 1 and 32 characters.");
  }
  const { data, error } = await client.rpc("update_moderator_display_name", {
    new_name: trimmed,
  });
  if (error) {
    throw new Error(error.message || "Could not update moderator display name.");
  }
  return typeof data === "string" && data.trim() ? data : trimmed;
}
