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
  postComment,
  submitCommentReport,
} from "../../src/components/places/feedback.ts";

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
