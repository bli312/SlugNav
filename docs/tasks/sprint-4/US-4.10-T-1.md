---
id: US-4.10-T-1
story: US-4.10
sprint: 4
assignee: Leo
estimate_hours: 6
---

# Enforce daily point caps, leaderboard flooring, and visible comment threads

## Description

Serves US-4.10 (improve the UCSC campus points system with fair daily limits and transparent feedback while keeping community comments clean). This slice enforces per-day positive point caps across all contribution categories, prevents concurrent or backdated database inserts from exceeding daily limits, floors negative leaderboard totals at 0 while showing signed point history, supports editing display names across contribution surfaces, and adds comment threading, author soft-deletion with point reversal, database-enforced deleted root visibility, and comment reporting.

Out of scope: moderator role hierarchy (`owner` / `developer` / `reviewer`), flagged place map pins, photo reporting, moderation penalties and undo flows (`US-4.10-T-2`), and penalty point appeals or two-way reply threads.

## Specs

- Migration `supabase/migrations/20261201000000_points_caps_and_comment_threading.sql` and matching transactional rollback `supabase/rollbacks/20261201000000_points_caps_and_comment_threading.rollback.sql`:
  - Drops `user_points_points_check` so `user_points` stores `0`-point cap/audit entries and negative penalty entries, and adds `user_points_user_category_date_idx` on `(user_id, category, created_at desc)`.
  - Idempotently defines `public.is_valid_place_vote(p_place_id, p_option_key, p_choice)`, `public.validate_place_vote()`, and `trg_validate_place_vote` on `public.place_votes`.
  - Adds internal (`service_role`-only) `public.lock_daily_points(p_user_id, p_category)` using `pg_advisory_xact_lock` on `(user_id, category)` and volatile `public.daily_category_points(p_user_id, p_category)` measured by Pacific Time (`America/Los_Angeles`).
  - Updates the four `after insert` point triggers (`on_place_created_award_points`, `on_photo_created_award_points`, `on_comment_created_award_points`, `on_vote_created_award_points`) to acquire the advisory lock, check daily totals before awarding, write server `now()` timestamps on `user_points.created_at` (ignoring client-supplied backdated timestamps), and insert a `0`-point audit row with explanation when capped or ineligible:
    - Places (`add_place`): `+50` pts, max 3/day (`150` pts/day).
    - Photos (`add_photo`): `+20` pts, max 3/day (`60` pts/day).
    - Comments (`add_comment`): `+10` pts only when trimmed content length is `>= 5`, max 3/day (`30` pts/day).
    - Votes & Likes (`add_vote`): `+5` pts, max 5/day (`25` pts/day).
  - Updates `leaderboard_view`, `get_leaderboard(limit_count)`, and `get_user_rank(target_user_id)` so `total_points` is floored at `0` (`greatest(..., 0)`) and `contributions_count` counts only `points > 0` entries, while `get_user_points_history(limit_count)` returns signed positive, `0`, and negative entries.
  - Adds `get_contribution_point_status(p_reference_type, p_reference_id)` returning `(points_awarded, description)` for toast explanations.
  - Extends `public.place_comments` with `parent_id` (self-referencing cascade FK), `deleted_at`, and `deleted_reason` (`'author_deleted'` or `'moderated'`). Adds `delete_own_comment(p_comment_id)` to soft-delete owned comments and remove earned `'comment'` points without applying a penalty.
  - Adds `has_deleted_root_comment(p_comment_id)`, tightens `place_comments_read` RLS so non-authors cannot select deleted comments or replies descending from a deleted root comment, and exposes `get_visible_place_comments(p_place_id)` RPC returning visible comments with `parent_deleted` indicator.
  - Creates `public.comment_reports` (`id`, `comment_id`, `user_id`, `reason` in `'spam' | 'harassment' | 'inaccurate' | 'inappropriate' | 'other'`, `details`, `created_at`, unique `(comment_id, user_id)`) with RLS restricting reads and inserts to `auth.uid() = user_id`.
  - Rollback permanently deletes soft-deleted comments and orphaned replies descending from soft-deleted roots (`where deleted_at is not null or public.has_deleted_root_comment(id)`) before dropping `deleted_at` / `parent_id` and restoring the open `place_comments_read` policy, and cleanly drops all new functions, views, triggers, indexes, and `comment_reports`.
