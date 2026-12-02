import React from "react";
import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import { render, fireEvent } from "@testing-library/react-native";

import LoginScreen from "../../src/app/login";
import { isSupabaseConfigured } from "../../src/lib/supabase";
import { useAuth } from "../../src/providers/auth-provider";

const mockPush = jest.fn();

jest.mock("expo-router", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock("@/lib/supabase", () => ({
  isSupabaseConfigured: jest.fn(),
}));

jest.mock("@/providers/auth-provider", () => ({
  useAuth: jest.fn(),
}));

jest.mock("@react-native-vector-icons/material-design-icons", () => ({
  MaterialDesignIcons: () => null,
}));

jest.mock("../../src/assets/slugnav-map-preview.png", () => 1);
jest.mock("../../src/assets/slugnav-classes-preview.png", () => 1);
jest.mock("../../src/assets/slugnav-leaderboard-preview.png", () => 1);
jest.mock("../../src/assets/slugnav-logo.png", () => 1);
jest.mock("../../src/assets/google-sign-in.png", () => 1);

const mockSignIn = jest.fn();

const auth = useAuth as jest.Mock;
const configured = isSupabaseConfigured as jest.Mock;

beforeEach(() => {
  jest.resetAllMocks();

  configured.mockReturnValue(true);

  auth.mockReturnValue({
    signIn: mockSignIn,
    busy: false,
    error: null,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

test("Renders the SlugNav branding and welcome content", async () => {
  const { getByText, getByRole } = await render(<LoginScreen />);
  expect(getByText("SlugNav")).toBeTruthy();
  expect(getByText("Your campus, on the palm of your hand.")).toBeTruthy();
  expect(
    getByText(
      "Accessing your class information and locations has never been easier!",
    ),
  ).toBeTruthy();
  expect(getByRole("button", { name: "sign in" })).toBeTruthy();
});

test("Displays the UCSC Google account restriction", async () => {
  const { getByText } = await render(<LoginScreen />);
  expect(getByText("Available to only UCSC Google Accounts.")).toBeTruthy();
});

test("Signing in calls the authentication provider", async () => {
  const { getByRole } = await render(<LoginScreen />);
  fireEvent.press(getByRole("button", { name: "sign in" }));
  expect(mockSignIn).toHaveBeenCalledTimes(1);
});

test.each([
  ["busy", true, true],
  ["not configured", false, false],
])(
  "Disables sign-in when authentication is %s",
  async (state, busy, isConfigured) => {
    auth.mockReturnValue({
      signIn: mockSignIn,
      busy,
      error: null,
    });
    configured.mockReturnValue(isConfigured);
    const { getByRole } = await render(<LoginScreen />);
    expect(getByRole("button", { name: "sign in" })).toBeDisabled();
  },
);

test("Displays a loading indicator while signing in", async () => {
  auth.mockReturnValue({
    signIn: mockSignIn,
    busy: true,
    error: null,
  });
  const { getByLabelText } = await render(<LoginScreen />);
  expect(getByLabelText("Signing in")).toBeTruthy();
});

test("Does not display a loading indicator when idle", async () => {
  const { queryByLabelText } = await render(<LoginScreen />);
  expect(queryByLabelText("Signing in")).toBeNull();
});

test("Displays authentication errors", async () => {
  auth.mockReturnValue({
    signIn: mockSignIn,
    busy: false,
    error: "Unable to sign in. Please try again.",
  });
  const { getByRole } = await render(<LoginScreen />);
  expect(getByRole("alert")).toHaveTextContent(
    "Unable to sign in. Please try again.",
  );
});

test("Displays a warning when Supabase is not configured", async () => {
  configured.mockReturnValue(false);
  const { getByText } = await render(<LoginScreen />);
  expect(getByText("Sign-in is not configured in this app yet.")).toBeTruthy();
});

test.each([
  ["authentication is busy", true, true],
  ["Supabase is not configured", false, false],
])("Prevents sign-in when %s", async (state, busy, isConfigured) => {
  auth.mockReturnValue({
    signIn: mockSignIn,
    busy,
    error: null,
  });
  configured.mockReturnValue(isConfigured);
  const { getByRole } = await render(<LoginScreen />);
  fireEvent.press(getByRole("button", { name: "sign in" }));
  expect(mockSignIn).not.toHaveBeenCalled();
});

test("US-4.5-T-1 opens the About page before signing in", async () => {
  const { getByRole } = await render(<LoginScreen />);
  await fireEvent.press(getByRole("button", { name: "About & Instructions" }));
  expect(mockPush).toHaveBeenCalledWith("/about");
});

test("US-4.5-T-1 previews the walkthrough before signing in without exposing user comments or likes", async () => {
  const { getByRole, getByText, queryByText } = await render(<LoginScreen />);
  await fireEvent.press(getByRole("button", { name: "Preview Walkthrough" }));
  expect(getByText("Welcome to SlugNav")).toBeTruthy();
  expect(getByText(/comments, likes, and photos are hidden/i)).toBeTruthy();
  await fireEvent.press(getByRole("button", { name: "Skip walkthrough" }));
  expect(queryByText("Welcome to SlugNav")).toBeNull();
});
