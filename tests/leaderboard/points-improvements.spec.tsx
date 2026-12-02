import React from "react";
import { beforeEach, expect, jest, test } from "@jest/globals";
import { render, screen, userEvent } from "@testing-library/react-native";

import LeaderboardScreen from "../../src/components/leaderboard/LeaderboardScreen";
import {
  PointsToastProvider,
  usePointsToast,
} from "../../src/components/leaderboard/PointsToast";
import AddPlaceForm from "../../src/components/places/AddPlaceForm";
import PlaceFeedbackModal from "../../src/components/places/PlaceFeedbackModal";
import PlacePhotos from "../../src/components/places/PlacePhotos";
import * as leaderboardApi from "../../src/components/leaderboard/leaderboard";
import * as placesApi from "../../src/components/places/places";
import * as feedbackApi from "../../src/components/places/feedback";
import * as photosApi from "../../src/components/places/photos";
import { Pressable, Text } from "react-native";

jest.mock("@/providers/auth-provider", () => ({
  useAuth: () => ({ session: { user: { id: "user-1" } } }),
  useOptionalAuth: () => ({ session: { user: { id: "user-1" } } }),
}));
jest.mock("@/lib/supabase", () => ({ getSupabase: () => ({}) }));
jest.mock("../../src/components/leaderboard/leaderboard", () => ({
  ...jest.requireActual<
    typeof import("../../src/components/leaderboard/leaderboard")
  >("../../src/components/leaderboard/leaderboard"),
  getLeaderboard: jest.fn(),
  getUserRank: jest.fn(),
  getUserPointsHistory: jest.fn(),
  getContributionPointStatus: jest.fn(),
  getDisplayNamesMap: jest.fn(),
  updateDisplayName: jest.fn(),
}));
jest.mock("../../src/components/places/places", () => ({
  ...jest.requireActual<typeof import("../../src/components/places/places")>(
    "../../src/components/places/places",
  ),
  createPlace: jest.fn(),
}));
jest.mock("../../src/components/places/feedback", () => ({
  ...jest.requireActual<typeof import("../../src/components/places/feedback")>(
    "../../src/components/places/feedback",
  ),
  getPlaceFeedback: jest.fn(),
  postComment: jest.fn(),
  submitCommentReport: jest.fn(),
}));
jest.mock("../../src/components/places/photos", () => ({
  ...jest.requireActual<typeof import("../../src/components/places/photos")>(
    "../../src/components/places/photos",
  ),
  getPlacePhotos: jest.fn(async () => []),
  uploadPlacePhoto: jest.fn(),
  deletePlacePhoto: jest.fn(),
}));

const mockLeaderboard = jest.mocked(leaderboardApi);
const mockPlaces = jest.mocked(placesApi);
const mockFeedback = jest.mocked(feedbackApi);
const mockPhotos = jest.mocked(photosApi);

const samplePlace: placesApi.Place = {
  id: 42,
  name: "Bathroom #2",
  type: "bathroom",
  latitude: 37.0,
  longitude: -122.06,
};

beforeEach(() => {
  jest.clearAllMocks();
  mockLeaderboard.getLeaderboard.mockResolvedValue([
    {
      rank: 1,
      userId: "user-1",
      displayName: "Sammy Slug",
      totalPoints: 0,
      contributionsCount: 1,
    },
  ]);
  mockLeaderboard.getUserRank.mockResolvedValue({
    rank: 1,
    userId: "user-1",
    displayName: "Sammy Slug",
    totalPoints: 0,
    contributionsCount: 1,
  });
  mockLeaderboard.getUserPointsHistory.mockResolvedValue([
    {
      id: 3,
      points: -25,
      category: "moderation_penalty",
      description: "Removed reported place: Fake Spot (-50% penalty)",
      createdAt: "2026-12-01T00:00:00Z",
    },
    {
      id: 2,
      points: 0,
      category: "add_comment",
      description: "Daily comment points limit reached (30 pts/day)",
      createdAt: "2026-12-01T00:00:00Z",
    },
    {
      id: 1,
      points: 10,
      category: "add_comment",
      description: "Added place comment",
      createdAt: "2026-12-01T00:00:00Z",
    },
  ]);
  mockLeaderboard.getDisplayNamesMap.mockResolvedValue({
    "user-1": "Sammy Slug",
  });
  mockLeaderboard.updateDisplayName.mockResolvedValue("Updated Slug");
  mockLeaderboard.getContributionPointStatus.mockResolvedValue({
    points: 0,
    message: "Daily place points limit reached (3/day)",
    allowZero: true,
  });
  mockPlaces.createPlace.mockResolvedValue({
    ...samplePlace,
    id: 99,
    name: "Extra Place",
  });
  mockFeedback.getPlaceFeedback.mockResolvedValue({
    votes: {},
    comments: [
      {
        id: 10,
        placeId: 42,
        userId: "user-2",
        authorName: "Porter Owl",
        content: "Clean restroom",
        createdAt: "2026-12-01T00:00:00Z",
        parentDeleted: true,
      },
    ],
    hasReported: false,
    reportedCommentIds: [],
  });
  mockFeedback.postComment.mockResolvedValue({
    id: 11,
    placeId: 42,
    userId: "user-1",
    content: "ok",
    createdAt: "2026-12-01T00:00:00Z",
  });
  mockFeedback.submitCommentReport.mockResolvedValue(undefined);
});

