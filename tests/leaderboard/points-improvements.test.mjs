import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatSignedPoints,
  getContributionPointStatus,
  getDisplayNamesMap,
  getUserPointsHistory,
} from "../../src/components/leaderboard/leaderboard.ts";
import {
  deleteComment,
  filterVisiblePlaceComments,
  getPlaceFeedback,
  getUserSubmissions,
  postComment,
  submitCommentReport,
} from "../../src/components/places/feedback.ts";
import {
  formatPlaceReportSummary,
  getPlaceReportSummaries,
  getPlaces,
} from "../../src/components/places/places.ts";
import {
  addModerator,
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
  undoModerationAction,
  updateModeratorRole,
} from "../../src/components/places/moderation.ts";
import {
  getUserReportedPhotoIds,
  submitPhotoReport,
} from "../../src/components/places/photos.ts";
import { placeToMarker } from "../../src/components/search/explore.ts";

test("US-4.10-T-1 AC3: formatSignedPoints formats positive, zero, and negative point entries", () => {
  assert.equal(formatSignedPoints(10), "+10 pts");
  assert.equal(formatSignedPoints(1), "+1 pt");
  assert.equal(formatSignedPoints(0), "0 pts");
  assert.equal(formatSignedPoints(-25), "-25 pts");
  assert.equal(formatSignedPoints(-1), "-1 pt");
});

test("US-4.10-T-1 AC4: getContributionPointStatus returns 0-pt reason when capped or too short", async () => {
  const cappedClient = {
    rpc: async (fn, params) => {
      assert.equal(fn, "get_contribution_point_status");
      assert.deepEqual(params, {
        p_reference_type: "comment",
        p_reference_id: "12",
      });
      return {
        data: [
          {
            points_awarded: 0,
            description: "Daily comment points limit reached (30 pts/day)",
          },
        ],
        error: null,
      };
    },
  };

  assert.deepEqual(
    await getContributionPointStatus(
      cappedClient,
      "comment",
      "12",
      10,
      "Comment posted",
    ),
    {
      points: 0,
      message: "Daily comment points limit reached (30 pts/day)",
      allowZero: true,
    },
  );

  assert.deepEqual(
    await getContributionPointStatus(
      { rpc: async () => ({ data: [{ points_awarded: 10 }], error: null }) },
      "comment",
      "13",
      10,
      "Comment posted",
    ),
    {
      points: 10,
      message: "Comment posted",
      allowZero: false,
    },
  );

  assert.deepEqual(
    await getContributionPointStatus(
      {},
      "place",
      "1",
      50,
      "Added campus place: Baskin",
    ),
    {
      points: 50,
      message: "Added campus place: Baskin",
      allowZero: false,
    },
  );
});

test("US-4.10-T-1 AC3: getUserPointsHistory reads RPC entries and falls back cleanly", async () => {
  const rpcClient = {
    rpc: async () => ({
      data: [
        {
          id: 9,
          points: -25,
          category: "moderation_penalty",
          description: "Removed reported place (-50% penalty)",
          created_at: "2026-12-01T00:00:00Z",
        },
        {
          id: 8,
          points: 0,
          category: "add_comment",
          description: "Comment under 5 characters (0 pts)",
          created_at: "2026-12-01T00:00:00Z",
        },
      ],
      error: null,
    }),
  };

  const rows = await getUserPointsHistory(rpcClient, "u1", 10);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].points, -25);
  assert.equal(rows[1].points, 0);

  assert.deepEqual(await getUserPointsHistory({}, ""), []);
});

test("US-4.10-T-1 AC7: getDisplayNamesMap maps user profiles by id and handles empty inputs", async () => {
  assert.deepEqual(await getDisplayNamesMap({}, []), {});
  const client = {
    from: (table) => {
      assert.equal(table, "user_profiles");
      return {
        select: () => ({
          in: async () => ({
            data: [{ user_id: "u1", display_name: " Sammy Slug " }],
            error: null,
          }),
        }),
      };
    },
  };
  assert.deepEqual(await getDisplayNamesMap(client, ["u1", "u2"]), {
    u1: "Sammy Slug",
  });
});

test("US-4.10-T-1 AC5: filterVisiblePlaceComments hides deleted parent subtrees and preserves sub-replies with deleted parent notice", () => {
  const visible = filterVisiblePlaceComments(
    [
      {
        id: 1,
        place_id: 10,
        user_id: "u1",
        content: "Main comment deleted",
        created_at: "2026-12-01T00:00:00Z",
        parent_id: null,
        deleted_at: "2026-12-01T01:00:00Z",
      },
      {
        id: 2,
        place_id: 10,
        user_id: "u2",
        content: "Reply to deleted main",
        created_at: "2026-12-01T00:05:00Z",
        parent_id: 1,
        deleted_at: null,
      },
      {
        id: 3,
        place_id: 10,
        user_id: "u1",
        content: "Active main comment",
        created_at: "2026-12-01T00:10:00Z",
        parent_id: null,
        deleted_at: null,
      },
      {
        id: 4,
        place_id: 10,
        user_id: "u2",
        content: "Sub-reply deleted",
        created_at: "2026-12-01T00:15:00Z",
        parent_id: 3,
        deleted_at: "2026-12-01T01:05:00Z",
      },
      {
        id: 5,
        place_id: 10,
        user_id: "u3",
        content: "Nested reply still visible",
        created_at: "2026-12-01T00:20:00Z",
        parent_id: 4,
        deleted_at: null,
      },
    ],
    { u1: "Alice" },
  );

  assert.deepEqual(
    visible.map((c) => c.id),
    [3, 5],
  );
  assert.equal(visible[0].authorName, "Alice");
  assert.equal(visible[1].parentDeleted, true);
});

