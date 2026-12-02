import type { SupabaseClient } from "@supabase/supabase-js";

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  totalPoints: number;
  contributionsCount: number;
}

export interface UserRankSummary {
  rank: number | null;
  userId: string;
  displayName: string;
  totalPoints: number;
  contributionsCount: number;
}

export interface PointsHistoryEntry {
  id: number;
  points: number;
  category: string;
  description: string;
  createdAt: string;
}

export interface ContributionPointStatus {
  points: number;
  message: string;
  allowZero: boolean;
}

export interface ThreadMessage {
  id: number;
  senderRole: string;
  senderLabel: string;
  body: string;
  createdAt: string;
}

export function getAnonymousSlug(userId: string): string {
  if (!userId) return "Anonymous Slug";
  const hex = userId.replace(/-/g, "").slice(0, 4);
  return `Slug ${hex}`;
}

export function formatPoints(points: number): string {
  return `${points.toLocaleString()} pt${points === 1 ? "" : "s"}`;
}

export function formatSignedPoints(points: number): string {
  const abs = Math.abs(points);
  const unit = abs === 1 ? "pt" : "pts";
  if (points > 0) return `+${points.toLocaleString()} ${unit}`;
  if (points < 0) return `-${abs.toLocaleString()} ${unit}`;
  return "0 pts";
}

export async function getLeaderboard(
  client: SupabaseClient,
  limit = 50,
): Promise<LeaderboardEntry[]> {
  const { data, error } = await client.rpc("get_leaderboard", {
    limit_count: limit,
  });

  if (error) {
    // Graceful fallback to view if RPC fails or during alternative schema access
    const { data: viewData, error: viewError } = await client
      .from("leaderboard_view")
      .select("rank, user_id, display_name, total_points, contributions_count")
      .order("rank", { ascending: true })
      .limit(limit);

    if (viewError) {
      throw new Error("Could not load leaderboard.");
    }

    return (viewData ?? []).map((row: Record<string, unknown>) => ({
      rank: Number(row.rank),
      userId: String(row.user_id),
      displayName:
        String(row.display_name || "") ||
        getAnonymousSlug(String(row.user_id)),
      totalPoints: Number(row.total_points ?? 0),
      contributionsCount: Number(row.contributions_count ?? 0),
    }));
  }

  return (data ?? []).map((row: Record<string, unknown>) => ({
    rank: Number(row.rank),
    userId: String(row.user_id),
    displayName:
      String(row.display_name || "") ||
      getAnonymousSlug(String(row.user_id)),
    totalPoints: Number(row.total_points ?? 0),
    contributionsCount: Number(row.contributions_count ?? 0),
  }));
}

export async function getUserRank(
  client: SupabaseClient,
  userId: string,
): Promise<UserRankSummary> {
  if (!userId) {
    throw new Error("User ID is required.");
  }

  const { data, error } = await client.rpc("get_user_rank", {
    target_user_id: userId,
  });

  if (error || !data || data.length === 0) {
    // If user has not ranked yet or query encounters an error, return default unranked state
    return {
      rank: null,
      userId,
      displayName: getAnonymousSlug(userId),
      totalPoints: 0,
      contributionsCount: 0,
    };
  }

  const row = data[0] as Record<string, unknown>;
  return {
    rank: row.rank != null ? Number(row.rank) : null,
    userId: String(row.user_id),
    displayName:
      String(row.display_name || "") ||
      getAnonymousSlug(String(row.user_id)),
    totalPoints: Number(row.total_points ?? 0),
    contributionsCount: Number(row.contributions_count ?? 0),
  };
}

export async function updateDisplayName(
  client: SupabaseClient,
  userId: string,
  rawName: string,
): Promise<string> {
  if (!userId) {
    throw new Error("Sign in to update your display name.");
  }

  const trimmed = rawName.trim();
  if (trimmed === "") {
    throw new Error("Display name cannot be blank.");
  }
  if (trimmed.length > 32) {
    throw new Error("Display name must be 32 characters or fewer.");
  }

  const { error } = await client.from("user_profiles").upsert(
    {
      user_id: userId,
      display_name: trimmed,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id" },
  );

  if (error) {
    throw new Error("Could not update display name.");
  }

  return trimmed;
}

export async function getUserPointsHistory(
  client: SupabaseClient,
  userId: string,
  limit = 20,
): Promise<PointsHistoryEntry[]> {
  if (!userId) return [];
  if (typeof client?.rpc === "function") {
    const { data, error } = await client.rpc("get_user_points_history", {
      limit_count: limit,
    });
    if (!error && Array.isArray(data)) {
      return data.map((row: Record<string, unknown>) => ({
        id: Number(row.id),
        points: Number(row.points ?? 0),
        category: String(row.category ?? ""),
        description: String(row.description ?? ""),
        createdAt: String(row.created_at ?? ""),
      }));
    }
  }
  if (typeof client?.from !== "function") return [];

  const { data, error } = await client
    .from("user_points")
    .select("id, points, category, description, created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);

  if (error || !Array.isArray(data)) {
    throw new Error("Could not load points history.");
  }

  return data.map((row: Record<string, unknown>) => ({
    id: Number(row.id),
    points: Number(row.points ?? 0),
    category: String(row.category ?? ""),
    description: String(row.description ?? ""),
    createdAt: String(row.created_at ?? ""),
  }));
}

export async function getContributionPointStatus(
  client: SupabaseClient,
  referenceType: "place" | "photo" | "comment" | "vote",
  referenceId: string,
  defaultPoints: number,
  defaultMessage: string,
): Promise<ContributionPointStatus> {
  if (typeof client?.rpc !== "function") {
    return {
      points: defaultPoints,
      message: defaultMessage,
      allowZero: false,
    };
  }

  const { data, error } = await client.rpc("get_contribution_point_status", {
    p_reference_type: referenceType,
    p_reference_id: referenceId,
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    return {
      points: defaultPoints,
      message: defaultMessage,
      allowZero: false,
    };
  }

  const row = data[0] as Record<string, unknown>;
  const awarded = Number(row.points_awarded ?? defaultPoints);
  const desc = String(row.description ?? "").trim();

  if (awarded === 0) {
    return {
      points: 0,
      message: desc || defaultMessage,
      allowZero: true,
    };
  }

  return {
    points: awarded,
    message: defaultMessage,
    allowZero: false,
  };
}

export async function getDisplayNamesMap(
  client: SupabaseClient,
  userIds: string[],
): Promise<Record<string, string>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (!uniqueIds.length || typeof client?.from !== "function") return {};

  try {
    const { data, error } = await client
      .from("user_profiles")
      .select("user_id, display_name")
      .in("user_id", uniqueIds);

    if (error || !Array.isArray(data)) return {};

    const map: Record<string, string> = {};
    for (const row of data as {
      user_id: string;
      display_name: string | null;
    }[]) {
      if (row.display_name?.trim()) {
        map[row.user_id] = row.display_name.trim();
      }
    }
    return map;
  } catch {
    return {};
  }
}
