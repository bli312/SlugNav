import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatSignedPoints,
  getContributionPointStatus,
  getDisplayNamesMap,
  getMyPointAppeals,
  getUserPointsHistory,
  replyToPointAppeal,
  submitPointAppeal,
} from "../../src/components/leaderboard/leaderboard.ts";
import {
  formatPlaceReportSummary,
  getPlaces,
  getPlaceReportSummaries,
} from "../../src/components/places/places.ts";
import {
  deleteComment,
  filterVisiblePlaceComments,
  getPlaceFeedback,
  replyToReport,
  submitCommentReport,
} from "../../src/components/places/feedback.ts";
import {
  addModerator,
  closePointAppeal,
  closeReportThread,
  formatThreadSender,
  getAppealHistory,
  getModerationHistory,
  getModerationQueue,
  getMyModeratorProfile,
  isCurrentUserModerator,
  moderateDismissCommentReports,
  moderateDismissPhotoReports,
  moderateDismissPlaceReports,
  moderateRemoveComment,
  moderateRemovePhoto,
  moderateRemovePlace,
  removeModerator,
  reopenPointAppeal,
  reopenReportThread,
  replyToPointAppealAsModerator,
  replyToReportAsModerator,
  reviewPointAppeal,
  undoModerationAction,
  updateModeratorDisplayName,
  updateModeratorRole,
} from "../../src/components/places/moderation.ts";
import {
  getUserReportedPhotoIds,
  submitPhotoReport,
} from "../../src/components/places/photos.ts";
import { placeToMarker } from "../../src/components/search/explore.ts";

test("formatSignedPoints formats positive, zero, and negative point entries", () => {
  assert.equal(formatSignedPoints(10), "+10 pts");
  assert.equal(formatSignedPoints(1), "+1 pt");
  assert.equal(formatSignedPoints(0), "0 pts");
  assert.equal(formatSignedPoints(-25), "-25 pts");
  assert.equal(formatSignedPoints(-1), "-1 pt");
});

test("getUserPointsHistory loads via RPC or falls back to user_points table", async () => {
  const rpcClient = {
    rpc: async (fn) => {
      assert.equal(fn, "get_user_points_history");
      return {
        data: [
          {
            id: 2,
            points: -25,
            category: "moderation_penalty",
            description: "Removed reported place (-50% penalty)",
            created_at: "2026-12-01T00:00:00Z",
          },
          {
            id: 1,
            points: 0,
            category: "add_comment",
            description: "Daily comment points limit reached (30 pts/day)",
            created_at: "2026-12-01T00:00:00Z",
          },
        ],
        error: null,
      };
    },
  };
  const history = await getUserPointsHistory(rpcClient, "user-1", 10);
  assert.equal(history.length, 2);
  assert.equal(history[0].points, -25);
  assert.equal(history[1].points, 0);

  const tableClient = {
    from: () => ({
      select: () => ({
        eq: () => ({
          order: () => ({
            order: () => ({
              limit: async () => ({
                data: [
                  {
                    id: 5,
                    points: 10,
                    category: "add_comment",
                    description: "Added place comment",
                    created_at: "2026-12-01T00:00:00Z",
                  },
                ],
                error: null,
              }),
            }),
          }),
        }),
      }),
    }),
  };
  const fallback = await getUserPointsHistory(tableClient, "user-1");
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].points, 10);
});

test("getContributionPointStatus returns 0 with reason when capped or too short", async () => {
  const cappedClient = {
    rpc: async () => ({
      data: [
        {
          points_awarded: 0,
          description: "Daily comment points limit reached (30 pts/day)",
        },
      ],
      error: null,
    }),
  };
  const capped = await getContributionPointStatus(
    cappedClient,
    "comment",
    "42",
    10,
    "Comment posted",
  );
  assert.deepEqual(capped, {
    points: 0,
    message: "Daily comment points limit reached (30 pts/day)",
    allowZero: true,
  });

  const awardedClient = {
    rpc: async () => ({
      data: [{ points_awarded: 10, description: "Added place comment" }],
      error: null,
    }),
  };
  const awarded = await getContributionPointStatus(
    awardedClient,
    "comment",
    "43",
    10,
    "Comment posted",
  );
  assert.deepEqual(awarded, {
    points: 10,
    message: "Comment posted",
    allowZero: false,
  });
});

