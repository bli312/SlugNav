---
id: US-4.10-T-1
story: US-4.10
sprint: 4
assignee: Leo
estimate_hours: 6
---

# Add moderation roles, photo reporting, flagged map pins, and undoable 50% penalties

## Description

Serves US-4.10 (enforce point deductions for invalid contributions and provide accountable community moderation). Building on the daily point caps and comment visibility merged into `main`, this slice adds three-tier moderator roles (`owner`, `developer`, `reviewer`), photo reporting, flagged place warnings on map markers and detail panels, jump-to-pin map navigation, 50% moderation point penalties alongside positive point revocation, deduplicated moderation history, and role-enforced Undo.

Out of scope: penalty point appeals (`point_appeals`), persistent two-way appeal or report reply threads (`appeal_messages`, `report_messages`), thread close/reopen flows, and custom moderator display names (`US-4.10-T-2`).

## Specs

- Migration `supabase/migrations/20261201010000_flagged_pins_roles_and_moderation.sql` and matching transactional rollback `supabase/rollbacks/20261201010000_flagged_pins_roles_and_moderation.rollback.sql`:
  - Creates `public.moderators` (`email` lowercase `@ucsc.edu` PK, `role` in `'owner' | 'developer' | 'reviewer'`, `created_at`) seeded with the team owner and developer.
  - Adds role helpers and team RPCs: `current_user_email`, `current_moderator_role`, `is_moderator`, `get_my_moderator_profile`, `list_moderators`, `add_moderator(new_email, new_role)`, `update_moderator_role(target_email, new_role)`, and `remove_moderator(target_email)`. Validates `@ucsc.edu` emails, lets owners manage developers and reviewers, lets developers manage reviewers only, blocks reviewers from managing the team, and protects the owner account from demotion or removal.
  - Adds soft-delete columns (`deleted_at`, `deleted_reason`) to `places` and `place_photos`.
  - Adds moderation review status columns (`status` in `'pending' | 'approved' | 'dismissed'`, `reviewed_by`, `reviewed_by_email`, `reviewed_at`) to `place_reports` and `comment_reports`, and restricts `authenticated` column `select` grants so `reviewed_by_email` is excluded.
  - Creates `public.photo_reports` (`id`, `photo_id`, `user_id`, `reason` in `'inappropriate' | 'inaccurate' | 'blurry' | 'duplicate' | 'other'`, `details`, `created_at`, `status`, `reviewed_by`, `reviewed_by_email`, `reviewed_at`, unique `(photo_id, user_id)`) with RLS and column-level `select` grant excluding `reviewed_by_email`.
  - Qualifies outer-table IDs in `places_read` (`pr.place_id = public.places.id`) and `place_photos_read` (`pr.photo_id = public.place_photos.id`) RLS so reporters retain visibility of the specific deleted place or photo they reported without accessing unrelated deleted rows.
  - Creates `public.moderation_actions` accountability ledger recording `target_type`, `target_id`, `target_label`, `action_type`, `actor_user_id`, `actor_email`, `actor_role`, original points snapshot, `penalty_points`, `target_owner_id`, `report_ids`, and `undone_at` / `undone_by_email`.
  - Adds flagged pin & moderation queue RPCs: `get_place_report_summaries` (pending places with report count >= 3), `get_reported_places_for_moderation`, `get_reported_comments_for_moderation`, and `get_reported_photos_for_moderation`.
  - Adds moderation remove/dismiss RPCs with 50% penalties (`moderate_remove_place` `-25`, `moderate_remove_comment` `-5`, `moderate_remove_photo` `-10` plus revoking original positive points), `get_moderation_history(filter_scope, limit_count)` (deduplicated per target, active `undone_at is null` only, supporting `'all'` and `'my'`), and `undo_moderation_action(p_action_id)` enforcing reviewer self-only undo vs developer/owner any-undo while restoring content, original points, and `'pending'` reports.
  - Rollback permanently deletes soft-deleted `place_photos` and `places` (`where deleted_at is not null`) before restoring unfiltered `using (true)` read policies and dropping new tables, columns, and functions cleanly.
