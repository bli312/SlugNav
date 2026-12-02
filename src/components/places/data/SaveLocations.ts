import type { SupabaseClient } from "@supabase/supabase-js";
import type { Location } from "./Locations.ts";
import { isMapLocation } from "../../leaflet/mapLocation.ts";

type ImportedPlace = {
  import_key: string;
  pisa_names: string[];
  name: string;
  type: "classroom" | "building";
  latitude: number;
  longitude: number;
};

export function classroomPlaces(locations: Location[]): ImportedPlace[] {
  const places = new Map<string, ImportedPlace>();
  for (const location of locations) {
    const building = location.building;
    if (!building || !isMapLocation(building)) {
      throw new Error(`Missing or invalid coordinates for ${location.name}`);
    }
    const room = isMapLocation(location.room) ? location.room : undefined;
    const coordinates = room ?? building;
    const type = room ? "classroom" : "building";
    const key = `pisa:${type}:${building.name}:${room?.name ?? ""}`;
    const place = places.get(key) ?? {
      import_key: key,
      pisa_names: [],
      name: room ? location.name : building.name,
      type,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
    };
    const alias = location.pisaName.trim().replace(/\s+/g, " ").toLowerCase();
    if (!alias) throw new Error(`Missing PISA name for ${location.name}`);
    if (!place.pisa_names.includes(alias)) place.pisa_names.push(alias);
    places.set(key, place);
  }
  return [...places.values()];
}

export async function saveLocations(
  client: SupabaseClient,
  locations: Location[],
) {
  if (!locations.length) {
    throw new Error("No locations imported!");
  }
  const formattedLocations = classroomPlaces(locations);
  const { data, error } = await client.rpc("import_class_places", {
    p_places: formattedLocations,
  });
  return { formattedLocations, data, error };
}
