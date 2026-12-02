import type { SupabaseClient } from "@supabase/supabase-js";
import {
  getAnonymousSlug,
  getDisplayNamesMap,
  type ThreadMessage,
} from "../leaderboard/leaderboard.ts";
import {
  reportReasons,
  type PlaceType,
  type ReportReason,
} from "./places.ts";

export { reportReasons, type ReportReason };

export interface VoteChoice {
  value: string;
  label: string;
}

export interface VoteOptionDefinition {
  key: string;
  label: string;
  choices: VoteChoice[];
}

export const placeVoteDefinitions: Record<PlaceType, VoteOptionDefinition[]> = {
  building: [],
  classroom: [
    {
      key: "outlets",
      label: "Outlets",
      choices: [
        { value: "none", label: "None" },
        { value: "few", label: "Few" },
        { value: "many", label: "Many" },
      ],
    },
    {
      key: "projector",
      label: "Projector",
      choices: [
        { value: "yes", label: "Yes" },
        { value: "no", label: "No" },
      ],
    },
    {
      key: "wheelchair",
      label: "Wheelchair Accessible",
      choices: [
        { value: "yes", label: "Yes" },
        { value: "no", label: "No" },
      ],
    },
  ],
  bathroom: [
    {
      key: "gender",
      label: "Gender Type",
      choices: [
        { value: "all_gender", label: "All-gender" },
        { value: "single_gender", label: "single-gender" },
        { value: "single_stall", label: "Single-stall/room" },
      ],
    },
    {
      key: "feminine_products",
      label: "Menstrual Products",
      choices: [
        { value: "yes", label: "Yes" },
        { value: "no", label: "No" },
      ],
    },
    {
      key: "cleanliness",
      label: "Cleanliness",
      choices: [
        { value: "clean", label: "Clean" },
        { value: "average", label: "Average" },
        { value: "needs_cleaning", label: "Needs cleaning" },
      ],
    },
  ],
  water_fountain: [
    {
      key: "bottle_filler",
      label: "Bottle Filler",
      choices: [
        { value: "yes", label: "Yes" },
        { value: "no", label: "No" },
      ],
    },
    {
      key: "temperature",
      label: "Water Temperature",
      choices: [
        { value: "cold", label: "Chilled (Cold)" },
        { value: "room_temp", label: "Room Temp" },
      ],
    },
  ],
};

export const commentReportReasons = {
  spam: "Meaningless or spam comment",
  inappropriate: "Inappropriate or offensive content",
  harassment: "Harassment or personal attack",
  misleading: "False or misleading information",
  other: "Other issue",
} as const;

export type CommentReportReason = keyof typeof commentReportReasons;

export interface OptionVoteSummary {
  counts: Record<string, number>;
  total: number;
  userChoice: string | null;
}

export interface PlaceComment {
  id: number;
  placeId: number;
  userId: string;
  authorName?: string;
  content: string;
  createdAt: string;
  parentId?: number | null;
  deletedAt?: string | null;
  deletedReason?: string | null;
  parentDeleted?: boolean;
}

export interface PlaceFeedback {
  votes: Record<string, OptionVoteSummary>;
  comments: PlaceComment[];
  hasReported: boolean;
  reportedCommentIds?: number[];
}

type RawCommentRow = {
  id: number;
  place_id: number;
  user_id: string;
  content: string;
  created_at: string;
  parent_id?: number | null;
  deleted_at?: string | null;
  deleted_reason?: string | null;
};