- Client helpers and UI components:
  - `src/components/places/places.ts`: `getPlaces` filters `.is("deleted_at", null)`; `getPlaceReportSummaries` & `formatPlaceReportSummary` fetch and format flagged pin summaries.
  - `src/components/places/photos.ts`: `getPlacePhotos` filters `.is("deleted_at", null)`; adds `submitPhotoReport` and `getUserReportedPhotoIds`.
  - `src/components/places/feedback.ts`: extends `getUserSubmissions` with `comment_reports` and `photo_reports` without querying `reviewed_by_email`.
  - `src/components/places/moderation.ts` & `ModerationPanel.tsx` & `FeedbackReportsScreen.tsx`: `getMyModeratorProfile`, `isCurrentUserModerator`, `getModerationQueue`, `getModerationHistory`, `addModerator`, `updateModeratorRole`, `removeModerator`, `moderateRemovePlace`, `moderateDismissPlaceReports`, `moderateRemoveComment`, `moderateDismissCommentReports`, `moderateRemovePhoto`, `moderateDismissPhotoReports`, `undoModerationAction`, plus `All` / `My` history filter, `Undo` controls, Team role panel, and `View on map` jump.
  - `src/components/search/explore.ts`, `CampusSearch.tsx`, `useCampusSearch.ts`, `SelectedPlaceCard.tsx`, `src/app/index.tsx`, `src/app/feedback-reports.tsx`: `placeToMarker` marks threshold places with `variant: "reported"` and warning title; `CampusSearch` accepts `initialPlaceId` to focus that map pin; `SelectedPlaceCard` & `PlaceFeedbackModal` show the flagged warning banner; `PlacePhotos` & `PhotoThumbnails` expose photo reporting controls.
  - `src/components/leaflet/LeafletMap.ts`, `LeafletMarker.ts`, `LeafletPopup.ts`: render red `reportedPinIcon` when marker `variant === "reported"`.

## Requirements

- Follow `AGENTS.md` and `docs/privacy-and-security.md`: student-facing report queries and RLS column grants must never expose moderator `@ucsc.edu` emails (`reviewed_by_email`) to non-moderators.
- Preserve the existing `AccountHeader` sandwich menu behavior on `src/app/index.tsx` and keep existing class calendar and navigation tests passing.
- Database migration and rollback must both wrap changes in `begin; ... commit;` and pass reverse rollback cleanly back to the `main` schema.
- Normal place and photo browsing queries (`getPlaces`, `getPlacePhotos`) must filter out soft-deleted items (`deleted_at is null`).
- Reuse existing React Native, Leaflet, Supabase, and UI theme modules; add no new runtime dependencies.
- Commit tests matching `US-4.10-T-1 AC<n>: ...` covering all acceptance criteria across `tests/leaderboard/moderation-roles-undo-database.test.mjs`, `tests/leaderboard/points-improvements.test.mjs`, `tests/leaderboard/points-improvements.spec.tsx`, and `tests/search/CampusSearch.spec.tsx`. Run `npm run check:scripts` and `node scripts/check-changed-coverage.mjs main` cleanly.

## Acceptance criteria

1. The moderator role hierarchy enforces `@ucsc.edu` email validation, lets owners manage developers and reviewers, limits developers to adding/managing reviewers only, blocks reviewers from managing roles, and prevents non-moderators from accessing moderation queues or actions.
2. `submitPhotoReport` and `getUserReportedPhotoIds` validate photo report reasons and record `photo_reports`, while `PlacePhotos` renders contributor reporting UI.
3. Flagged pin summaries (`getPlaceReportSummaries`, `formatPlaceReportSummary`) and `placeToMarker` classify threshold places (`>= 3` reports) with `"reported"` markers, red `reportedPinIcon` pins in `LeafletMap`, and warning banners on `SelectedPlaceCard` and `PlaceFeedbackModal`.
4. `getPlaces` and `getPlacePhotos` exclude soft-deleted items (`deleted_at is null`), while tightened `places_read` and `place_photos_read` RLS qualify outer-table IDs so reporters cannot read unrelated soft-deleted records or select `reviewed_by_email`.
5. `moderate_remove_place`, `moderate_remove_comment`, and `moderate_remove_photo` soft-delete targets, remove original positive points, record 50% negative penalties, retain report status as `"approved"`, and log actions in `moderation_actions`.
6. `moderate_dismiss_*_reports`, deduplicated `get_moderation_history` (`all` and `my` scopes), and `undo_moderation_action` enforce reviewer own-only undo vs developer/owner any-undo and restore targets, original points, and `'pending'` reports.
7. `getUserSubmissions`, `FeedbackReportsScreen`, `ModerationPanel`, and `CampusSearch` expose user report statuses without email leakage, support moderation queue/history/team UI flows, and navigate to flagged pins via `initialPlaceId`.
8. Running the moderation rollback permanently removes soft-deleted places and photos before restoring open read policies, drops PR 2 tables, columns, and functions cleanly, and allows clean re-application of the migration.
