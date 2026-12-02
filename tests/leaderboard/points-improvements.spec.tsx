import React from "react";
import { beforeEach, expect, jest, test } from "@jest/globals";
import { render, screen, userEvent, waitFor } from "@testing-library/react-native";

import LeaderboardScreen from "../../src/components/leaderboard/LeaderboardScreen";
import {
  PointsToastProvider,
  usePointsToast,
} from "../../src/components/leaderboard/PointsToast";
import AddPlaceForm from "../../src/components/places/AddPlaceForm";
import PlaceFeedbackModal from "../../src/components/places/PlaceFeedbackModal";
import PlacePhotos from "../../src/components/places/PlacePhotos";
import FeedbackReportsScreen from "../../src/components/places/FeedbackReportsScreen";
import ModerationPanel from "../../src/components/places/ModerationPanel";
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
  getMyPointAppeals: jest.fn(),
  submitPointAppeal: jest.fn(),
  replyToPointAppeal: jest.fn(),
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
  replyToReport: jest.fn(),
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
  getAppealHistory: jest.fn(),
  undoModerationAction: jest.fn(),
  addModerator: jest.fn(),
  updateModeratorDisplayName: jest.fn(async (_client, name: string) =>
    name.trim(),
  ),
  updateModeratorRole: jest.fn(),
  removeModerator: jest.fn(),
  moderateRemovePlace: jest.fn(),
  moderateDismissPlaceReports: jest.fn(),
  moderateRemoveComment: jest.fn(),
  moderateDismissCommentReports: jest.fn(),
  moderateRemovePhoto: jest.fn(),
  moderateDismissPhotoReports: jest.fn(),
  reviewPointAppeal: jest.fn(),
  replyToPointAppealAsModerator: jest.fn(),
  closePointAppeal: jest.fn(),
  reopenPointAppeal: jest.fn(),
  replyToReportAsModerator: jest.fn(),
  closeReportThread: jest.fn(),
  reopenReportThread: jest.fn(),
}));

const mockLeaderboard = jest.mocked(leaderboardApi);
const mockPlaces = jest.mocked(placesApi);
const mockFeedback = jest.mocked(feedbackApi);
const mockPhotos = jest.mocked(photosApi);
const mockModeration = jest.mocked(moderationApi);

const samplePlace: placesApi.Place = {
  id: 42,
  name: "Bathroom #2",
  type: "bathroom",
  latitude: 37.0,
  longitude: -122.06,
};

