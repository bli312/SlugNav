import React from "react";
import { beforeEach, expect, jest, test } from "@jest/globals";
import {
  fireEvent,
  render,
  screen,
  userEvent,
  waitFor,
} from "@testing-library/react-native";
import type { WebViewProps } from "react-native-webview";
import * as Location from "expo-location";
import CampusSearch from "../../src/components/search/CampusSearch";
import * as placesApi from "../../src/components/places/places";
import * as classesApi from "../../src/components/classes/class_list/GetClasses";

jest.mock("expo-router", () => {
  const { useEffect } = jest.requireActual<typeof import("react")>("react");
  return {
    useFocusEffect: (effect: React.EffectCallback) =>
      useEffect(effect, [effect]),
  };
});
jest.mock("@/lib/supabase", () => ({ getSupabase: () => ({}) }));
jest.mock("../../src/components/classes/class_list/GetClasses");
jest.mock("../../src/components/places/places", () => ({
  ...jest.requireActual<typeof import("../../src/components/places/places")>(
    "../../src/components/places/places",
  ),
  getPlaces: jest.fn(),
  createPlace: jest.fn(),
}));
jest.mock("expo-location", () => ({
  requestForegroundPermissionsAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  Accuracy: { Balanced: 3 },
}));
// Records the JavaScript the app sends to update the location dot.
const mockInjected: string[] = [];
jest.mock("react-native-webview", () => {
  const { forwardRef, useImperativeHandle } =
    jest.requireActual<typeof import("react")>("react");
  const { View } =
    jest.requireActual<typeof import("react-native")>("react-native");
  return {
    WebView: forwardRef((props: WebViewProps, ref) => {
      useImperativeHandle(ref, () => ({
        injectJavaScript: (script: string) => mockInjected.push(script),
      }));
      return <View testID="map" {...props} />;
    }),
  };
});

// Synthetic places: the fountain is about 182 ft north of the room,
// and the bathroom is about 0.7 mi away.
const room: placesApi.Place = {
  id: 1,
  name: "Sample Room",
  type: "classroom",
  latitude: 37,
  longitude: -122,
};
const fountain: placesApi.Place = {
  id: 2,
  name: "Sample Fountain",
  type: "water_fountain",
  latitude: 37.0005,
  longitude: -122,
};
const farBathroom: placesApi.Place = {
  id: 3,
  name: "Far Bathroom",
  type: "bathroom",
  latitude: 37.01,
  longitude: -122,
};

const location = jest.mocked(Location);
const allowLocation = (latitude: number, longitude: number) => {
  location.requestForegroundPermissionsAsync.mockResolvedValue({
    granted: true,
  } as Location.LocationPermissionResponse);
  location.getCurrentPositionAsync.mockResolvedValue({
    coords: { latitude, longitude },
  } as Location.LocationObject);
};

beforeEach(() => {
  jest.clearAllMocks();
  mockInjected.length = 0;
  jest
    .mocked(placesApi)
    .getPlaces.mockResolvedValue([fountain, farBathroom, room]);
  jest.mocked(classesApi).getClasses.mockResolvedValue([]);
});

const mapHTML = (): string => screen.getByTestId("map").props.source.html;
test("loaded places stay in search results until a place is selected", async () => {
  const user = userEvent.setup();
  await render(<CampusSearch />);
  await fireEvent(screen.getByLabelText("Search classes and places"), "focus");
  await screen.findByText("3 results");
  await user.press(screen.getByRole("button", { name: "Back to map" }));
  expect(mapHTML()).toContain("const markers = []");
});

async function nearMe(user: ReturnType<typeof userEvent.setup>) {
  await user.press(screen.getByRole("button", { name: /^Filters/ }));
  await user.press(
    screen.getByRole("radio", { name: "Near me (within 1,000 ft)" }),
  );
  await user.press(screen.getByRole("button", { name: "Close filters" }));
}

test("distance and categories filter search results, with nearby results closest first", async () => {
  const user = userEvent.setup();
  allowLocation(37, -122);
  await render(<CampusSearch />);
  expect(location.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  await nearMe(user);
  await fireEvent(screen.getByLabelText("Search classes and places"), "focus");
  expect(
    (await screen.findAllByText(/ · \d+ ft$/)).map(
      (item) => item.props.children,
    ),
  ).toEqual(["Classroom · 0 ft", "Water fountain · 182 ft"]);
  expect(screen.queryByText("Far Bathroom")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: /^Filters/ }));
  await user.press(screen.getByRole("checkbox", { name: "Classrooms" }));
  await user.press(screen.getByRole("button", { name: "Close filters" }));
  expect(screen.queryByText("Sample Room")).not.toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: /^Filters/ }));
  await user.press(screen.getByRole("radio", { name: "All places" }));
  await user.press(screen.getByRole("button", { name: "Close filters" }));
  expect(screen.getByText("Far Bathroom")).toBeOnTheScreen();
  expect(screen.queryByText("Sample Room")).not.toBeOnTheScreen();
});

