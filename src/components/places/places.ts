import type { SupabaseClient } from "@supabase/supabase-js";
import { isMapLocation, type MapLocation } from "../leaflet/mapLocation.ts";

export const studentPlaceTypes = {
  classroom: "Classroom",
  bathroom: "Bathroom",
  water_fountain: "Water fountain",
} as const;
export const placeTypes = { ...studentPlaceTypes, building: "Building" } as const;
export type PlaceType = keyof typeof placeTypes;
export type Place = MapLocation & { id: number; name: string; type: PlaceType };

export const reportReasons = {
  inaccurate: "Inaccurate location or details",
  inappropriate: "Inappropriate or offensive content",
  duplicate: "Duplicate place",
  closed: "Closed or removed",
  other: "Other issue",
} as const;

export type ReportReason = keyof typeof reportReasons;

export const REPORT_WARNING_THRESHOLD = 3;

export interface PlaceReportReasonCount {
  reason: ReportReason;
  count: number;
}

export interface PlaceReportSummary {
  placeId: number;
  totalReports: number;
  reasons: PlaceReportReasonCount[];
}

export function formatPlaceReportSummary(summary: PlaceReportSummary): string {
  const userWord = summary.totalReports === 1 ? "user" : "users";
  const reasonParts = summary.reasons
    .filter((entry) => entry.count > 0)
    .map(
      (entry) =>
        `${reportReasons[entry.reason] ?? entry.reason} (${entry.count})`,
    );
  if (reasonParts.length === 0) {
    return `Reported by ${summary.totalReports} ${userWord}`;
  }
  return `Reported by ${summary.totalReports} ${userWord} because: ${reasonParts.join(", ")}`;
}

export async function getPlaces(client: SupabaseClient): Promise<Place[]> {
  const places: Place[] = [];
  while (true) {
    const { data, error } = await client
      .from("places")
      .select("id, name, type, latitude, longitude")
      .is("deleted_at", null)
      .order("name")
      .order("id")
      .range(places.length, places.length + 499)
      .overrideTypes<Place[], { merge: false }>();
    if (error) throw error;
    if (!data?.length) return places;
    places.push(...data);
  }
}

export async function createPlace(
  client: SupabaseClient,
  name: string,
  type: string,
  location: MapLocation | null,
): Promise<Place> {
  if (!name.trim()) throw new Error("Enter a place name.");
  if (!Object.hasOwn(studentPlaceTypes, type))
    throw new Error("Choose a place type.");
  if (!isMapLocation(location))
    throw new Error("Choose a location on the map.");
  const { data, error } = await client
    .from("places")
    .insert({
      name: name.trim(),
      type,
      latitude: location.latitude,
      longitude: location.longitude,
    })
    .select("id, name, type, latitude, longitude")
    .single();
  if (error) throw new Error("Could not save the place. Please try again.");
  return data as Place;
}

export async function getPlaceReportSummaries(
  client: SupabaseClient,
): Promise<Record<number, PlaceReportSummary>> {
  if (typeof client?.rpc !== "function") return {};

  const { data, error } = await client.rpc("get_place_report_summaries");
  if (error || !Array.isArray(data)) return {};

  const summaries: Record<number, PlaceReportSummary> = {};
  for (const row of data as {
    place_id: number;
    total_reports: number;
    reason: ReportReason;
    reason_count: number;
  }[]) {
    const placeId = Number(row.place_id);
    if (!summaries[placeId]) {
      summaries[placeId] = {
        placeId,
        totalReports: Number(row.total_reports ?? 0),
        reasons: [],
      };
    }
    summaries[placeId].reasons.push({
      reason: row.reason,
      count: Number(row.reason_count ?? 0),
    });
  }

  return summaries;
}