const flaggedSummary: placesApi.PlaceReportSummary = {
  placeId: 42,
  totalReports: 3,
  reasons: [
    { reason: "inaccurate", count: 2 },
    { reason: "duplicate", count: 1 },
  ],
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
  mockLeaderboard.getMyPointAppeals.mockResolvedValue([]);
  mockLeaderboard.submitPointAppeal.mockResolvedValue(55);
  mockLeaderboard.replyToPointAppeal.mockResolvedValue(undefined);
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
  mockFeedback.replyToReport.mockResolvedValue(undefined);
  mockFeedback.getUserSubmissions.mockResolvedValue({
    comments: [
      {
        id: 12,
        placeId: 42,
        placeName: "Bathroom #2",
        placeType: "bathroom",
        content: "Spam comment",
        createdAt: "2026-12-01T00:00:00Z",
        deletedReason: "moderated",
      },
    ],
    votes: [],
    reports: [
      {
        id: 1,
        placeId: 42,
        placeName: "Bathroom #2",
        placeType: "bathroom",
        targetType: "place",
        reason: "closed",
        details: "Locked",
        status: "approved",
        moderationReply: "Removed after checking on site",
        createdAt: "2026-12-01T00:00:00Z",
      },
      {
        id: 2,
        placeId: 43,
        placeName: "Fountain #1",
        placeType: "water_fountain",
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
  mockModeration.isCurrentUserModerator.mockResolvedValue(true);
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
    followups: [
      {
        reportType: "place",
        reportId: 1,
        targetId: 42,
        targetLabel: "Bathroom #2",
        reporterName: "Sammy Slug",
        status: "approved",
        reason: "closed",
        closedAt: null,
        createdAt: "2026-12-01T00:00:00Z",
        messages: [
          {
            id: 1,
            senderRole: "user",
            senderLabel: "Sammy Slug",
            body: "Actually it reopened",
            createdAt: "2026-12-01T00:00:00Z",
          },
        ],
      },
    ],
    appeals: [
      {
        appealId: 55,
        pointEntryId: 3,
        appellantName: "Sammy Slug",
        penaltyPoints: -25,
        penaltyDescription: "Removed reported place: waterfountain1 (-50% penalty)",
        targetType: "place",
        targetId: 42,
        appealReason: "It is right beside Baskin Engineering",
        status: "pending",
        reviewerReply: null,
        reviewedByEmail: null,
        createdAt: "2026-12-01T00:00:00Z",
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
      {
        email: "reviewer@ucsc.edu",
        role: "reviewer",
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
      actionType: "remove",
      actorEmail: "reviewer@ucsc.edu",
      actorRole: "reviewer",
      penaltyPoints: -25,
      reportIds: [1],
      anyOpenReport: false,
      hasUserMessage: true,
      undoneAt: null,
      undoneByEmail: null,
      createdAt: "2026-12-01T00:00:00Z",
    },
  ]);
  mockModeration.getAppealHistory.mockResolvedValue([
    {
      appealId: 77,
      pointEntryId: 99,
      appellantName: "Slug 9999",
      penaltyPoints: -25,
      penaltyDescription: "Removed reported place: Old Bench",
      targetType: "place",
      targetId: 12,
      appealReason: "It exists",
      status: "rejected",
      reviewerReply: "Not there",
      reviewedByEmail: "bli312@ucsc.edu",
      closedAt: "2026-12-01T01:00:00Z",
      closedByEmail: "bli312@ucsc.edu",
      needsModeratorAttention: false,
      createdAt: "2026-12-01T00:00:00Z",
    },
  ]);
  mockModeration.undoModerationAction.mockResolvedValue(undefined);
  mockModeration.moderateRemovePlace.mockResolvedValue(undefined);
  mockModeration.moderateDismissPlaceReports.mockResolvedValue(undefined);
  mockModeration.moderateRemoveComment.mockResolvedValue(undefined);
  mockModeration.moderateDismissCommentReports.mockResolvedValue(undefined);
  mockModeration.moderateRemovePhoto.mockResolvedValue(undefined);
  mockModeration.moderateDismissPhotoReports.mockResolvedValue(undefined);
  mockModeration.reviewPointAppeal.mockResolvedValue(undefined);
  mockModeration.replyToPointAppealAsModerator.mockResolvedValue(undefined);
  mockModeration.closePointAppeal.mockResolvedValue(undefined);
  mockModeration.reopenPointAppeal.mockResolvedValue(undefined);
  mockModeration.replyToReportAsModerator.mockResolvedValue(undefined);
  mockModeration.closeReportThread.mockResolvedValue(undefined);
  mockModeration.reopenReportThread.mockResolvedValue(undefined);
  mockModeration.addModerator.mockResolvedValue("newdev@ucsc.edu");
  mockModeration.updateModeratorRole.mockResolvedValue(undefined);
  mockModeration.removeModerator.mockResolvedValue(undefined);
});

function ZeroToastTrigger() {
  const { showPointsToast } = usePointsToast();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        showPointsToast(0, "Daily vote points limit reached (25 pts/day)", {
          allowZero: true,
        })
      }
    >
      <Text>Trigger Zero Toast</Text>
    </Pressable>
  );
}

test("PointsToast shows +0 Points reason when allowZero is true", async () => {
  const user = userEvent.setup();
  await render(
    <PointsToastProvider>
      <ZeroToastTrigger />
    </PointsToastProvider>,
  );
  await user.press(screen.getByRole("button", { name: "Trigger Zero Toast" }));
  expect(await screen.findByText("+0 Points")).toBeOnTheScreen();
  expect(
    screen.getByText("Daily vote points limit reached (25 pts/day)"),
  ).toBeOnTheScreen();
});

test("US-4.10-T-2 AC1: LeaderboardScreen displays Recent Points Activity with +10, 0, -25, and allows appealing penalties", async () => {
  const user = userEvent.setup();
  mockLeaderboard.getMyPointAppeals
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([
      {
        id: 55,
        pointEntryId: 3,
        reason: "Fountain is behind the pillar",
        status: "approved",
        reviewerReply: "Confirmed on map!",
        reviewedByName: "Campus Steward",
        reviewedAt: "2026-12-01T00:00:00Z",
        createdAt: "2026-12-01T00:00:00Z",
      },
    ]);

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

  // Submit an appeal on the -25 pts penalty
  await user.press(screen.getByRole("button", { name: "Appeal penalty 3" }));
  await user.type(
    screen.getByLabelText("Appeal reason for 3"),
    "Fountain is behind the pillar",
  );
  await user.press(screen.getByRole("button", { name: "Submit appeal for 3" }));
  expect(mockLeaderboard.submitPointAppeal).toHaveBeenCalledWith(
    expect.anything(),
    3,
    "Fountain is behind the pillar",
  );
  expect(await screen.findByText("Appeal Approved")).toBeOnTheScreen();
  expect(
    screen.getByText("Reviewer reply: Confirmed on map!"),
  ).toBeOnTheScreen();

  // User can reply again on the appeal thread
  await user.type(
    screen.getByLabelText("Reply to appeal 55"),
    "Thanks for checking!",
  );
  await user.press(
    screen.getByRole("button", { name: "Send reply to appeal 55" }),
  );
  expect(mockLeaderboard.replyToPointAppeal).toHaveBeenCalledWith(
    expect.anything(),
    55,
    "Thanks for checking!",
  );
});

test("AddPlaceForm shows +0 Points toast when daily place limit is reached", async () => {
  const user = userEvent.setup();
  await render(
    <PointsToastProvider>
      <AddPlaceForm
        location={{ latitude: 37.0, longitude: -122.06 }}
        onSaved={jest.fn()}
        onCancel={jest.fn()}
      />
    </PointsToastProvider>,
  );
  await user.type(screen.getByLabelText("Place name"), "Extra Place");
  await user.press(screen.getByRole("radio", { name: "Classroom" }));
  await user.press(screen.getByRole("button", { name: "Save place" }));
  expect(await screen.findByText("+0 Points")).toBeOnTheScreen();
  expect(
    screen.getByText("Daily place points limit reached (3/day)"),
  ).toBeOnTheScreen();
});

test("US-4.10-T-1 AC3: SelectedPlaceCard and PlaceFeedbackModal show report warnings, short-comment +0 toast, display name edit, and comment reporting", async () => {
  const user = userEvent.setup();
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
        visible={true}
        onClose={jest.fn()}
      />
    </PointsToastProvider>,
  );

  expect(
    await screen.findByText(
      "Reported by 3 users because: Inaccurate location or details (2), Duplicate place (1)",
    ),
  ).toBeOnTheScreen();
  expect(screen.getByText("Porter Owl")).toBeOnTheScreen();
  expect(
    screen.getByText("The comment this replied to was deleted"),
  ).toBeOnTheScreen();

  // Edit display name inline in PlaceFeedbackModal
  await user.press(
    screen.getByRole("button", { name: "Change your display name" }),
  );
  const nameInput = screen.getByLabelText("Enter display name");
  await user.clear(nameInput);
  await user.type(nameInput, "Updated Slug");
  await user.press(
    screen.getByRole("button", { name: "Save display name" }),
  );
  expect(await screen.findByText("Posting as: Updated Slug")).toBeOnTheScreen();

  // Short comment (< 5 chars) posts and pops +0 Points reason
  await user.type(screen.getByLabelText("Write a comment"), "ok");
  await user.press(screen.getByRole("button", { name: "Post comment" }));
  expect(await screen.findByText("+0 Points")).toBeOnTheScreen();
  expect(
    screen.getByText("Comments need at least 5 characters to earn points."),
  ).toBeOnTheScreen();

  // Report Porter Owl's comment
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
  expect(await screen.findByText("Reported")).toBeOnTheScreen();
});

