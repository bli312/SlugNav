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
import FeedbackReportsScreen from "../../src/components/places/FeedbackReportsScreen";
import SelectedPlaceCard from "../../src/components/search/SelectedPlaceCard";
import LeafletMap from "../../src/components/leaflet/LeafletMap";
import * as leaderboardApi from "../../src/components/leaderboard/leaderboard";
import * as placesApi from "../../src/components/places/places";
import * as feedbackApi from "../../src/components/places/feedback";
import * as photosApi from "../../src/components/places/photos";
import * as moderationApi from "../../src/components/places/moderation";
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
  getUserSubmissions: jest.fn(),
}));
jest.mock("../../src/components/places/photos", () => ({
  ...jest.requireActual<typeof import("../../src/components/places/photos")>(
    "../../src/components/places/photos",
  ),
  getPlacePhotos: jest.fn(async () => []),
  getUserReportedPhotoIds: jest.fn(async () => []),
  submitPhotoReport: jest.fn(async () => undefined),
  uploadPlacePhoto: jest.fn(),
  deletePlacePhoto: jest.fn(),
}));
jest.mock("../../src/components/places/moderation", () => ({
  ...jest.requireActual("../../src/components/places/moderation"),
  getMyModeratorProfile: jest.fn(),
  isCurrentUserModerator: jest.fn(),
  getModerationQueue: jest.fn(),
  getModerationHistory: jest.fn(),
  undoModerationAction: jest.fn(),
  addModerator: jest.fn(),
  updateModeratorRole: jest.fn(),
  removeModerator: jest.fn(),
  moderateRemovePlace: jest.fn(),
  moderateDismissPlaceReports: jest.fn(),
  moderateRemoveComment: jest.fn(),
  moderateDismissCommentReports: jest.fn(),
  moderateRemovePhoto: jest.fn(),
  moderateDismissPhotoReports: jest.fn(),
}));

const mockLeaderboard = jest.mocked(leaderboardApi);
const mockPlaces = jest.mocked(placesApi);
const mockFeedback = jest.mocked(feedbackApi);
const mockPhotos = jest.mocked(photosApi);
const mockModeration = jest.mocked(moderationApi);

const flaggedSummary: placesApi.PlaceReportSummary = {
  placeId: 42,
  totalReports: 3,
  reasons: [
    { reason: "inaccurate", count: 2 },
    { reason: "duplicate", count: 1 },
  ],
};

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
  mockFeedback.getUserSubmissions.mockResolvedValue({
    comments: [
      {
        id: 10,
        placeId: 42,
        placeName: "Bathroom #2",
        placeType: "bathroom",
        content: "spam comment",
        createdAt: "2026-12-01T00:00:00Z",
        deletedAt: "2026-12-01T01:00:00Z",
        deletedReason: "moderated",
      },
    ],
    votes: [],
    reports: [
      {
        id: 1,
        rawId: 1,
        placeId: 42,
        placeName: "Bathroom #2",
        placeType: "bathroom",
        targetType: "place",
        reason: "closed",
        details: null,
        status: "approved",
        createdAt: "2026-12-01T00:00:00Z",
      },
      {
        id: 2,
        rawId: 2,
        placeId: 42,
        placeName: "Bathroom #2",
        placeType: "bathroom",
        targetType: "photo",
        targetLabel: "Photo #8",
        reason: "blurry",
        details: null,
        status: "dismissed",
        createdAt: "2026-12-01T00:00:00Z",
      },
    ],
  });
  mockModeration.getMyModeratorProfile.mockResolvedValue({
    isMod: true,
    role: "owner",
    email: "bli312@ucsc.edu",
  });
  mockModeration.getModerationQueue.mockResolvedValue({
    places: [
      {
        placeId: 42,
        placeName: "Bathroom #2",
        placeType: "bathroom",
        reportCount: 3,
        reasonsSummary: "inaccurate (2), duplicate (1)",
        latestReportedAt: "2026-12-01T00:00:00Z",
      },
    ],
    comments: [
      {
        commentId: 10,
        placeId: 42,
        placeName: "Bathroom #2",
        content: "Clean restroom",
        authorName: "Porter Owl",
        reportCount: 2,
        reasonsSummary: "spam (2)",
        latestReportedAt: "2026-12-01T00:00:00Z",
      },
    ],
    photos: [
      {
        photoId: 8,
        placeId: 42,
        placeName: "Bathroom #2",
        storagePath: "user-2/42/p.jpg",
        authorName: "Porter Owl",
        reportCount: 1,
        reasonsSummary: "blurry (1)",
        latestReportedAt: "2026-12-01T00:00:00Z",
        url: "https://signed.test/p.jpg",
      },
    ],
    moderators: [
      {
        email: "bli312@ucsc.edu",
        role: "owner",
        createdAt: "2026-12-01T00:00:00Z",
      },
      {
        email: "dpham26@ucsc.edu",
        role: "developer",
        createdAt: "2026-12-01T00:00:00Z",
      },
    ],
  });
  mockModeration.getModerationHistory.mockResolvedValue([
    {
      id: 90,
      targetType: "place",
      targetId: 42,
      targetLabel: "Bathroom #2",
      actionType: "dismiss",
      actorEmail: "bli312@ucsc.edu",
      actorRole: "owner",
      penaltyPoints: 0,
      undoneAt: null,
      undoneByEmail: null,
      createdAt: "2026-12-01T00:00:00Z",
    },
  ]);
  mockModeration.addModerator.mockResolvedValue("newdev@ucsc.edu");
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