test("getDisplayNamesMap resolves custom names and tolerates errors", async () => {
  const client = {
    from: () => ({
      select: () => ({
        in: async () => ({
          data: [
            { user_id: "u1", display_name: "  Banana Slug  " },
            { user_id: "u2", display_name: null },
          ],
          error: null,
        }),
      }),
    }),
  };
  assert.deepEqual(await getDisplayNamesMap(client, ["u1", "u2", "u1"]), {
    u1: "Banana Slug",
  });
  assert.deepEqual(
    await getDisplayNamesMap(
      {
        from: () => {
          throw new Error("Unexpected table");
        },
      },
      ["u1"],
    ),
    {},
  );
});

test("US-4.10-T-1 AC3: formatPlaceReportSummary, getPlaceReportSummaries, and red reported map pins", async () => {
  const summary = {
    placeId: 7,
    totalReports: 4,
    reasons: [
      { reason: "inaccurate", count: 3 },
      { reason: "duplicate", count: 1 },
    ],
  };
  assert.equal(
    formatPlaceReportSummary(summary),
    "Reported by 4 users because: Inaccurate location or details (3), Duplicate place (1)",
  );

  const client = {
    rpc: async (fn) => {
      assert.equal(fn, "get_place_report_summaries");
      return {
        data: [
          {
            place_id: 7,
            total_reports: 4,
            reason: "inaccurate",
            reason_count: 3,
          },
          {
            place_id: 7,
            total_reports: 4,
            reason: "duplicate",
            reason_count: 1,
          },
        ],
        error: null,
      };
    },
  };
  const summaries = await getPlaceReportSummaries(client);
  assert.deepEqual(summaries[7], summary);

  const marker = placeToMarker(
    {
      id: 7,
      name: "Bathroom #2",
      type: "bathroom",
      latitude: 37.0,
      longitude: -122.06,
    },
    summaries[7],
  );
  assert.equal(marker.variant, "reported");
  assert.match(marker.popup.title, /Reported by 4 users because/);
});

test("filterVisiblePlaceComments hides deleted roots + children, and flags deleted parent replies", () => {
  const filtered = filterVisiblePlaceComments(
    [
      {
        id: 1,
        place_id: 10,
        user_id: "u1",
        content: "Deleted root",
        created_at: "2026-12-01T00:00:00Z",
        parent_id: null,
        deleted_at: "2026-12-01T01:00:00Z",
        deleted_reason: "moderated",
      },
      {
        id: 2,
        place_id: 10,
        user_id: "u2",
        content: "Reply under deleted root",
        created_at: "2026-12-01T00:05:00Z",
        parent_id: 1,
        deleted_at: null,
      },
      {
        id: 3,
        place_id: 10,
        user_id: "u1",
        content: "Active root",
        created_at: "2026-12-01T00:10:00Z",
        parent_id: null,
        deleted_at: null,
      },
      {
        id: 4,
        place_id: 10,
        user_id: "u2",
        content: "Deleted reply",
        created_at: "2026-12-01T00:15:00Z",
        parent_id: 3,
        deleted_at: "2026-12-01T01:00:00Z",
        deleted_reason: "author_deleted",
      },
      {
        id: 5,
        place_id: 10,
        user_id: "u3",
        content: "Reply to deleted reply",
        created_at: "2026-12-01T00:20:00Z",
        parent_id: 4,
        deleted_at: null,
      },
    ],
    { u1: "Alice", u3: "Charlie" },
  );

  assert.deepEqual(
    filtered.map((c) => c.id),
    [3, 5],
  );
  assert.equal(filtered[0].authorName, "Alice");
  assert.equal(filtered[0].parentDeleted, false);
  assert.equal(filtered[1].authorName, "Charlie");
  assert.equal(filtered[1].parentDeleted, true);
});