test("US-4.10-T-1 AC1 AC6 AC7 US-4.10-T-2 AC2 AC3 AC4 AC5: FeedbackReportsScreen shows Approved/Dismissed reports, Moderation queue + map link + photos + history All/My + undo + roles", async () => {
  const user = userEvent.setup();
  const onViewPlaceOnMap = jest.fn();
  await render(<FeedbackReportsScreen onViewPlaceOnMap={onViewPlaceOnMap} />);

  // User sees moderated status on their own comment
  expect(
    await screen.findByText("Removed by moderator (-5 pts)"),
  ).toBeOnTheScreen();

  // Reports tab shows Approved, Dismissed, Moderator reply, and allows reporter reply
  await user.press(screen.getByRole("tab", { name: "Reports (2)" }));
  expect(screen.getByText("Approved")).toBeOnTheScreen();
  expect(screen.getByText("Dismissed")).toBeOnTheScreen();
  expect(
    screen.getByText("Moderator reply: Removed after checking on site"),
  ).toBeOnTheScreen();

  await user.type(
    screen.getByLabelText("Reply to report 1"),
    "Can you double check?",
  );
  await user.press(
    screen.getByRole("button", { name: "Send reply to report 1" }),
  );
  expect(mockFeedback.replyToReport).toHaveBeenCalledWith(
    expect.anything(),
    "place",
    1,
    "Can you double check?",
  );

  // Switch to Moderation tab
  await user.press(screen.getByRole("tab", { name: "Moderation (5)" }));
  expect(screen.getByText("Your access: Owner (bli312@ucsc.edu)")).toBeOnTheScreen();
  expect(screen.getByText("Reported Places (1)")).toBeOnTheScreen();
  expect(screen.getByText("Reported Comments (1)")).toBeOnTheScreen();
  expect(screen.getByText("Reported Photos (1)")).toBeOnTheScreen();
  expect(screen.getByText("Reporter Follow-ups (1)")).toBeOnTheScreen();
  expect(screen.getByText("Point Appeals (1)")).toBeOnTheScreen();
  expect(screen.getByText("bli312@ucsc.edu (owner)")).toBeOnTheScreen();

  // Moderator can set a separate moderator display name without exposing email
  await user.press(
    screen.getByRole("button", { name: "Edit moderator display name" }),
  );
  await user.type(
    screen.getByLabelText("Moderator display name"),
    "Campus Steward",
  );
  await user.press(
    screen.getByRole("button", { name: "Save moderator display name" }),
  );
  expect(mockModeration.updateModeratorDisplayName).toHaveBeenCalledWith(
    expect.anything(),
    "Campus Steward",
  );
  expect(
    await screen.findByText("Moderator display name updated."),
  ).toBeOnTheScreen();

  // Moderator replies to reporter follow-up and closes it
  await user.type(
    screen.getByLabelText("Reply to followup place-1"),
    "Rechecked and reopened",
  );
  await user.press(
    screen.getByRole("button", { name: "Send reply to followup place-1" }),
  );
  expect(mockModeration.replyToReportAsModerator).toHaveBeenCalledWith(
    expect.anything(),
    "place",
    1,
    "Rechecked and reopened",
  );
  await user.press(
    screen.getByRole("button", { name: "Close report place-1" }),
  );
  expect(mockModeration.closeReportThread).toHaveBeenCalledWith(
    expect.anything(),
    "place",
    1,
  );

  // Clicking reported place navigates to map pin
  await user.press(
    screen.getByRole("button", { name: "View Bathroom #2 on map" }),
  );
  expect(onViewPlaceOnMap).toHaveBeenCalledWith(42);

  await user.type(
    screen.getByLabelText("Reply to reporter for place Bathroom #2"),
    "Verified missing",
  );
  await user.press(
    screen.getByRole("button", { name: "Remove reported place Bathroom #2" }),
  );
  await waitFor(() => {
    expect(mockModeration.moderateRemovePlace).toHaveBeenCalledWith(
      expect.anything(),
      42,
      "Verified missing",
    );
  });

  // Review appeal with reply
  await user.type(
    screen.getByLabelText("Reply to appeal 55"),
    "Restored!",
  );
  await user.press(screen.getByRole("button", { name: "Approve appeal 55" }));
  expect(mockModeration.reviewPointAppeal).toHaveBeenCalledWith(
    expect.anything(),
    55,
    "approved",
    "Restored!",
  );

  await user.press(
    screen.getByRole("button", { name: "Remove reported comment 10" }),
  );
  expect(mockModeration.moderateRemoveComment).toHaveBeenCalledWith(
    expect.anything(),
    10,
  );

  await user.press(
    screen.getByRole("button", { name: "Remove reported photo 8" }),
  );
  expect(mockModeration.moderateRemovePhoto).toHaveBeenCalledWith(
    expect.anything(),
    8,
  );

  // Appeal History & Reopen appeal / Reopen report thread
  expect(screen.getByText("Appeal History (1)")).toBeOnTheScreen();
  await user.press(screen.getByRole("button", { name: "Reopen appeal 77" }));
  expect(mockModeration.reopenPointAppeal).toHaveBeenCalledWith(
    expect.anything(),
    77,
  );
  await user.press(
    screen.getByRole("button", { name: "Reopen thread for history 90" }),
  );
  expect(mockModeration.reopenReportThread).toHaveBeenCalledWith(
    expect.anything(),
    "place",
    1,
  );

  // History All / My toggle and Undo
  expect(
    screen.getByText(/Handled by: reviewer@ucsc.edu \(reviewer\)/),
  ).toBeOnTheScreen();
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

  // Owner updates developer role and adds new developer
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

test("US-4.10-T-1 AC2: PlacePhotos allows reporting another user's photo", async () => {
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
  await user.press(await screen.findByRole("button", { name: "Report photo 1" }));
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

test("US-4.10-T-1 AC3: LeafletMap renders red reportedPinIcon when marker variant is reported", () => {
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

test("US-4.10-T-2: LeaderboardScreen renders older open appeals outside latest 20 entries and allows replying", async () => {
  const user = userEvent.setup();
  mockLeaderboard.getMyPointAppeals.mockResolvedValue([
    {
      id: 99,
      pointEntryId: 999,
      reason: "Old fountain really exists",
      status: "pending",
      reviewerReply: "Could you clarify which floor?",
      reviewedByName: "Campus Steward",
      reviewedAt: "2026-11-28T00:00:00Z",
      closedAt: null,
      penaltyPoints: -25,
      penaltyDescription: "Removed reported place: Old Fountain",
      createdAt: "2026-11-28T00:00:00Z",
    },
  ]);

  await render(<LeaderboardScreen />);
  expect(await screen.findByText("Open Appeals (1)")).toBeOnTheScreen();
  expect(
    screen.getByText("Removed reported place: Old Fountain"),
  ).toBeOnTheScreen();
  expect(
    screen.getByText("Reviewer reply: Could you clarify which floor?"),
  ).toBeOnTheScreen();

  await user.type(
    screen.getByLabelText("Reply to appeal 99"),
    "Second floor near stairs",
  );
  await user.press(screen.getByRole("button", { name: "Send reply to appeal 99" }));
  expect(mockLeaderboard.replyToPointAppeal).toHaveBeenCalledWith(
    expect.anything(),
    99,
    "Second floor near stairs",
  );
});

test("US-4.10-T-2: ModerationPanel history targets individual reporter threads independently", async () => {
  const user = userEvent.setup();
  const onReplyReport = jest.fn(async () => undefined);
  const onCloseReport = jest.fn(async () => undefined);
  const onReopenReport = jest.fn(async () => undefined);

  await render(
    <ModerationPanel
      queue={{
        places: [],
        comments: [],
        photos: [],
        followups: [],
        appeals: [],
        moderators: [{ email: "dev@ucsc.edu", role: "developer", createdAt: "" }],
      }}
      history={[
        {
          id: 91,
          targetType: "place",
          targetId: 5,
          targetLabel: "Oakes Spot",
          actionType: "remove",
          actorEmail: "dev@ucsc.edu",
          actorRole: "developer",
          penaltyPoints: -25,
          reportIds: [101, 102],
          reportThreads: [
            {
              reportId: 101,
              reporterName: "Reporter A",
              reason: "closed",
              closedAt: "2026-12-01T00:00:00Z",
              messages: [],
            },
            {
              reportId: 102,
              reporterName: "Reporter B",
              reason: "inaccurate",
              closedAt: null,
              messages: [],
            },
          ],
          anyOpenReport: true,
          undoneAt: null,
          undoneByEmail: null,
          createdAt: "2026-12-01T00:00:00Z",
        },
      ]}
      historyScope="all"
      myRole="developer"
      myEmail="dev@ucsc.edu"
      onHistoryScopeChange={jest.fn()}
      onRemovePlace={jest.fn(async () => undefined)}
      onDismissPlace={jest.fn(async () => undefined)}
      onRemoveComment={jest.fn(async () => undefined)}
      onDismissComment={jest.fn(async () => undefined)}
      onRemovePhoto={jest.fn(async () => undefined)}
      onDismissPhoto={jest.fn(async () => undefined)}
      onReplyReport={onReplyReport}
      onCloseReport={onCloseReport}
      onReopenReport={onReopenReport}
      onUndoAction={jest.fn(async () => undefined)}
      onAddModerator={jest.fn(async () => undefined)}
      onUpdateModeratorRole={jest.fn(async () => undefined)}
      onRemoveModerator={jest.fn(async () => undefined)}
    />,
  );

  expect(screen.getByText(/Thread: Reporter A/)).toBeOnTheScreen();
  expect(screen.getByText(/Thread: Reporter B/)).toBeOnTheScreen();

  await user.type(
    screen.getByLabelText("Append reply for history 91 report 102"),
    "Following up with B",
  );
  await user.press(
    screen.getByRole("button", { name: "Send reply for history 91 report 102" }),
  );
  expect(onReplyReport).toHaveBeenCalledWith("place", 102, "Following up with B");

  await user.press(
    screen.getByRole("button", { name: "Close thread for history 91 report 102" }),
  );
  expect(onCloseReport).toHaveBeenCalledWith("place", 102);

  await user.press(
    screen.getByRole("button", { name: "Reopen thread for history 91 report 101" }),
  );
  expect(onReopenReport).toHaveBeenCalledWith("place", 101);
});