test("Near me shows a location dot, and All places removes it", async () => {
  const user = userEvent.setup();
  allowLocation(37, -122);
  await render(<CampusSearch />);
  await nearMe(user);
  await waitFor(() =>
    expect(mockInjected).toContain(
      'window.setUserLocation?.({"latitude":37,"longitude":-122}, true); true;',
    ),
  );
  await user.press(screen.getByRole("button", { name: /^Filters/ }));
  await user.press(screen.getByRole("radio", { name: "All places" }));
  await user.press(screen.getByRole("button", { name: "Close filters" }));
  expect(
    mockInjected
      .filter((script) => script.startsWith("window.setUserLocation?.("))
      .at(-1),
  ).toBe("window.setUserLocation?.(null, true); true;");
});

test("Near me does not fall back to distant results when nothing is nearby", async () => {
  const user = userEvent.setup();
  allowLocation(38, -122);
  await render(<CampusSearch />);
  await nearMe(user);
  await user.type(screen.getByLabelText("Search classes and places"), "Sample");
  expect(await screen.findByText("No matching results.")).toBeOnTheScreen();
});

test("Near me includes classes linked to nearby places and excludes distant or unmapped classes", async () => {
  const distantBuilding: placesApi.Place = { ...farBathroom, type: "building" };
  jest.mocked(placesApi.getPlaces).mockResolvedValue([room, distantBuilding]);
  jest.mocked(classesApi.getClasses).mockResolvedValue(
    [
      { id: "1", title: "Nearby course", placeId: room.id },
      { id: "2", title: "Distant course", placeId: distantBuilding.id },
      { id: "3", title: "Unmapped course", placeId: null },
    ].map((item) => ({
      ...item,
      ownerId: null,
      term: 2268,
      courseCode: null,
      instructor: null,
      saved: false,
      meetings: [],
    })),
  );
  allowLocation(37, -122);
  const user = userEvent.setup();
  await render(<CampusSearch />);
  await nearMe(user);
  await user.type(screen.getByLabelText("Search classes and places"), "course");
  expect(await screen.findByText("Nearby course")).toBeOnTheScreen();
  expect(screen.queryByText("Distant course")).not.toBeOnTheScreen();
  expect(screen.queryByText("Unmapped course")).not.toBeOnTheScreen();
});

test("denied location access explains how to switch back to All places", async () => {
  const user = userEvent.setup();
  location.requestForegroundPermissionsAsync.mockResolvedValue({
    granted: false,
  } as Location.LocationPermissionResponse);
  await render(<CampusSearch />);
  await nearMe(user);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /Location is off for SlugNav/,
  );
  expect(location.getCurrentPositionAsync).not.toHaveBeenCalled();
  await user.press(screen.getByRole("button", { name: /^Filters/ }));
  await user.press(screen.getByRole("radio", { name: "All places" }));
  await user.press(screen.getByRole("button", { name: "Close filters" }));
  expect(screen.queryByRole("alert")).not.toBeOnTheScreen();
  await user.type(screen.getByLabelText("Search classes and places"), "Sample");
  expect(screen.getByText("Sample Room")).toBeOnTheScreen();
  expect(screen.getByText("Sample Fountain")).toBeOnTheScreen();
});

test("filtering and browsing results keeps the selected place until another is chosen", async () => {
  const user = userEvent.setup();
  allowLocation(37, -122);
  await render(<CampusSearch />);
  await nearMe(user);
  await user.type(
    screen.getByLabelText("Search classes and places"),
    "Sample Fountain",
  );
  await user.press(
    await screen.findByRole("button", { name: /^Sample Fountain/ }),
  );
  expect(mapHTML()).toContain("L.marker([37.0005, -122])");
  expect(mapHTML()).toContain(".openPopup()");
  const selectedMap = mapHTML();
  await user.press(screen.getByRole("button", { name: /^Filters/ }));
  await user.press(screen.getByRole("checkbox", { name: "Water fountains" }));
  await user.press(screen.getByRole("button", { name: "Close filters" }));
  expect(mapHTML()).toBe(selectedMap);
  expect(screen.getByText("Sample Fountain")).toBeOnTheScreen();
  await user.clear(screen.getByLabelText("Search classes and places"));
  await user.type(screen.getByLabelText("Search classes and places"), "Sample");
  expect(screen.queryByText("Sample Fountain")).not.toBeOnTheScreen();
  expect(screen.getByText("Sample Room")).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Back to map" }));
  expect(mapHTML()).toBe(selectedMap);
  expect(screen.getByText("Sample Fountain")).toBeOnTheScreen();
  await fireEvent(screen.getByLabelText("Search classes and places"), "focus");
  await user.press(screen.getByText("Sample Room"));
  expect(mapHTML()).toContain("L.marker([37, -122])");
  expect(mapHTML()).not.toContain("L.marker([37.0005, -122])");
});

test("typed searches respect Near me instead of silently ignoring distance", async () => {
  const user = userEvent.setup();
  allowLocation(37, -122);
  await render(<CampusSearch />);
  await nearMe(user);
  await user.type(screen.getByLabelText("Search classes and places"), "Far");
  expect(await screen.findByText("No matching results.")).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: /^Filters/ }));
  await user.press(screen.getByRole("radio", { name: "All places" }));
  await user.press(screen.getByRole("button", { name: "Close filters" }));
  expect(
    screen.getByRole("button", { name: "Far Bathroom Bathroom" }),
  ).toBeOnTheScreen();
});
