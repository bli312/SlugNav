import React, { useEffect } from "react";
import { Text, View } from "react-native";
import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import WalkthroughBanner from "../../src/components/about/WalkthroughBanner";
import { walkthroughStorageKey } from "../../src/components/about/walkthroughStorage";
import AboutScreen from "../../src/components/about/AboutScreen";
import { useOptionalAuth } from "../../src/providers/auth-provider";
import {
  WalkthroughProvider,
  useWalkthrough,
} from "../../src/providers/walkthrough-provider";

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockDismissTo = jest.fn();
const mockMemoryStore = new Map<string, string>();
let mockPathname = "/";

jest.mock("expo-router", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({
    push: (path: string) => {
      mockPush(path);
      mockPathname = path;
    },
    replace: (path: string) => {
      mockReplace(path);
      mockPathname = path;
    },
    dismissTo: (path: string) => {
      mockDismissTo(path);
      mockPathname = path;
    },
  }),
}));

jest.mock("@/providers/auth-provider", () => ({
  useOptionalAuth: jest.fn(),
}));

jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async (key: string) => mockMemoryStore.get(key) ?? null),
    setItem: jest.fn(async (key: string, value: string) => {
      mockMemoryStore.set(key, value);
    }),
    removeItem: jest.fn(async (key: string) => {
      mockMemoryStore.delete(key);
    }),
  },
}));

jest.mock("@react-native-vector-icons/material-design-icons", () => ({
  MaterialDesignIcons: () => null,
}));

jest.mock("../../src/assets/slugnav-classes-preview.png", () => 1);
jest.mock("../../src/assets/slugnav-map-preview.png", () => 1);
jest.mock("../../src/assets/slugnav-leaderboard-preview.png", () => 1);

const optionalAuth = useOptionalAuth as jest.Mock;

function HomeStub({ userId }: { userId: string }) {
  const { checkNewUser } = useWalkthrough();
  useEffect(() => {
    checkNewUser(userId);
  }, [userId, checkNewUser]);
  return (
    <View>
      <Text>Home Screen</Text>
      <WalkthroughBanner screen="classes" />
      <WalkthroughBanner screen="map" />
    </View>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockMemoryStore.clear();
  mockPathname = "/";
  optionalAuth.mockReturnValue({
    session: { user: { id: "new-slug", email: "slug@ucsc.edu" } },
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

test("US-4.5-T-1 auto-opens walkthrough for a new user and persists completion on skip", async () => {
  const { getByText, getByRole, queryByText, unmount } = await render(
    <WalkthroughProvider>
      <HomeStub userId="new-slug" />
    </WalkthroughProvider>,
  );

  await waitFor(() => expect(getByText("Welcome to SlugNav")).toBeTruthy());

  await fireEvent.press(getByRole("button", { name: "Skip walkthrough" }));
  expect(queryByText("Welcome to SlugNav")).toBeNull();
  expect(AsyncStorage.setItem).toHaveBeenCalledWith(
    walkthroughStorageKey("new-slug"),
    "true",
  );
  expect(mockMemoryStore.get(walkthroughStorageKey("new-slug"))).toBe("true");

  await unmount();

  const second = await render(
    <WalkthroughProvider>
      <HomeStub userId="new-slug" />
    </WalkthroughProvider>,
  );
  await waitFor(() =>
    expect(AsyncStorage.getItem).toHaveBeenCalledWith(
      walkthroughStorageKey("new-slug"),
    ),
  );
  expect(second.queryByText("Welcome to SlugNav")).toBeNull();
  await second.unmount();
});

test("US-4.5-T-1 supports cross-page guided flow from Classes back to Map and marks done", async () => {
  const { getByText, getByRole, queryByText } = await render(
    <WalkthroughProvider>
      <HomeStub userId="new-slug" />
    </WalkthroughProvider>,
  );

  await waitFor(() => expect(getByText("Welcome to SlugNav")).toBeTruthy());

  await fireEvent.press(getByRole("button", { name: "Next" }));
  expect(getByText("1. Add your schedule on Classes")).toBeTruthy();

  await fireEvent.press(getByRole("button", { name: "Go to Classes" }));
  expect(mockPush).toHaveBeenCalledWith("/classes");
  expect(queryByText("1. Add your schedule on Classes")).toBeNull();
  expect(getByText("Walkthrough · Step 2 of 5")).toBeTruthy();

  await fireEvent.press(getByRole("button", { name: "Next: Map & Search" }));
  expect(mockDismissTo).toHaveBeenCalledWith("/");
  expect(mockPush).not.toHaveBeenCalledWith("/");
  expect(getByText("2. Search on the campus map")).toBeTruthy();

  mockDismissTo.mockClear();
  mockReplace.mockClear();
  mockPush.mockClear();

  await fireEvent.press(getByRole("button", { name: "Go to Map" }));
  expect(mockDismissTo).not.toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
  expect(mockPush).not.toHaveBeenCalled();
  expect(getByText("Walkthrough · Step 3 of 5")).toBeTruthy();

  await fireEvent.press(
    getByRole("button", { name: "Next: Walking Routes" }),
  );
  expect(getByText("3. Plan walking routes")).toBeTruthy();

  await fireEvent.press(getByRole("button", { name: "Next" }));
  expect(getByText("4. Reminders & campus community")).toBeTruthy();

  await fireEvent.press(getByRole("button", { name: "Done" }));
  expect(queryByText("4. Reminders & campus community")).toBeNull();
  expect(mockMemoryStore.get(walkthroughStorageKey("new-slug"))).toBe("true");
});

test("US-4.5-T-1 allows replaying walkthrough from AboutScreen even after prior completion", async () => {
  mockMemoryStore.set(walkthroughStorageKey("new-slug"), "true");

  const { getByRole, getByText, queryByText } = await render(
    <WalkthroughProvider>
      <AboutScreen />
    </WalkthroughProvider>,
  );

  expect(queryByText("Welcome to SlugNav")).toBeNull();
  await fireEvent.press(getByRole("button", { name: "Start Walkthrough" }));
  expect(getByText("Welcome to SlugNav")).toBeTruthy();

  await fireEvent.press(getByRole("button", { name: "Next" }));
  await fireEvent.press(getByRole("button", { name: "Next" }));
  await fireEvent.press(getByRole("button", { name: "Next" }));
  await fireEvent.press(getByRole("button", { name: "Next" }));
  await fireEvent.press(getByRole("button", { name: "Open Settings" }));
  expect(mockPush).toHaveBeenCalledWith("/settings");
});

test("US-4.5-T-1 throws when useWalkthrough is called outside WalkthroughProvider", async () => {
  function BadConsumer() {
    useWalkthrough();
    return null;
  }
  await expect(render(<BadConsumer />)).rejects.toThrow(
    "useWalkthrough must be used inside WalkthroughProvider.",
  );
});
