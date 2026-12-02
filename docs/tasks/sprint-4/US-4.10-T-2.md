---
id: US-4.10-T-2
story: US-4.10
sprint: 4
assignee: Leo
estimate_hours: 6
---

# Add point appeals, two-way moderation reply threads, and moderator display name privacy

## Description

Serves US-4.10 (give contributors a transparent way to appeal moderation penalties and communicate with moderators without exposing moderator email addresses). Building on `US-4.10-T-1`, this slice adds penalty appeals with automatic refund and content restoration upon approval, persistent two-way conversation threads on appeals and reports that pop back up to moderation on user replies, thread close/reopen workflows, and separate moderator display names so `@ucsc.edu` addresses are never exposed to non-moderators.

Out of scope: automated appeal scoring without human review, email/push delivery for moderation replies, and attachments in appeal/report threads.

## Specs

- Migration `supabase/migrations/20261201020000_appeals_threads_and_moderator_privacy.sql` and matching transactional rollback `supabase/rollbacks/20261201020000_appeals_threads_and_moderator_privacy.rollback.sql`:
  - Extends `place_reports`, `comment_reports`, and `photo_reports` with `moderation_reply`, `closed_at`, `closed_by_email`, and `needs_moderator_attention`; replaces `*_user_id_key` unique constraints with partial unique indexes `place_reports_open_unique`, `comment_reports_open_unique`, and `photo_reports_open_unique` (`where closed_at is null`).
  - Adds `moderation_reply` to `moderation_actions` and `display_name` (checked 1–32 trimmed chars) to `moderators`.
  - Creates `public.point_appeals` (one appeal per negative penalty entry, `unique (point_entry_id)`) plus `public.appeal_messages` and `public.report_messages` thread tables with RLS policies (`point_appeals_read`, `appeal_messages_read`, `report_messages_read` using qualified outer-table columns).
  - Enforces column-level `select` grants on `place_reports`, `comment_reports`, `photo_reports`, and `point_appeals` excluding `reviewed_by_email` and `closed_by_email` from `authenticated`.
  - Adds moderator display name helpers (`current_moderator_display_name`, `update_moderator_display_name(new_name)`) independent of `user_profiles.display_name`, updating existing moderator message labels and extending `get_my_moderator_profile` and `list_moderators` with `display_name`.
  - Adds appeal RPCs: `submit_point_appeal(p_point_entry_id, p_reason)`, `get_my_point_appeals()` (returns `reviewed_by_name` and `closed_by_name` instead of emails), `get_appeals_for_moderation()`, `get_appeal_history_for_moderation(filter_scope, limit_count)`, `review_point_appeal(p_appeal_id, p_decision, p_reply)`, `reply_to_point_appeal(p_appeal_id, p_body)`, `close_point_appeal(p_appeal_id)`, and `reopen_point_appeal(p_appeal_id)`. Approving an appeal refunds the negative penalty via `'appeal_refund'`, restores the removed place/comment/photo and original positive points, sets linked `'approved'` reports to `'dismissed'`, and marks the ledger entry undone.
  - Adds report thread and moderation RPCs: `reply_to_report(p_report_type, p_report_id, p_body)`, `close_report(p_report_type, p_report_id)`, `reopen_report(p_report_type, p_report_id)`, `get_report_followups_for_moderation()`, locked-down internal `record_moderator_reply_messages` (revoked from `public`, `anon`, `authenticated`, enforcing `current_moderator_role()`), updated 2-argument `moderate_*` actions taking optional `p_reply`, `undo_moderation_action` clearing `moderation_reply`, and `get_moderation_history` exposing `report_ids`, `any_open_report`, and `has_user_message`.
  - Rollback drops PR 3 RPCs/tables/columns, deduplicates and restores `*_user_id_key` unique constraints and `US-4.10-T-1` column grants, and restores the `US-4.10-T-1` 1-argument `moderate_*`, `get_my_moderator_profile`, `list_moderators`, `get_moderation_history`, and `undo_moderation_action` definitions.