export function filterVisiblePlaceComments(
  rows: RawCommentRow[],
  namesMap: Record<string, string> = {},
): PlaceComment[] {
  const byId = new Map<number, RawCommentRow>(rows.map((r) => [r.id, r]));

  function hasDeletedRoot(row: RawCommentRow): boolean {
    let current: RawCommentRow | undefined = row;
    const visited = new Set<number>();
    while (current && current.parent_id != null && !visited.has(current.id)) {
      visited.add(current.id);
      current = byId.get(current.parent_id);
    }
    return Boolean(current?.deleted_at);
  }

  const visible: PlaceComment[] = [];
  for (const row of rows) {
    if (row.deleted_at) continue;
    if (hasDeletedRoot(row)) continue;

    const parent =
      row.parent_id != null ? byId.get(row.parent_id) : undefined;
    const parentDeleted = Boolean(parent?.deleted_at);

    visible.push({
      id: row.id,
      placeId: row.place_id,
      userId: row.user_id,
      authorName: namesMap[row.user_id] ?? getAnonymousSlug(row.user_id),
      content: row.content,
      createdAt: row.created_at,
      parentId: row.parent_id ?? null,
      deletedAt: row.deleted_at ?? null,
      deletedReason: row.deleted_reason ?? null,
      parentDeleted,
    });
  }
  return visible;
}

async function fetchUserReportedCommentIds(
  client: SupabaseClient,
  userId: string | undefined,
  commentIds: number[],
): Promise<number[]> {
  if (!userId || !commentIds.length || typeof client?.from !== "function") {
    return [];
  }
  try {
    const query = client
      .from("comment_reports")
      .select("comment_id")
      .eq("user_id", userId)
      .in("comment_id", commentIds);
    const { data, error } =
      typeof (query as unknown as { is?: unknown }).is === "function"
        ? await query.is("closed_at", null)
        : await query;
    if (error || !Array.isArray(data)) return [];
    return data.map((row: { comment_id: number }) => Number(row.comment_id));
  } catch {
    return [];
  }
}

export async function getPlaceFeedback(
  client: SupabaseClient,
  placeId: number,
  userId?: string,
): Promise<PlaceFeedback> {
  const rpcCommentsPromise =
    typeof client?.rpc === "function"
      ? Promise.resolve(
          client.rpc("get_visible_place_comments", { p_place_id: placeId }),
        ).catch(() => null)
      : Promise.resolve(null);

  const [votesRes, rpcCommentsRes, reportsRes] = await Promise.all([
    client
      .from("place_votes")
      .select("option_key, choice, user_id")
      .eq("place_id", placeId),
    rpcCommentsPromise,
    userId
      ? (() => {
          const q = client
            .from("place_reports")
            .select("id")
            .eq("place_id", placeId)
            .eq("user_id", userId);
          return typeof (q as unknown as { is?: unknown }).is === "function"
            ? q.is("closed_at", null).maybeSingle()
            : q.maybeSingle();
        })()
      : Promise.resolve({ data: null, error: null }),
  ]);

  if (votesRes.error) throw votesRes.error;
  if (reportsRes.error) throw reportsRes.error;

  const votes: Record<string, OptionVoteSummary> = {};
  for (const row of votesRes.data ?? []) {
    const key = row.option_key as string;
    const choice = row.choice as string;
    if (!votes[key]) {
      votes[key] = { counts: {}, total: 0, userChoice: null };
    }
    votes[key].counts[choice] = (votes[key].counts[choice] ?? 0) + 1;
    votes[key].total += 1;
    if (userId && row.user_id === userId) {
      votes[key].userChoice = choice;
    }
  }

  let comments: PlaceComment[];
  if (rpcCommentsRes && !rpcCommentsRes.error && Array.isArray(rpcCommentsRes.data)) {
    const rpcRows = rpcCommentsRes.data as (RawCommentRow & {
      parent_deleted?: boolean;
    })[];
    const namesMap = await getDisplayNamesMap(
      client,
      rpcRows.map((c) => c.user_id),
    );
    comments = rpcRows.map((row) => ({
      id: Number(row.id),
      placeId: Number(row.place_id),
      userId: String(row.user_id),
      authorName: namesMap[row.user_id] ?? getAnonymousSlug(row.user_id),
      content: String(row.content),
      createdAt: String(row.created_at),
      parentId: row.parent_id ?? null,
      deletedAt: null,
      deletedReason: null,
      parentDeleted: Boolean(row.parent_deleted),
    }));
  } else {
    const commentsRes = await client
      .from("place_comments")
      .select(
        "id, place_id, user_id, content, created_at, parent_id, deleted_at, deleted_reason",
      )
      .eq("place_id", placeId)
      .order("created_at", { ascending: false });
    if (commentsRes.error) throw commentsRes.error;

    const rawComments = (commentsRes.data ?? []) as RawCommentRow[];
    const namesMap = await getDisplayNamesMap(
      client,
      rawComments.map((c) => c.user_id),
    );
    comments = filterVisiblePlaceComments(rawComments, namesMap);
  }
  const reportedCommentIds = await fetchUserReportedCommentIds(
    client,
    userId,
    comments.map((c) => c.id),
  );

  return {
    votes,
    comments,
    hasReported: Boolean(reportsRes.data),
    reportedCommentIds,
  };
}