function ZeroToastProbe() {
  const { showPointsToast } = usePointsToast();
  return (
    <Pressable
      onPress={() =>
        showPointsToast(0, "Comments need at least 5 characters to earn points.", {
          allowZero: true,
        })
      }
    >
      <Text>Trigger Zero Toast</Text>
    </Pressable>
  );
}

test("US-4.10-T-1 AC4: PointsToast displays +0 Points explanation when allowZero is enabled", async () => {
  const user = userEvent.setup();
  await render(
    <PointsToastProvider>
      <ZeroToastProbe />
      <PlaceFeedbackModal place={samplePlace} visible onClose={jest.fn()} />
    </PointsToastProvider>,
  );

  await user.press(screen.getByText("Trigger Zero Toast"));
  expect(screen.getByText("+0 Points")).toBeOnTheScreen();
  expect(
    screen.getByText("Comments need at least 5 characters to earn points."),
  ).toBeOnTheScreen();
});

test("US-4.10-T-1 AC3 AC7: LeaderboardScreen displays Recent Points Activity with +10, 0, and negative entries", async () => {
  const user = userEvent.setup();
  await render(<LeaderboardScreen />);
  await user.press(
    await screen.findByRole("button", { name: "View points history" }),
  );
  expect(screen.getByText("Recent Points Activity")).toBeOnTheScreen();
  expect(screen.getByText("-25 pts")).toBeOnTheScreen();
  expect(screen.getAllByText("0 pts").length).toBeGreaterThanOrEqual(2);
  expect(screen.getByText("+10 pts")).toBeOnTheScreen();
  expect(
    screen.getByText("Removed reported place: Fake Spot (-50% penalty)"),
  ).toBeOnTheScreen();
});

test("US-4.10-T-1 AC4 AC5 AC6 AC7: PlaceFeedbackModal shows min-length +0 toast, deleted parent note, comment report, and display name edit", async () => {
  const user = userEvent.setup();
  await render(
    <PointsToastProvider>
      <PlaceFeedbackModal place={samplePlace} visible onClose={jest.fn()} />
    </PointsToastProvider>,
  );

  expect(
    await screen.findByText("The comment this replied to was deleted"),
  ).toBeOnTheScreen();
  expect(screen.getByText("Porter Owl")).toBeOnTheScreen();

  // Short comment triggers +0 Points reason toast
  await user.type(screen.getByLabelText("Write a comment"), "ok");
  await user.press(screen.getByRole("button", { name: "Post comment" }));
  expect(await screen.findByText("+0 Points")).toBeOnTheScreen();

  // Edit display name inline in feedback modal
  await user.press(
    screen.getByRole("button", { name: "Change your display name" }),
  );
  await user.clear(screen.getByLabelText("Enter display name"));
  await user.type(screen.getByLabelText("Enter display name"), "Updated Slug");
  await user.press(screen.getByRole("button", { name: "Save display name" }));
  expect(mockLeaderboard.updateDisplayName).toHaveBeenCalledWith(
    expect.anything(),
    "user-1",
    "Updated Slug",
  );

  // Report comment 10
  await user.press(screen.getByRole("button", { name: "Report comment 10" }));
  await user.press(
    screen.getByRole("button", { name: "Submit report for comment 10" }),
  );
  expect(mockFeedback.submitCommentReport).toHaveBeenCalledWith(
    expect.anything(),
    10,
    "spam",
    "",
  );
});

test("US-4.10-T-1 AC4: AddPlaceForm shows 0-point limit reason toast when daily place cap is reached", async () => {
  const user = userEvent.setup();
  const onSaved = jest.fn();
  await render(
    <PointsToastProvider>
      <AddPlaceForm
        location={{ latitude: 37.0, longitude: -122.06 }}
        onSaved={onSaved}
        onCancel={jest.fn()}
      />
    </PointsToastProvider>,
  );

  await user.type(screen.getByLabelText("Place name"), "Extra Place");
  await user.press(screen.getByRole("radio", { name: "Classroom" }));
  await user.press(screen.getByRole("button", { name: "Save place" }));
  expect(
    await screen.findByText("Daily place points limit reached (3/day)"),
  ).toBeOnTheScreen();
});

test("US-4.10-T-1 AC7: PlacePhotos displays contributor display name under thumbnails", async () => {
  mockPhotos.getPlacePhotos.mockResolvedValue([
    {
      id: 8,
      placeId: 42,
      userId: "user-2",
      authorName: "Porter Owl",
      storagePath: "user-2/42/p.jpg",
      createdAt: "2026-12-01T00:00:00Z",
      url: "https://signed.test/p.jpg",
    },
  ]);

  await render(<PlacePhotos place={samplePlace} userId="user-1" />);
  expect(await screen.findByText("Porter Owl")).toBeOnTheScreen();
});