- Client helpers and UI components:
  - `src/components/leaderboard/leaderboard.ts` & `LeaderboardScreen.tsx`: `submitPointAppeal`, `getMyPointAppeals`, mapping `reviewedByName` / `closedByName` cleanly, and rendering `"Appeal"` / `"Appeal Rejected"` / `"Appeal Closed"` states with follow-up replies in Recent Points Activity.
  - `src/components/places/feedback.ts` & `FeedbackReportsScreen.tsx`: `getUserSubmissions` loads `appeal_messages` / `report_messages` without querying `closed_by_email`; `replyToReport` & `replyToPointAppeal` send user thread replies; open reports filter `.is("closed_at", null)` (`photos.ts` `getUserReportedPhotoIds`, `feedback.ts` `fetchUserReportedCommentIds` / `getPlaceFeedback`).
  - `src/components/places/moderation.ts` & `ModerationPanel.tsx`: `updateModeratorDisplayName`, `getAppealsForModeration`, `getAppealHistoryForModeration`, `reviewPointAppeal`, `replyToPointAppeal`, `closePointAppeal`, `reopenPointAppeal`, `getReportFollowupsForModeration`, `replyToReport`, `closeReport`, `reopenReport`, optional reply input on moderation actions, Appeal Review + Appeal History `All` / `My`, Report Follow-ups, close/reopen buttons, and Moderator Display Name editor.

## Requirements

- Follow `AGENTS.md` and `docs/privacy-and-security.md`: non-moderators and students must never see moderator `@ucsc.edu` emails via `point_appeals`, `*_reports`, `get_my_point_appeals`, `appeal_messages`, `report_messages`, or `src/components/places/feedback.ts`.
- Updating a moderator display name must not overwrite `user_profiles.display_name` used by comments and the public leaderboard.
- `record_moderator_reply_messages` must remain revoked from `public`, `anon`, and `authenticated`.
- Database migration and rollback must wrap changes in `begin; ... commit;` and support full multi-step reverse rollback through `US-4.10-T-1` and `main` schemas.
- Reuse existing React Native, Supabase, and UI theme modules; add no new runtime dependencies.
- Commit tests matching `US-4.10-T-2 AC<n>: ...` covering all acceptance criteria across `tests/leaderboard/moderation-roles-undo-database.test.mjs`, `tests/leaderboard/points-improvements.test.mjs`, and `tests/leaderboard/points-improvements.spec.tsx`. Run `npm run check:scripts` and `node scripts/check-changed-coverage.mjs task/US-4.10-T-1` cleanly.

## Acceptance criteria

1. Students can submit one appeal per negative penalty entry via `submit_point_appeal`, read their appeal status and thread without moderator emails via `get_my_point_appeals`, and submit appeals from `LeaderboardScreen` Recent Points Activity.
2. Moderators can review appeals via `review_point_appeal`: approving refunds the penalty, restores the soft-deleted item and original positive points, sets linked `'approved'` reports to `'dismissed'`, and marks the `moderation_actions` entry undone; rejected appeals appear in `get_appeal_history_for_moderation`.
3. Persistent `appeal_messages` and `report_messages` threads support unlimited two-way replies (`reply_to_point_appeal`, `reply_to_report`), with student replies setting `needs_moderator_attention = true` so threads pop back up in moderation (`get_appeals_for_moderation`, `get_report_followups_for_moderation`).
4. Moderators can close and reopen appeal and report threads (`close_point_appeal`, `reopen_point_appeal`, `close_report`, `reopen_report`), preventing duplicate active reports (`*_open_unique`) while letting users submit a new report once a prior thread is closed.
5. `moderators.display_name` (`update_moderator_display_name`, `current_moderator_display_name`) remains independent of `user_profiles.display_name`, labels moderator messages without exposing `@ucsc.edu` emails, and updates `get_my_moderator_profile` and `list_moderators`.
6. Column-level `select` grants on `place_reports`, `comment_reports`, `photo_reports`, and `point_appeals` deny `authenticated` reads on `reviewed_by_email` and `closed_by_email`, `feedback.ts` never selects `closed_by_email`, and message RLS restricts threads to owners and moderators.
7. Direct execution of `record_moderator_reply_messages` by `anon` or non-moderator `authenticated` callers fails with an authorization error.
8. Running the PR 3 rollback cleans up `appeal_messages`, `report_messages`, `point_appeals`, and PR 3 columns/functions, restores `*_user_id_key` unique constraints and `US-4.10-T-1` functions cleanly, and supports multi-step reverse rollback back to `main`.