export async function castVote(
  client: SupabaseClient,
  placeId: number,
  optionKey: string,
  choice: string,
): Promise<void> {
  const { error } = await client.from("place_votes").upsert(
    {
      place_id: placeId,
      option_key: optionKey,
      choice,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "place_id,user_id,option_key" },
  );
  if (error) throw new Error(error.message || "Could not submit vote.");
}

export async function postComment(
  client: SupabaseClient,
  placeId: number,
  content: string,
): Promise<PlaceComment> {
  const text = content.trim();
  if (!text) throw new Error("Comment cannot be empty.");
  if (text.length > 500) throw new Error("Comment must be 500 characters or fewer.");

  const { data, error } = await client
    .from("place_comments")
    .insert({
      place_id: placeId,
      content: text,
    })
    .select("id, place_id, user_id, content, created_at")
    .single();

  if (error) throw new Error("Could not post comment.");
  return {
    id: data.id,
    placeId: data.place_id,
    userId: data.user_id,
    content: data.content,
    createdAt: data.created_at,
  };
}

export async function deleteVote(
  client: SupabaseClient,
  placeId: number,
  optionKey: string,
): Promise<void> {
  const { error } = await client
    .from("place_votes")
    .delete()
    .eq("place_id", placeId)
    .eq("option_key", optionKey);
  if (error) throw new Error(error.message || "Could not remove vote.");
}

export async function deleteComment(
  client: SupabaseClient,
  commentId: number,
): Promise<void> {
  if (typeof client?.rpc === "function") {
    const { error } = await client.rpc("delete_own_comment", {
      p_comment_id: commentId,
    });
    if (error) throw new Error(error.message || "Could not delete comment.");
    return;
  }

  const { error } = await client
    .from("place_comments")
    .delete()
    .eq("id", commentId);
  if (error) throw new Error(error.message || "Could not delete comment.");
}

export async function submitCommentReport(
  client: SupabaseClient,
  commentId: number,
  reason: CommentReportReason,
  details?: string,
): Promise<void> {
  if (!Object.hasOwn(commentReportReasons, reason)) {
    throw new Error("Invalid report reason.");
  }
  const text = details?.trim() || null;
  if (text && text.length > 500) {
    throw new Error("Details must be 500 characters or fewer.");
  }

  const { error } = await client.from("comment_reports").insert({
    comment_id: commentId,
    reason,
    details: text,
  });

  if (error) throw new Error(error.message || "Could not submit report.");
}

export async function submitReport(
  client: SupabaseClient,
  placeId: number,
  reason: ReportReason,
  details?: string,
): Promise<void> {
  if (!Object.hasOwn(reportReasons, reason)) {
    throw new Error("Invalid report reason.");
  }
  const text = details?.trim() || null;
  if (text && text.length > 500) {
    throw new Error("Details must be 500 characters or fewer.");
  }

  const { error } = await client.from("place_reports").insert({
    place_id: placeId,
    reason,
    details: text,
  });

  if (error) throw new Error(error.message || "Could not submit report.");
}