test("US-4.10-T-2 AC2: PlacePhotos displays contributor display name under thumbnails and allows reporting", async () => {
  const user = userEvent.setup();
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
  expect(await screen.findByText(/Porter Owl/)).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Report photo 1" }));
  await user.press(
    screen.getByRole("radio", { name: "Blurry or unusable photo" }),
  );
  await user.press(
    screen.getByRole("button", { name: "Submit photo report" }),
  );
  expect(mockPhotos.submitPhotoReport).toHaveBeenCalledWith(
    expect.anything(),
    8,
    "blurry",
    "",
  );
  expect(await screen.findByText("Reported")).toBeOnTheScreen();
});

test("US-4.10-T-2 AC3: SelectedPlaceCard and PlaceFeedbackModal display flagged warning banner above threshold", async () => {
  await render(
    <SelectedPlaceCard
      place={samplePlace}
      reportSummary={flaggedSummary}
      onFeedback={jest.fn()}
    />,
  );
  expect(
    screen.getByText(
      "Reported by 3 users because: Inaccurate location or details (2), Duplicate place (1)",
    ),
  ).toBeOnTheScreen();

  await render(
    <PointsToastProvider>
      <PlaceFeedbackModal
        place={samplePlace}
        reportSummary={flaggedSummary}
        visible
        onClose={jest.fn()}
      />
    </PointsToastProvider>,
  );
  expect(
    await screen.findByText(
      "Reported by 3 users because: Inaccurate location or details (2), Duplicate place (1)",
    ),
  ).toBeOnTheScreen();
});

test("US-4.10-T-2 AC1 AC6 AC7: FeedbackReportsScreen supports Moderation queue, history All/My & Undo, roles, and View on map", async () => {
  const user = userEvent.setup();
  const onViewPlaceOnMap = jest.fn();
  await render(<FeedbackReportsScreen onViewPlaceOnMap={onViewPlaceOnMap} />);

  expect(
    await screen.findByText("Removed by moderator (-5 pts)"),
  ).toBeOnTheScreen();

  await user.press(screen.getByRole("tab", { name: "Reports (2)" }));
  expect(screen.getByText("Approved")).toBeOnTheScreen();
  expect(screen.getByText("Dismissed")).toBeOnTheScreen();

  await user.press(screen.getByRole("tab", { name: "Moderation (3)" }));
  expect(screen.getByText("Your access: Owner (bli312@ucsc.edu)")).toBeOnTheScreen();
  expect(screen.getByText("Reported Places (1)")).toBeOnTheScreen();
  expect(screen.getByText("Reported Comments (1)")).toBeOnTheScreen();
  expect(screen.getByText("Reported Photos (1)")).toBeOnTheScreen();
  expect(screen.getByText("bli312@ucsc.edu (owner)")).toBeOnTheScreen();

  await user.press(
    screen.getByRole("button", { name: "View Bathroom #2 on map" }),
  );
  expect(onViewPlaceOnMap).toHaveBeenCalledWith(42);

  await user.press(
    screen.getByRole("button", { name: "Undo moderation action 90" }),
  );
  expect(mockModeration.undoModerationAction).toHaveBeenCalledWith(
    expect.anything(),
    90,
  );
  await user.press(
    screen.getByRole("button", { name: "Show my moderation history" }),
  );
  expect(mockModeration.getModerationHistory).toHaveBeenCalledWith(
    expect.anything(),
    "my",
  );

  await user.press(
    screen.getByRole("button", { name: "Change role for dpham26@ucsc.edu" }),
  );
  expect(mockModeration.updateModeratorRole).toHaveBeenCalledWith(
    expect.anything(),
    "dpham26@ucsc.edu",
    "reviewer",
  );

  await user.press(screen.getByRole("radio", { name: "Developer" }));
  await user.type(
    screen.getByLabelText("Add moderator email"),
    "newdev@ucsc.edu",
  );
  await user.press(screen.getByRole("button", { name: "Add moderator" }));
  expect(mockModeration.addModerator).toHaveBeenCalledWith(
    expect.anything(),
    "newdev@ucsc.edu",
    "developer",
  );
  expect(
    await screen.findByText("Granted developer access to newdev@ucsc.edu."),
  ).toBeOnTheScreen();
});

test("US-4.10-T-2 AC3: LeafletMap renders red reportedPinIcon when marker variant is reported", () => {
  const map = new LeafletMap();
  map.setMarkers([
    {
      latitude: 37.0,
      longitude: -122.06,
      variant: "reported",
      popup: {
        title: "Bathroom #2 (Reported by 3 users because: Duplicate place (3))",
        text: "Bathroom",
        image: undefined,
      },
    },
  ]);
  expect(map.leafletHTML).toContain("reportedPinIcon");
  expect(map.leafletHTML).toContain("Reported by 3 users");
});
