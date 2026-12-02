import React from "react";
import { beforeEach, expect, jest, test } from "@jest/globals";
import { fireEvent, render } from "@testing-library/react-native";

import AboutRoute from "../../src/app/about";
import { useOptionalAuth } from "../../src/providers/auth-provider";

const mockBack = jest.fn();
const mockReplace = jest.fn();
let mockCanGoBack = false;

jest.mock("expo-router", () => ({
  useRouter: () => ({
    canGoBack: () => mockCanGoBack,
    back: mockBack,
    replace: mockReplace,
  }),
  Stack: {
    Screen: ({
      options,
    }: {
      options: { headerLeft?: () => React.ReactNode };
    }) => <>{options.headerLeft?.()}</>,
  },
}));

jest.mock("@/components/about/AboutScreen", () => () => null);
jest.mock("@/providers/auth-provider", () => ({
  useOptionalAuth: jest.fn(),
}));

const optionalAuth = useOptionalAuth as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mockCanGoBack = false;
  optionalAuth.mockReturnValue({ session: null });
});

test("US-4.5-T-1 About route back button falls back to /login when signed out", async () => {
  const { getByRole } = await render(<AboutRoute />);
  await fireEvent.press(getByRole("button", { name: "Back" }));
  expect(mockReplace).toHaveBeenCalledWith("/login");
});

test("US-4.5-T-1 About route back button falls back to / when signed in", async () => {
  optionalAuth.mockReturnValue({
    session: { user: { id: "user-1", email: "student@ucsc.edu" } },
  });
  const { getByRole } = await render(<AboutRoute />);
  await fireEvent.press(getByRole("button", { name: "Back" }));
  expect(mockReplace).toHaveBeenCalledWith("/");
});

test("US-4.5-T-1 About route back button uses router.back when history exists", async () => {
  mockCanGoBack = true;
  const { getByRole } = await render(<AboutRoute />);
  await fireEvent.press(getByRole("button", { name: "Back" }));
  expect(mockBack).toHaveBeenCalledTimes(1);
});