test("deleteComment uses soft-delete RPC when available and submitCommentReport validates", async () => {
  const rpcCalls = [];
  await deleteComment(
    {
      rpc: async (fn, args) => {
        rpcCalls.push([fn, args]);
        return { error: null };
      },
    },
    99,
  );
  assert.deepEqual(rpcCalls, [
    ["delete_own_comment", { p_comment_id: 99 }],
  ]);

  let inserted;
  const reportClient = {
    from: (table) => {
      assert.equal(table, "comment_reports");
      return {
        insert: async (payload) => {
          inserted = payload;
          return { error: null };
        },
      };
    },
  };
  await submitCommentReport(reportClient, 12, "spam", "  repeated text  ");
  assert.deepEqual(inserted, {
    comment_id: 12,
    reason: "spam",
    details: "repeated text",
  });
  await assert.rejects(
    submitCommentReport(reportClient, 12, "not_a_reason"),
    /Invalid report reason/,
  );
});

test("US-4.10-T-2 AC1 AC2 AC3 AC4 AC5: moderation helpers call database RPCs and validate @ucsc.edu emails", async () => {
  const calls = [];
  const modClient = {
    from: (table) => ({
      select: () => ({
        in: () => ({
          order: () => ({
            order: async () => ({
              data:
                table === "report_messages"
                  ? [
                      {
                        id: 1,
                        report_type: "place",
                        report_id: 21,
                        sender_role: "owner",
                        sender_label: "Campus Steward",
                        body: "Moderator follow-up",
                        created_at: "2026-12-01T00:00:00Z",
                      },
                      {
                        id: 3,
                        report_type: "photo",
                        report_id: 21,
                        sender_role: "owner",
                        sender_label: "Campus Steward",
                        body: "Moderator follow-up",
                        created_at: "2026-12-01T00:00:00Z",
                      },
                    ]
                  : table === "appeal_messages"
                    ? [
                        {
                          id: 2,
                          appeal_id: 3,
                          sender_role: "owner",
                          sender_label: "Campus Steward",
                          body: "Appeal reply",
                          created_at: "2026-12-01T00:00:00Z",
                        },
                      ]
                    : [],
              error: null,
            }),
          }),
        }),
      }),
    }),
    storage: {
      from: () => ({
        createSignedUrls: async () => ({
          data: [{ path: "u/1/p.jpg", signedUrl: "https://signed.test/p.jpg" }],
          error: null,
        }),
      }),
    },
    rpc: async (fn, args) => {
      calls.push([fn, args]);
      if (fn === "get_my_moderator_profile") {
        return {
          data: [
            {
              is_mod: true,
              role: "owner",
              email: "bli312@ucsc.edu",
              display_name: "Campus Steward",
            },
          ],
          error: null,
        };
      }
      if (fn === "update_moderator_display_name") {
        return { data: args.new_name, error: null };
      }
      if (fn === "is_moderator") return { data: true, error: null };
      if (fn === "get_reported_places_for_moderation") {
        return {
          data: [
            {
              place_id: 1,
              place_name: "Fake Spot",
              place_type: "bathroom",
              report_count: 3,
              reasons_summary: "inaccurate (3)",
              latest_reported_at: "2026-12-01T00:00:00Z",
            },
          ],
          error: null,
        };
      }
      if (fn === "get_reported_comments_for_moderation") {
        return {
          data: [
            {
              comment_id: 5,
              place_id: 1,
              place_name: "Fake Spot",
              content: "spam",
              author_name: "Slug 0001",
              report_count: 2,
              reasons_summary: "spam (2)",
              latest_reported_at: "2026-12-01T00:00:00Z",
            },
          ],
          error: null,
        };
      }
      if (fn === "get_reported_photos_for_moderation") {
        return {
          data: [
            {
              photo_id: 8,
              place_id: 1,
              place_name: "Fake Spot",
              storage_path: "u/1/p.jpg",
              author_name: "Slug 0001",
              report_count: 1,
              reasons_summary: "blurry (1)",
              latest_reported_at: "2026-12-01T00:00:00Z",
            },
          ],
          error: null,
        };
      }
      if (fn === "list_moderators") {
        return {
          data: [
            {
              email: "bli312@ucsc.edu",
              role: "owner",
              created_at: "2026-12-01",
            },
          ],
          error: null,
        };
      }
      if (fn === "get_report_followups_for_moderation") {
        return {
          data: [
            {
              report_type: "place",
              report_id: 21,
              target_id: 1,
              target_label: "Fake Spot",
              reporter_name: "Sammy Slug",
              status: "dismissed",
              reason: "inaccurate",
              closed_at: null,
              created_at: "2026-12-01T00:00:00Z",
            },
          ],
          error: null,
        };
      }
      if (fn === "get_moderation_history") {
        return {
          data: [
            {
              id: 11,
              target_type: "photo",
              target_id: 8,
              target_label: "Photo on Fake Spot",
              action_type: "remove",
              actor_email: "bli312@ucsc.edu",
              actor_role: "owner",
              penalty_points: -10,
              report_ids: [21],
              any_open_report: true,
              has_user_message: true,
              undone_at: null,
              undone_by_email: null,
              created_at: "2026-12-01T00:00:00Z",
            },
          ],
          error: null,
        };
      }
      if (fn === "get_appeal_history_for_moderation") {
        return {
          data: [
            {
              appeal_id: 3,
              point_entry_id: 77,
              appellant_name: "Sammy Slug",
              penalty_points: -25,
              penalty_description: "Removed reported place: waterfountain1",
              target_type: "place",
              target_id: 1,
              appeal_reason: "It is next to the east stairs",
              status: "rejected",
              reviewer_reply: "Confirmed missing",
              reviewed_by_email: "bli312@ucsc.edu",
              closed_at: "2026-12-01T01:00:00Z",
              closed_by_email: "bli312@ucsc.edu",
              needs_moderator_attention: false,
              created_at: "2026-12-01T00:00:00Z",
            },
          ],
          error: null,
        };
      }
      if (fn === "get_appeals_for_moderation") {
        return {
          data: [
            {
              appeal_id: 3,
              point_entry_id: 77,
              appellant_name: "Sammy Slug",
              penalty_points: -25,
              penalty_description: "Removed reported place: waterfountain1",
              target_type: "place",
              target_id: 1,
              appeal_reason: "It is next to the east stairs",
              status: "pending",
              reviewer_reply: null,
              reviewed_by_email: null,
              created_at: "2026-12-01T00:00:00Z",
            },
          ],
          error: null,
        };
      }
      if (fn === "get_my_point_appeals") {
        return {
          data: [
            {
              id: 3,
              point_entry_id: 77,
              reason: "It is next to the east stairs",
              status: "approved",
              reviewer_reply: "Confirmed!",
              reviewed_by_name: "Campus Steward",
              reviewed_at: "2026-12-01T00:00:00Z",
              closed_by_name: "Campus Steward",
              created_at: "2026-12-01T00:00:00Z",
            },
          ],
          error: null,
        };
      }
      if (fn === "submit_point_appeal") return { data: 3, error: null };
      if (fn === "add_moderator") return { data: args.new_email, error: null };
      return { data: null, error: null };
    },
  };

  assert.deepEqual(await getMyModeratorProfile(modClient), {
    isMod: true,
    role: "owner",
    email: "bli312@ucsc.edu",
    displayName: "Campus Steward",
  });
  assert.equal(await isCurrentUserModerator(modClient), true);
  assert.equal(await isCurrentUserModerator({}), false);

  const queue = await getModerationQueue(modClient);
  assert.equal(queue.places.length, 1);
  assert.equal(queue.comments.length, 1);
  assert.equal(queue.photos.length, 1);
  assert.equal(queue.followups.length, 1);
  assert.equal(queue.followups[0].messages?.[0]?.senderLabel, "Campus Steward");
  assert.equal(queue.appeals.length, 1);
  assert.equal(queue.appeals[0].messages?.[0]?.body, "Appeal reply");
  assert.equal(queue.photos[0].url, "https://signed.test/p.jpg");
  assert.equal(queue.moderators[0].email, "bli312@ucsc.edu");
  assert.equal(queue.moderators[0].role, "owner");

  const history = await getModerationHistory(modClient, "all");
  assert.equal(history.length, 1);
  assert.equal(history[0].actorRole, "owner");
  assert.equal(history[0].messages?.[0]?.body, "Moderator follow-up");
  await undoModerationAction(modClient, 11);

  await assert.rejects(
    submitPointAppeal(modClient, 77, "   "),
    /Please explain/,
  );
  assert.equal(await submitPointAppeal(modClient, 77, "Real fountain"), 3);
  const myAppeals = await getMyPointAppeals(modClient);
  assert.equal(myAppeals[0].reviewerReply, "Confirmed!");
  assert.equal(myAppeals[0].messages?.[0]?.senderLabel, "Campus Steward");
  await replyToPointAppeal(modClient, 3, "Thank you");
  await reviewPointAppeal(modClient, 3, "approved", "Confirmed!");
  await replyToPointAppealAsModerator(modClient, 3, "Follow up note");
  await closePointAppeal(modClient, 3);
  await reopenPointAppeal(modClient, 3);
  const appealHist = await getAppealHistory(modClient, "all");
  assert.equal(appealHist.length, 1);
  assert.equal(appealHist[0].closedByEmail, "bli312@ucsc.edu");
  assert.equal(appealHist[0].messages?.[0]?.body, "Appeal reply");
  await replyToReport(modClient, "place", 21, "Reporter follow-up");
  await replyToReportAsModerator(modClient, "place", 21, "Moderator follow-up");
  await closeReportThread(modClient, "place", 21);
  await reopenReportThread(modClient, "place", 21);

  assert.ok(calls.some(([fn]) => fn === "close_point_appeal"));
  assert.ok(calls.some(([fn]) => fn === "reopen_point_appeal"));
  assert.ok(calls.some(([fn]) => fn === "close_report"));
  assert.ok(calls.some(([fn]) => fn === "reopen_report"));

  await assert.rejects(
    addModerator(modClient, "user@gmail.com"),
    /@ucsc\.edu/,
  );
  assert.equal(
    await addModerator(modClient, "  NewDev@UCSC.edu ", "developer"),
    "newdev@ucsc.edu",
  );
  await updateModeratorRole(modClient, "newdev@ucsc.edu", "reviewer");
  await removeModerator(modClient, "newdev@ucsc.edu");
  await moderateRemovePlace(modClient, 1, "Not found on campus");
  await moderateDismissPlaceReports(modClient, 1, "Verified exists");
  await moderateRemoveComment(modClient, 5);
  await moderateDismissCommentReports(modClient, 5);
  await moderateRemovePhoto(modClient, 8);
  await moderateDismissPhotoReports(modClient, 8);

  assert.ok(calls.some(([fn]) => fn === "moderate_remove_place"));
  assert.ok(calls.some(([fn]) => fn === "moderate_remove_comment"));
  assert.ok(calls.some(([fn]) => fn === "moderate_remove_photo"));
  assert.ok(calls.some(([fn]) => fn === "undo_moderation_action"));
  assert.ok(calls.some(([fn]) => fn === "review_point_appeal"));

  const modProfile = await getMyModeratorProfile(modClient);
  assert.equal(modProfile.displayName, "Campus Steward");
  await assert.rejects(
    updateModeratorDisplayName(modClient, "   "),
    /between 1 and 32/,
  );
  assert.equal(
    await updateModeratorDisplayName(modClient, "  Slug   Mod "),
    "Slug Mod",
  );
  assert.equal(formatThreadSender("Owner", "owner"), "Owner");
  assert.equal(formatThreadSender("Slug Mod", "owner"), "Slug Mod (owner)");
  assert.equal(formatThreadSender("", "reviewer"), "Reviewer");
  assert.equal(formatThreadSender("  ", ""), "Moderator");
  assert.equal(formatThreadSender("Solo", ""), "Solo");
});

