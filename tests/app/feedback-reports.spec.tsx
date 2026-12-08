import React from "react";
import { beforeEach, expect, jest, test } from "@jest/globals";
import { render, screen, userEvent } from "@testing-library/react-native";

import FeedbackReportsRoute from "../../src/app/feedback-reports";

// Renders the screen's header buttons the way the navigator would.
const mockRouter = {
  back: jest.fn(),
  canGoBack: jest.fn(() => true),
  push: jest.fn(),
  replace: jest.fn(),
};
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  Stack: {
    Screen: ({
      options,
    }: {
      options: {
        headerLeft?: () => React.ReactNode;
        headerRight?: () => React.ReactNode;
      };
    }) => (
      <>
        {options.headerLeft?.()}
        {options.headerRight?.()}
      </>
    ),
  },
}));
jest.mock("@/components/places/FeedbackReportsScreen", () => () => null);

beforeEach(() => jest.clearAllMocks());

test("My photos is no longer a header button (it is a tab in the screen)", async () => {
  await render(<FeedbackReportsRoute />);
  expect(
    screen.queryByRole("button", { name: "My photos" }),
  ).not.toBeOnTheScreen();
});

test("the back arrow goes back, or to the map when there is nothing to go back to", async () => {
  const user = userEvent.setup();
  await render(<FeedbackReportsRoute />);
  await user.press(screen.getByRole("button", { name: "Back to map" }));
  expect(mockRouter.back).toHaveBeenCalledTimes(1);

  mockRouter.canGoBack.mockReturnValueOnce(false);
  await user.press(screen.getByRole("button", { name: "Back to map" }));
  expect(mockRouter.replace).toHaveBeenCalledWith("/");
});