test("US-4.10-T-1 AC5 AC6: getPlaceFeedback uses get_visible_place_comments RPC and comment actions call DB helpers", async () => {
  let queriedPlaceCommentsDirectly = false;
  const feedbackClient = {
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
      return { data: [], error: null };
    },
    from: (table) => {
      if (table === "place_comments") queriedPlaceCommentsDirectly = true;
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
      if (table === "place_votes") {
        return { select: () => ({ eq: async () => ({ data: [], error: null }) }) };
      }
      if (table === "place_reports") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
            }),
          }),
        };
      }
      if (table === "comment_reports") {
        return {
          select: () => ({
            eq: () => ({ in: async () => ({ data: [], error: null }) }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  };

  const feedback = await getPlaceFeedback(feedbackClient, 1, "u-1");
  assert.equal(queriedPlaceCommentsDirectly, false);
  assert.equal(feedback.comments[0].parentDeleted, true);
  assert.equal(feedback.comments[0].authorName, "Sammy Slug");

  let deletedRpcId;
  await deleteComment(
    {
      rpc: async (fn, params) => {
        assert.equal(fn, "delete_own_comment");
        deletedRpcId = params.p_comment_id;
        return { error: null };
      },
    },
    42,
  );
  assert.equal(deletedRpcId, 42);

  let insertedComment;
  await postComment(
    {
      from: (table) => {
        assert.equal(table, "place_comments");
        return {
          insert: (row) => {
            insertedComment = row;
            return {
              select: () => ({
                single: async () => ({
                  data: {
                    id: 77,
                    place_id: 1,
                    user_id: "u-1",
                    content: row.content,
                    created_at: "2026-12-01T00:00:00Z",
                    parent_id: row.parent_id ?? null,
                  },
                  error: null,
                }),
              }),
            };
          },
        };
      },
    },
    1,
    "Reply text",
    20,
  );
  assert.deepEqual(insertedComment, {
    place_id: 1,
    content: "Reply text",
    parent_id: 20,
  });

  let reportPayload;
  await submitCommentReport(
    {
      from: (table) => {
        assert.equal(table, "comment_reports");
        return {
          insert: async (payload) => {
            reportPayload = payload;
            return { error: null };
          },
        };
      },
    },
    12,
    "spam",
    "  meaningless ",
  );
  assert.deepEqual(reportPayload, {
    comment_id: 12,
    reason: "spam",
    details: "meaningless",
  });
  await assert.rejects(
    submitCommentReport({}, 12, "not_a_reason"),
    /Invalid report reason/,
  );
});

test("US-4.10-T-2 AC3: formatPlaceReportSummary and placeToMarker format flagged pins above threshold", async () => {
  const summaryClient = {
    rpc: async () => ({
      data: [
        {
          place_id: 5,
          total_reports: 3,
          reason: "inaccurate",
          reason_count: 2,
        },
        {
          place_id: 5,
          total_reports: 3,
          reason: "duplicate",
          reason_count: 1,
        },
      ],
      error: null,
    }),
  };

  const map = await getPlaceReportSummaries(summaryClient);
  assert.equal(map[5].totalReports, 3);
  assert.equal(
    formatPlaceReportSummary(map[5]),
    "Reported by 3 users because: Inaccurate location or details (2), Duplicate place (1)",
  );

  const marker = placeToMarker(
    {
      id: 5,
      name: "Bathroom #2",
      type: "bathroom",
      latitude: 37.0,
      longitude: -122.06,
    },
    map[5],
  );
  assert.equal(marker.variant, "reported");
  assert.match(
    marker.popup.title,
    /^Bathroom #2 \(Reported by 3 users because:/,
  );
});

test("US-4.10-T-2 AC4: getPlaces filters deleted_at is null", async () => {
  let isDeletedNullCalled = false;
  let page = 0;
  const client = {
    from: (table) => {
      assert.equal(table, "places");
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
                      page += 1;
                      return {
                        data:
                          page === 1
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
    },
  };
  const places = await getPlaces(client);
  assert.equal(isDeletedNullCalled, true);
  assert.equal(places.length, 1);
});

test("US-4.10-T-2 AC1 AC5 AC6: moderation helpers call database RPCs and validate @ucsc.edu emails", async () => {
  const calls = [];
  const modClient = {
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
          data: [{ is_mod: true, role: "owner", email: "bli312@ucsc.edu" }],
          error: null,
        };
      }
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
              undone_at: null,
              undone_by_email: null,
              created_at: "2026-12-01T00:00:00Z",
            },
          ],
          error: null,
        };
      }
      if (fn === "add_moderator") return { data: args.new_email, error: null };
      return { data: null, error: null };
    },
  };

  assert.deepEqual(await getMyModeratorProfile(modClient), {
    isMod: true,
    role: "owner",
    email: "bli312@ucsc.edu",
  });
  assert.equal(await isCurrentUserModerator(modClient), true);
  assert.equal(await isCurrentUserModerator({}), false);

  const queue = await getModerationQueue(modClient);
  assert.equal(queue.places.length, 1);
  assert.equal(queue.comments.length, 1);
  assert.equal(queue.photos.length, 1);
  assert.equal(queue.photos[0].url, "https://signed.test/p.jpg");
  assert.equal(queue.moderators[0].role, "owner");

  const history = await getModerationHistory(modClient, "all");
  assert.equal(history.length, 1);
  assert.equal(history[0].actorRole, "owner");
  await undoModerationAction(modClient, 11);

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
  await moderateRemovePlace(modClient, 1);
  await moderateDismissPlaceReports(modClient, 1);
  await moderateRemoveComment(modClient, 5);
  await moderateDismissCommentReports(modClient, 5);
  await moderateRemovePhoto(modClient, 8);
  await moderateDismissPhotoReports(modClient, 8);

  assert.ok(calls.some(([fn]) => fn === "moderate_remove_place"));
  assert.ok(calls.some(([fn]) => fn === "moderate_remove_comment"));
  assert.ok(calls.some(([fn]) => fn === "moderate_remove_photo"));
  assert.ok(calls.some(([fn]) => fn === "undo_moderation_action"));
});