test("US-4.10-T-1 AC2 US-4.10-T-2 AC4: photo reporting helpers validate reasons and query user reported photo ids", async () => {
  let sent;
  const client = {
    from: (table) => {
      assert.equal(table, "photo_reports");
      return {
        insert: async (payload) => {
          sent = payload;
          return { error: null };
        },
        select: () => ({
          eq: () => ({
            in: async () => ({ data: [{ photo_id: 4 }], error: null }),
          }),
        }),
      };
    },
  };
  await submitPhotoReport(client, 4, "blurry", "  too dark ");
  assert.deepEqual(sent, {
    photo_id: 4,
    reason: "blurry",
    details: "too dark",
  });
  await assert.rejects(
    submitPhotoReport(client, 4, "bad_reason"),
    /Invalid photo report reason/,
  );
  assert.deepEqual(await getUserReportedPhotoIds(client, "u1", [4, 5]), [4]);
});

test("US-4.10-T-1 AC4: getPlaceFeedback uses get_visible_place_comments RPC and getPlaces filters deleted_at is null", async () => {
  let queriedPlaceCommentsDirectly = false;
  let isDeletedNullCalled = false;
  let placesPage = 0;

  const client = {
    rpc: async (fn) => {
      if (fn === "get_visible_place_comments") {
        return {
          data: [
            {
              id: 20,
              place_id: 1,
              user_id: "u-2",
              content: "Reply to deleted reply",
              created_at: "2026-12-01T00:00:00Z",
              parent_id: 19,
              parent_deleted: true,
            },
          ],
          error: null,
        };
      }
      if (fn === "get_display_names_for_users") {
        return {
          data: [{ user_id: "u-2", display_name: "Sammy Slug" }],
          error: null,
        };
      }
      return { data: [], error: null };
    },
    from: (table) => {
      if (table === "user_profiles") {
        return {
          select: () => ({
            in: async () => ({
              data: [{ user_id: "u-2", display_name: "Sammy Slug" }],
              error: null,
            }),
          }),
        };
      }
      if (table === "place_comments") {
        queriedPlaceCommentsDirectly = true;
      }
      if (table === "places") {
        return {
          select: () => ({
            is: (col, val) => {
              assert.deepEqual([col, val], ["deleted_at", null]);
              isDeletedNullCalled = true;
              return {
                order: () => ({
                  order: () => ({
                    range: () => ({
                      overrideTypes: async () => {
                        placesPage += 1;
                        return {
                          data:
                            placesPage === 1
                              ? [
                                  {
                                    id: 1,
                                    name: "Live Spot",
                                    type: "bathroom",
                                    latitude: 37,
                                    longitude: -122,
                                  },
                                ]
                              : [],
                          error: null,
                        };
                      },
                    }),
                  }),
                }),
              };
            },
          }),
        };
      }
      if (table === "place_votes") {
        return { select: () => ({ eq: async () => ({ data: [], error: null }) }) };
      }
      if (table === "place_reports") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                is: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
              }),
            }),
          }),
        };
      }
      if (table === "comment_reports") {
        return {
          select: () => ({
            eq: () => ({
              in: () => ({ is: async () => ({ data: [], error: null }) }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  const feedback = await getPlaceFeedback(client, 1, "u-1");
  assert.equal(queriedPlaceCommentsDirectly, false);
  assert.equal(feedback.comments.length, 1);
  assert.equal(feedback.comments[0].parentDeleted, true);
  assert.equal(feedback.comments[0].authorName, "Sammy Slug");

  const places = await getPlaces(client);
  assert.equal(isDeletedNullCalled, true);
  assert.equal(places.length, 1);
});

test("US-4.10-T-2: getModerationHistory hydrates multi-reporter threads and getMyPointAppeals handles null pointEntryId", async () => {
  const modMod = await import("../../src/components/places/moderation.ts");
  const { getMyPointAppeals } = await import(
    "../../src/components/leaderboard/leaderboard.ts"
  );

  const client = {
    rpc: async (fn) => {
      if (fn === "get_moderation_history") {
        return {
          data: [
            {
              id: 50,
              target_type: "place",
              target_id: 9,
              target_label: "Oakes Path",
              action_type: "remove",
              actor_email: "dev@ucsc.edu",
              actor_role: "developer",
              penalty_points: -25,
              report_ids: [101, 102],
              report_threads: [
                {
                  report_id: 101,
                  reporter_name: "Slug 1111",
                  reason: "closed",
                  closed_at: "2026-12-01T00:00:00Z",
                },
                {
                  report_id: 102,
                  reporter_name: "Slug 2222",
                  reason: "inaccurate",
                  closed_at: null,
                },
              ],
              any_open_report: true,
              has_user_message: true,
              undone_at: null,
              undone_by_email: null,
              created_at: "2026-12-01T00:00:00Z",
            },
          ],
          error: null,
        };
      }
      if (fn === "get_my_point_appeals") {
        return {
          data: [
            {
              id: 88,
              point_entry_id: null,
              reason: "Undone appeal",
              status: "resolved",
              reviewer_reply: "Moderation action was undone.",
              reviewed_by_name: "Developer",
              reviewed_at: "2026-12-01T01:00:00Z",
              closed_at: "2026-12-01T01:00:00Z",
              closed_by_name: "Developer",
              needs_moderator_attention: false,
              created_at: "2026-12-01T00:00:00Z",
              penalty_points: -25,
              penalty_description: "Removed reported place: Oakes Path",
            },
          ],
          error: null,
        };
      }
      return { data: [], error: null };
    },
    from: (table) => {
      if (table === "report_messages") {
        return {
          select: () => ({
            in: () => ({
              order: () => ({
                order: async () => ({
                  data: [
                    {
                      id: 1,
                      report_type: "place",
                      report_id: 101,
                      sender_role: "developer",
                      sender_label: "Dev",
                      body: "Reply 1",
                      created_at: "2026-12-01T00:01:00Z",
                    },
                    {
                      id: 2,
                      report_type: "place",
                      report_id: 102,
                      sender_role: "user",
                      sender_label: "Slug 2222",
                      body: "Question from second reporter",
                      created_at: "2026-12-01T00:02:00Z",
                    },
                  ],
                  error: null,
                }),
              }),
            }),
          }),
        };
      }
      if (table === "appeal_messages") {
        return {
          select: () => ({
            in: () => ({
              order: () => ({
                order: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          in: () => ({
            order: () => ({
              order: async () => ({ data: [], error: null }),
            }),
          }),
        }),
      };
    },
  };

  const history = await modMod.getModerationHistory(client, "all");
  assert.equal(history[0].reportThreads?.length, 2);
  assert.equal(history[0].reportThreads?.[1].reportId, 102);
  assert.equal(
    history[0].reportThreads?.[1].messages?.[0].body,
    "Question from second reporter",
  );

  const appeals = await getMyPointAppeals(client);
  assert.equal(appeals[0].pointEntryId, null);
  assert.equal(appeals[0].status, "resolved");
  assert.equal(appeals[0].penaltyPoints, -25);
});