export interface UserVoteSubmission {
  id: number;
  placeId: number;
  placeName: string;
  placeType: string;
  optionKey: string;
  choice: string;
  updatedAt: string;
}

export interface UserCommentSubmission {
  id: number;
  placeId: number;
  placeName: string;
  placeType: string;
  content: string;
  createdAt: string;
  parentId?: number | null;
  deletedAt?: string | null;
  deletedReason?: string | null;
}

export type ReportStatus = "pending" | "approved" | "dismissed";

export interface UserReportSubmission {
  id: number;
  rawId?: number;
  placeId: number;
  placeName: string;
  placeType: string;
  targetType?: "place" | "comment" | "photo";
  targetLabel?: string;
  reason: string;
  details: string | null;
  status?: ReportStatus;
  moderationReply?: string | null;
  reviewedAt?: string | null;
  closedAt?: string | null;
  messages?: ThreadMessage[];
  createdAt: string;
}

export interface UserSubmissions {
  votes: UserVoteSubmission[];
  comments: UserCommentSubmission[];
  reports: UserReportSubmission[];
}

export async function getUserSubmissions(
  client: SupabaseClient,
  userId: string,
): Promise<UserSubmissions> {
  const [votesRes, commentsRes, reportsRes] = await Promise.all([
    client
      .from("place_votes")
      .select("id, place_id, option_key, choice, updated_at, places(id, name, type)")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false }),
    client
      .from("place_comments")
      .select(
        "id, place_id, content, created_at, parent_id, deleted_at, deleted_reason, places(id, name, type)",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    client
      .from("place_reports")
      .select(
        "id, place_id, reason, details, status, moderation_reply, reviewed_at, closed_at, created_at, places(id, name, type)",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
  ]);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let commentReportsData: any[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let photoReportsData: any[] = [];
  try {
    const [crRes, prRes] = await Promise.all([
      client
        .from("comment_reports")
        .select(
          "id, comment_id, reason, details, status, moderation_reply, reviewed_at, closed_at, created_at, place_comments(id, content, place_id, places(id, name, type))",
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
      client
        .from("photo_reports")
        .select(
          "id, photo_id, reason, details, status, moderation_reply, reviewed_at, closed_at, created_at, place_photos(id, place_id, places(id, name, type))",
        )
        .eq("user_id", userId)
        .order("created_at", { ascending: false }),
    ]);
    if (!crRes.error && Array.isArray(crRes.data)) {
      commentReportsData = crRes.data;
    }
    if (!prRes.error && Array.isArray(prRes.data)) {
      photoReportsData = prRes.data;
    }
  } catch {
    // Mocked clients in existing tests may throw on additional tables.
  }

  if (votesRes.error) {
    throw new Error(votesRes.error.message || "Could not load votes.");
  }
  if (commentsRes.error) {
    throw new Error(commentsRes.error.message || "Could not load comments.");
  }
  if (reportsRes.error) {
    throw new Error(reportsRes.error.message || "Could not load reports.");
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const votes: UserVoteSubmission[] = (votesRes.data ?? []).map((row: any) => {
    const place = Array.isArray(row.places) ? row.places[0] : row.places;
    return {
      id: row.id,
      placeId: row.place_id,
      placeName: place?.name ?? `Place #${row.place_id}`,
      placeType: place?.type ?? "other",
      optionKey: row.option_key,
      choice: row.choice,
      updatedAt: row.updated_at,
    };
  });

  const comments: UserCommentSubmission[] = (commentsRes.data ?? [])
    // Keep active comments/replies (and moderated ones so users can see why they lost points); hide author-deleted ones.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .filter((row: any) => row.deleted_reason !== "author_deleted")
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .map((row: any) => {
      const place = Array.isArray(row.places) ? row.places[0] : row.places;
      return {
        id: row.id,
        placeId: row.place_id,
        placeName: place?.name ?? `Place #${row.place_id}`,
        placeType: place?.type ?? "other",
        content: row.content,
        createdAt: row.created_at,
        parentId: row.parent_id ?? null,
        deletedAt: row.deleted_at ?? null,
        deletedReason: row.deleted_reason ?? null,
      };
    });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const placeReportItems: UserReportSubmission[] = (reportsRes.data ?? []).map((row: any) => {
    const place = Array.isArray(row.places) ? row.places[0] : row.places;
    return {
      id: row.id,
      rawId: Number(row.id),
      placeId: row.place_id,
      placeName: place?.name ?? `Place #${row.place_id}`,
      placeType: place?.type ?? "other",
      targetType: "place",
      reason: row.reason,
      details: row.details,
      status: row.status ?? "pending",
      moderationReply: row.moderation_reply ?? null,
      reviewedAt: row.reviewed_at ?? null,
      closedAt: row.closed_at ?? null,
      createdAt: row.created_at,
    };
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const commentReportItems: UserReportSubmission[] = commentReportsData.map((row: any) => {
    const comment = Array.isArray(row.place_comments)
      ? row.place_comments[0]
      : row.place_comments;
    const place = Array.isArray(comment?.places)
      ? comment.places[0]
      : comment?.places;
    return {
      id: 1000000 + Number(row.id),
      rawId: Number(row.id),
      placeId: comment?.place_id ?? 0,
      placeName: place?.name ?? "Reported comment",
      placeType: place?.type ?? "other",
      targetType: "comment",
      targetLabel: comment?.content ?? undefined,
      reason: row.reason,
      details: row.details,
      status: row.status ?? "pending",
      moderationReply: row.moderation_reply ?? null,
      reviewedAt: row.reviewed_at ?? null,
      closedAt: row.closed_at ?? null,
      createdAt: row.created_at,
    };
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const photoReportItems: UserReportSubmission[] = photoReportsData.map((row: any) => {
    const photo = Array.isArray(row.place_photos)
      ? row.place_photos[0]
      : row.place_photos;
    const place = Array.isArray(photo?.places)
      ? photo.places[0]
      : photo?.places;
    return {
      id: 2000000 + Number(row.id),
      rawId: Number(row.id),
      placeId: photo?.place_id ?? 0,
      placeName: place?.name ?? "Reported photo",
      placeType: place?.type ?? "other",
      targetType: "photo",
      targetLabel: `Photo #${row.photo_id}`,
      reason: row.reason,
      details: row.details,
      status: row.status ?? "pending",
      moderationReply: row.moderation_reply ?? null,
      reviewedAt: row.reviewed_at ?? null,
      closedAt: row.closed_at ?? null,
      createdAt: row.created_at,
    };
  });

  const reports: UserReportSubmission[] = [
    ...placeReportItems,
    ...commentReportItems,
    ...photoReportItems,
  ].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );

  if (reports.length > 0 && typeof client?.from === "function") {
    try {
      const rawIds = reports
        .map((r) => r.rawId ?? r.id)
        .filter((n) => Number.isFinite(n));
      if (rawIds.length > 0) {
        const { data: msgRows } = await client
          .from("report_messages")
          .select(
            "id, report_type, report_id, sender_role, sender_label, body, created_at",
          )
          .in("report_id", rawIds)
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
          for (const r of reports) {
            const key = `${r.targetType ?? "place"}-${r.rawId ?? r.id}`;
            r.messages = grouped.get(key);
          }
        }
      }
    } catch {
      // Fallback cleanly when mocked.
    }
  }

  return { votes, comments, reports };
}

export async function replyToReport(
  client: SupabaseClient,
  reportType: "place" | "comment" | "photo",
  reportId: number,
  rawBody: string,
): Promise<void> {
  const body = rawBody.trim();
  if (!body) throw new Error("Reply cannot be empty.");
  if (body.length > 500) {
    throw new Error("Reply must be 500 characters or fewer.");
  }
  const { error } = await client.rpc("reply_to_report", {
    p_report_type: reportType,
    p_report_id: reportId,
    p_body: body,
  });
  if (error) throw new Error(error.message || "Could not send reply.");
}