- Client helpers and UI components:
  - `src/components/leaderboard/leaderboard.ts`: `formatSignedPoints`, `getContributionPointStatus`, `getUserPointsHistory`, and `getDisplayNamesMap`.
  - `src/components/leaderboard/PointsToast.tsx`: optional `allowZero` support displaying `+0 Points` and cap/min-length explanations.
  - `src/components/leaderboard/DisplayNameEditor.tsx`: reusable inline display name editor wired into `LeaderboardScreen.tsx` and `PlaceFeedbackModal.tsx`.
  - `src/components/leaderboard/LeaderboardScreen.tsx`: displays `Recent Points Activity` with signed positive, zero, and negative entries.
  - `src/components/places/AddPlaceForm.tsx`, `PlaceFeedbackModal.tsx`, `PlacePhotos.tsx`, `PhotoThumbnails.tsx`: show contributor display names, call `getContributionPointStatus` on capped/short submissions, render nested replies with `"Original comment was deleted"` notices, and submit comment reports.
  - `src/components/places/feedback.ts` & `photos.ts` & `FeedbackReportsScreen.tsx`: `filterVisiblePlaceComments`, `getPlaceFeedback` calling `get_visible_place_comments`, `postComment` with optional `parentId`, `deleteComment` calling `delete_own_comment`, and `submitCommentReport`.

## Requirements

- Follow `AGENTS.md` and `docs/privacy-and-security.md`: all new database tables and RPCs must enforce Supabase RLS and least-privilege grants without exposing student emails or private schedules.
- Database migration and rollback must both wrap changes in `begin; ... commit;`.
- Internal trigger helpers (`lock_daily_points`, `daily_category_points`) must be revoked from `public`, `anon`, and `authenticated` and restricted to `service_role`.
- Reuse existing React Native, Supabase, and UI theme modules; add no new runtime dependencies.
- Commit tests matching `US-4.10-T-1 AC<n>: ...` covering all acceptance criteria across `tests/leaderboard/points-moderation-database.test.mjs`, `tests/leaderboard/points-improvements.test.mjs`, and `tests/leaderboard/points-improvements.spec.tsx`. Run `npm run check:scripts` and `node scripts/check-changed-coverage.mjs main` cleanly.

## Acceptance criteria

1. Daily point triggers enforce caps per Pacific day (3 places/day, 3 photos/day, 30 comment pts/day requiring >= 5 trimmed characters, 5 votes/day), record `0`-point entries when capped or too short, ignore backdated contribution timestamps using server `now()`, and validate place votes.
2. Concurrent daily point cap checks acquire a transaction-scoped advisory lock per `(user_id, category)` via `lock_daily_points` and release it on commit/rollback, while direct client calls to `lock_daily_points` are rejected.
3. `get_leaderboard` and `get_user_rank` floor negative totals at `0` and count only positive entries, while `get_user_points_history` and `formatSignedPoints` preserve signed positive, zero, and negative entries.
4. `getContributionPointStatus` retrieves cap/min-length explanations and `PointsToast`, `AddPlaceForm`, and `PlaceFeedbackModal` render `+0 Points` feedback when capped or under 5 characters.
5. `delete_own_comment` soft-deletes owned comments and reverses positive points without penalty; `has_deleted_root_comment`, `place_comments_read` RLS, `get_visible_place_comments`, and `filterVisiblePlaceComments` hide deleted parent subtrees, mark orphaned child replies with a deleted-parent notice, and keep authors' own replies accessible.
6. `comment_reports` stores valid comment reports (`spam`, `harassment`, `inaccurate`, `inappropriate`, `other`) via `submitCommentReport` and rejects invalid reasons.
7. `getDisplayNamesMap`, `DisplayNameEditor`, `LeaderboardScreen`, `PlaceFeedbackModal`, and `PlacePhotos` display contributor names across leaderboard, comments, and photo thumbnails and allow editing display names in-place.
8. Running the rollback permanently removes soft-deleted comments and deleted-root replies so they never become public after `place_comments_read` is restored, drops new objects cleanly, and permits clean re-application of the migration.