test("US-4.10-T-2 AC2: photo reporting helpers validate reasons and query user reported photo ids", async () => {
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
  assert.deepEqual(await getUserReportedPhotoIds(client, "u1", []), []);
});

test("US-4.10-T-2 AC7: getUserSubmissions aggregates place, comment, and photo reports without emails", async () => {
  const client = {
    from: (table) => ({
      select: () => ({
        eq: () => ({
          order: async () => {
            if (table === "place_votes") {
              return {
                data: [
                  {
                    id: 1,
                    place_id: 10,
                    option_key: "clean",
                    choice: "yes",
                    updated_at: "2026-12-01T00:00:00Z",
                    places: { name: "McHenry", type: "study_spot" },
                  },
                ],
                error: null,
              };
            }
            if (table === "place_comments") {
              return {
                data: [
                  {
                    id: 2,
                    place_id: 10,
                    content: "Quiet spot",
                    created_at: "2026-12-01T01:00:00Z",
                    parent_id: null,
                    deleted_at: null,
                    deleted_reason: null,
                    places: { name: "McHenry", type: "study_spot" },
                  },
                ],
                error: null,
              };
            }
            if (table === "place_reports") {
              return {
                data: [
                  {
                    id: 3,
                    place_id: 10,
                    reason: "closed",
                    details: null,
                    status: "pending",
                    reviewed_at: null,
                    created_at: "2026-12-01T02:00:00Z",
                    places: [{ name: "McHenry", type: "study_spot" }],
                  },
                ],
                error: null,
              };
            }
            if (table === "comment_reports") {
              return {
                data: [
                  {
                    id: 4,
                    comment_id: 9,
                    reason: "spam",
                    details: "bot",
                    status: "approved",
                    reviewed_at: "2026-12-01T03:00:00Z",
                    created_at: "2026-12-01T02:30:00Z",
                    place_comments: [
                      {
                        id: 9,
                        content: "Buy stuff",
                        place_id: 10,
                        places: [{ name: "McHenry", type: "study_spot" }],
                      },
                    ],
                  },
                ],
                error: null,
              };
            }
            if (table === "photo_reports") {
              return {
                data: [
                  {
                    id: 5,
                    photo_id: 7,
                    reason: "blurry",
                    details: "dark",
                    status: "dismissed",
                    reviewed_at: "2026-12-01T04:00:00Z",
                    created_at: "2026-12-01T03:00:00Z",
                    place_photos: {
                      id: 7,
                      place_id: 10,
                      places: { name: "McHenry", type: "study_spot" },
                    },
                  },
                ],
                error: null,
              };
            }
            return { data: [], error: null };
          },
        }),
      }),
    }),
  };

  const subs = await getUserSubmissions(client, "user-1");
  assert.equal(subs.votes.length, 1);
  assert.equal(subs.comments.length, 1);
  assert.equal(subs.reports.length, 3);
  assert.equal(subs.reports[0].targetType, "photo");
  assert.equal(subs.reports[0].id, 2000005);
  assert.equal(subs.reports[1].targetType, "comment");
  assert.equal(subs.reports[1].id, 1000004);
  assert.equal(subs.reports[2].targetType, "place");
});
