import { CURRENT_TERM } from "../classes/class_list/classData";
import { useMemo, useState } from "react";
import type { Place } from "../places/places";
import { nearbyPlaces, NEARBY_RADIUS_METERS } from "../places/nearby";
import { searchCategories, type SearchCategory } from "./searchResults";
import { useUserLocation } from "./useUserLocation";

export default function useSearchFilters(places: Place[]) {
  const [categories, setCategories] = useState<SearchCategory[]>(
    Object.keys(searchCategories) as SearchCategory[],
  );
  const [term, setTerm] = useState<number | null>(CURRENT_TERM);
  const [nearMe, setNearMe] = useState(false);
  const location = useUserLocation(nearMe);
  const filteredPlaces = useMemo(() => {
    if (!nearMe) return places;
    return location.status === "found"
      ? nearbyPlaces(places, location.location, NEARBY_RADIUS_METERS)
      : [];
  }, [places, nearMe, location]);
  const locationMessage =
    !nearMe || location.status === "found"
      ? null
      : location.status === "denied"
        ? "Location is off for SlugNav. Allow location access or choose All places in Filters."
        : location.status === "error"
          ? "Couldn't get your location. Choose All places, then Near me to try again."
          : "Finding your location…";
  return {
    categories,
    setCategories,
    term,
    setTerm,
    nearMe,
    setNearMe,
    location,
    places: filteredPlaces,
    locationMessage,
  };
}

export type SearchFilterState = ReturnType<typeof useSearchFilters>;
