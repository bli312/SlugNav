import { useEffect, useState } from "react";
import * as Location from "expo-location";
import { findUserLocation, type UserLocation } from "../places/userLocation";

export function useUserLocation(enabled: boolean): UserLocation {
  const [state, setState] = useState<UserLocation>({ status: "off" });
  useEffect(() => {
    if (!enabled) {
      setState({ status: "off" });
      return;
    }
    let active = true;
    setState({ status: "finding" });
    void findUserLocation({
      requestForegroundPermissionsAsync: () =>
        Location.requestForegroundPermissionsAsync(),
      getCurrentPositionAsync: () =>
        Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        }),
    }).then((result) => {
      if (active) setState(result);
    });
    return () => {
      active = false;
    };
  }, [enabled]);
  return state;
}
