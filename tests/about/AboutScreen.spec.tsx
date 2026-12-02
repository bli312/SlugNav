import React from "react";
import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import { fireEvent, render } from "@testing-library/react-native";

import AboutScreen from "../../src/components/about/AboutScreen";
import { useOptionalAuth } from "../../src/providers/auth-provider";

const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
}));

jest.mock("@/providers/auth-provider", () => ({
  useOptionalAuth: jest.fn(),
}));

jest.mock("@react-native-vector-icons/material-design-icons", () => ({
  MaterialDesignIcons: () => null,
}));

jest.mock("../../src/assets/slugnav-classes-preview.png", () => 1);
jest.mock("../../src/assets/slugnav-map-preview.png", () => 1);
jest.mock("../../src/assets/slugnav-leaderboard-preview.png", () => 1);

const optionalAuth = useOptionalAuth as jest.Mock;

beforeEach(() => {
  jest.resetAllMocks();
  optionalAuth.mockReturnValue({ session: null });
});

afterEach(() => {
  jest.restoreAllMocks();
});

test("US-4.5-T-1 renders About page instructions and sign-in option before login", async () => {
  const { getByText, getByRole } = await render(<AboutScreen />);

  expect(getByText("About SlugNav")).toBeTruthy();
  expect(getByText("How to Use SlugNav")).toBeTruthy();
  expect(getByText("1. Classes & Schedule")).toBeTruthy();
  expect(getByText("2. Map & Search")).toBeTruthy();
  expect(getByText("3. Walking Routes")).toBeTruthy();
  expect(getByText("4. Community & Leaderboard")).toBeTruthy();
  expect(getByText("5. Class Reminders")).toBeTruthy();
  expect(getByRole("button", { name: "Start Walkthrough" })).toBeTruthy();

  await fireEvent.press(getByRole("button", { name: "Sign in with UCSC" }));
  expect(mockReplace).toHaveBeenCalledWith("/login");
});

test("US-4.5-T-1 walks through preview steps before login without exposing comments or likes", async () => {
  const { getByRole, getByText, queryByRole, queryByText } = await render(
    <AboutScreen />,
  );

  await fireEvent.press(getByRole("button", { name: "Start Walkthrough" }));
  expect(getByText("Step 1 of 5 · Preview")).toBeTruthy();
  expect(getByText("Welcome to SlugNav")).toBeTruthy();
  expect(getByText(/comments, likes, and photos are hidden/i)).toBeTruthy();

  await fireEvent.press(getByRole("button", { name: "Next" }));
  expect(getByText("1. Add your schedule on Classes")).toBeTruthy();
  expect(
    getByText(/Add a manual class to enter a custom class/i),
  ).toBeTruthy();
  expect(
    getByText(
      "Open the map and search for your class code to find its classroom.",
    ),
  ).toBeTruthy();
  expect(queryByRole("button", { name: "Go to Classes" })).toBeNull();

  await fireEvent.press(getByRole("button", { name: "Next" }));
  expect(getByText("2. Search on the campus map")).toBeTruthy();
  expect(
    getByText(/comments, likes\/votes, and uploaded place photos require/i),
  ).toBeTruthy();

  await fireEvent.press(getByRole("button", { name: "Back" }));
  expect(getByText("1. Add your schedule on Classes")).toBeTruthy();

  await fireEvent.press(getByRole("button", { name: "Next" }));
  await fireEvent.press(getByRole("button", { name: "Next" }));
  expect(getByText("3. Plan walking routes")).toBeTruthy();

  await fireEvent.press(getByRole("button", { name: "Next" }));
  expect(getByText("4. Reminders & campus community")).toBeTruthy();

  await fireEvent.press(getByRole("button", { name: "Go to Sign In" }));
  expect(mockPush).toHaveBeenCalledWith("/login");
  expect(queryByText("Welcome to SlugNav")).toBeNull();
});

test("US-4.5-T-1 shows authenticated action shortcuts in walkthrough after login", async () => {
  optionalAuth.mockReturnValue({
    session: { user: { id: "user-1", email: "student@ucsc.edu" } },
  });

  const { getByRole, getByText, queryByRole, queryByText } = await render(
    <AboutScreen />,
  );

  expect(queryByRole("button", { name: "Sign in with UCSC" })).toBeNull();

  await fireEvent.press(getByRole("button", { name: "Start Walkthrough" }));
  expect(getByText("Step 1 of 5")).toBeTruthy();
  expect(queryByText(/comments, likes, and photos are hidden/i)).toBeNull();

  await fireEvent.press(getByRole("button", { name: "Next" }));
  expect(getByText("1. Add your schedule on Classes")).toBeTruthy();

  await fireEvent.press(getByRole("button", { name: "Go to Classes" }));
  expect(mockPush).toHaveBeenCalledWith("/classes");
});
