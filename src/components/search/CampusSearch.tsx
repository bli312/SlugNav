import React, { useEffect, useMemo, useRef, useState } from "react";
import { Keyboard } from "react-native";
import Button from "../ui/Button";
import PlaceFeedbackModal from "../places/PlaceFeedbackModal";
import PlaceMap from "../places/PlaceMap";
import type { Place } from "../places/places";
import SelectedPlaceCard from "./SelectedPlaceCard";
import SearchPanel from "./SearchPanel";
import useCampusSearch from "./useCampusSearch";
import useSearchFilters from "./useSearchFilters";
import { placeToMarker } from "./explore";
import RoutePlanner from "../routing/RoutePlanner";
import type { RouteField } from "../routing/useRoutePlanner";
import type { WalkingRoute } from "../../lib/walkingRoute";

type Props = {
  initialPlaceId?: number;
};

export default function CampusSearch({ initialPlaceId }: Props = {}) {
  const {
    classes,
    places,
    reportSummaries,
    refreshReportSummaries,
    loading,
    error,
    addPlace,
  } = useCampusSearch();
  const filters = useSearchFilters(places);
  const [search, setSearch] = useState("");
  const [resultsOpen, setResultsOpen] = useState(false);
  const [selectedPlace, setSelectedPlace] = useState<Place | null>(null);
  const [feedbackVisible, setFeedbackVisible] = useState(false);
  const [routePlannerVisible, setRoutePlannerVisible] = useState(false);
  const [routeField, setRouteField] = useState<RouteField | null>(null);
  const [route, setRoute] = useState<WalkingRoute | null>(null);
  const handledInitialPlaceRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!initialPlaceId) {
      handledInitialPlaceRef.current = undefined;
      return;
    }
    if (handledInitialPlaceRef.current === initialPlaceId) return;
    const match = places.find((p) => p.id === initialPlaceId);
    if (match) {
      handledInitialPlaceRef.current = initialPlaceId;
      setResultsOpen(false);
      setRoutePlannerVisible(false);
      setSelectedPlace(match);
    }
  }, [initialPlaceId, places]);
  const selectedReportSummary = selectedPlace
    ? reportSummaries[selectedPlace.id]
    : undefined;
  const markers = useMemo(
    () =>
      selectedPlace
        ? [
            {
              ...placeToMarker(selectedPlace, selectedReportSummary),
              openPopup: true,
            },
          ]
        : [],
    [selectedPlace, selectedReportSummary],
  );

  function select(place: Place) {
    Keyboard.dismiss();
    setResultsOpen(false);
    setSelectedPlace(place);
  }

  return (
    <PlaceMap
      markers={markers}
      userLocation={
        filters.nearMe && filters.location.status === "found"
          ? filters.location.location
          : null
      }
      onPlaceAdded={(place) => {
        addPlace(place);
        select(place);
      }}
      route={route?.geometry ?? null}
      mapHidden={routePlannerVisible ? routeField !== null : resultsOpen}
    >
      {routePlannerVisible ? (
        <RoutePlanner
          classes={classes}
          filters={filters}
          destination={selectedPlace}
          loading={loading}
          searchError={error}
          route={route}
          onRouteChange={setRoute}
          editing={routeField}
          onEdit={setRouteField}
          onClose={() => {
            setRoutePlannerVisible(false);
            setRouteField(null);
          }}
        />
      ) : (
        <>
          <SearchPanel
            classes={classes}
            filters={filters}
            query={search}
            onQueryChange={(value) => {
              setSearch(value);
              setResultsOpen(true);
            }}
            onFocus={() => setResultsOpen(true)}
            loading={loading}
            error={error}
            open={resultsOpen}
            onSelect={select}
            onClose={() => setResultsOpen(false)}
          >
            <Button
              title="Get route"
              onPress={() => {
                setResultsOpen(false);
                setRoutePlannerVisible(true);
              }}
              style={{ marginLeft: "auto" }}
            />
          </SearchPanel>
          {selectedPlace && !resultsOpen && (
            <SelectedPlaceCard
              place={selectedPlace}
              reportSummary={selectedReportSummary}
              onFeedback={() => setFeedbackVisible(true)}
            />
          )}
        </>
      )}
      <PlaceFeedbackModal
        place={selectedPlace}
        reportSummary={selectedReportSummary}
        visible={feedbackVisible}
        onClose={() => setFeedbackVisible(false)}
        onReportSubmitted={() => void refreshReportSummaries()}
      />
    </PlaceMap>
  );
}
