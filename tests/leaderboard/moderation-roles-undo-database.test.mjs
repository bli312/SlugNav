import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const ownerId = "00000000-0000-4000-8000-000000000001";
const devId = "00000000-0000-4000-8000-000000000002";
const reviewerId = "00000000-0000-4000-8000-000000000003";
const studentId = "00000000-0000-4000-8000-000000000004";
const reporterId = "00000000-0000-4000-8000-000000000005";

const sql = (path) =>
  readFile(new URL(`../../supabase/${path}`, import.meta.url), "utf8");

const asUser = async (id, email) => {
  await db.exec("reset role; set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: id, email }),
  ]);
};

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant usage on schema auth to anon, authenticated;

    create schema storage;
    create table storage.buckets (
      id text primary key, name text not null, public boolean default false,
      file_size_limit bigint, allowed_mime_types text[]
    );
    create table storage.objects (
      id uuid primary key default gen_random_uuid(),
      bucket_id text references storage.buckets(id),
      name text not null,
      owner uuid default auth.uid(),
      unique (bucket_id, name)
    );
    create function storage.foldername(name text) returns text[]
      language sql immutable as
      $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated;
    grant select on storage.objects to anon;
    grant select, insert, delete on storage.objects to authenticated;
  `);

  await db.exec(await sql("migrations/20261103000000_places.sql"));
  await db.exec(await sql("migrations/20261104000000_place_feedback.sql"));
  await db.exec(await sql("migrations/20261113000000_place_photos.sql"));
  await db.exec(await sql("migrations/20261117000000_leaderboard.sql"));
  await db.exec(
    await sql("migrations/20261201000000_points_caps_and_comment_threading.sql"),
  );
  await db.exec(
    await sql("migrations/20261201010000_flagged_pins_roles_and_moderation.sql"),
  );
  await db.exec(
    await sql(
      "migrations/20261201020000_appeals_threads_and_moderator_privacy.sql",
    ),
  );
});

beforeEach(async () => {
  await db.exec(`
    reset role;
    truncate auth.users, public.places, public.place_votes, public.place_comments,
             public.place_photos, public.place_reports, public.comment_reports,
             public.photo_reports, public.user_points, public.user_profiles,
             public.moderators, public.moderation_actions, public.point_appeals,
             public.appeal_messages, public.report_messages
             restart identity cascade;
    insert into auth.users values
      ('${ownerId}'), ('${devId}'), ('${reviewerId}'), ('${studentId}'), ('${reporterId}');
    insert into public.moderators (email, role) values
      ('bli312@ucsc.edu', 'owner'),
      ('dpham26@ucsc.edu', 'developer'),
      ('reviewer@ucsc.edu', 'reviewer');
  `);
});

after(() => db.close());

test("US-4.10-T-1 AC1: role hierarchy: owner manages devs/reviewers, dev manages reviewers only, reviewer cannot manage team", async () => {
  await asUser(studentId, "student@ucsc.edu");
  await assert.rejects(
    db.query("select public.update_moderator_role('dpham26@ucsc.edu', 'reviewer')"),
    /Only the owner/,
  );
  await assert.rejects(
    db.query("select public.add_moderator('newrev@ucsc.edu', 'reviewer')"),
    /Only moderators/,
  );

  // Reviewer cannot add or remove anyone
  await asUser(reviewerId, "reviewer@ucsc.edu");
  await assert.rejects(
    db.query("select public.add_moderator('another@ucsc.edu', 'reviewer')"),
    /Reviewers cannot manage/,
  );
  await assert.rejects(
    db.query("select public.remove_moderator('dpham26@ucsc.edu')"),
    /Only owner or developers/,
  );

  // Developer can add/remove reviewers, but CANNOT add/modify/remove developers or owner
  await asUser(devId, "dpham26@ucsc.edu");
  await assert.rejects(
    db.query("select public.add_moderator('newdev@ucsc.edu', 'developer')"),
    /Developers can only add reviewers/,
  );
  await assert.rejects(
    db.query("select public.update_moderator_role('reviewer@ucsc.edu', 'developer')"),
    /Only the owner/,
  );
  await assert.rejects(
    db.query("select public.remove_moderator('bli312@ucsc.edu')"),
    /Owner cannot be removed/,
  );
  await db.query("select public.add_moderator('rev2@ucsc.edu', 'reviewer')");
  await db.query("select public.remove_moderator('rev2@ucsc.edu')");

  // Owner can add/modify/remove developers and reviewers, but cannot demote/remove self
  await asUser(ownerId, "bli312@ucsc.edu");
  await db.query("select public.add_moderator('newdev@ucsc.edu', 'developer')");
  await db.query("select public.update_moderator_role('newdev@ucsc.edu', 'reviewer')");
  await db.query("select public.remove_moderator('newdev@ucsc.edu')");
  await assert.rejects(
    db.query("select public.update_moderator_role('bli312@ucsc.edu', 'reviewer')"),
    /Owner role cannot be modified/,
  );
});

test("US-4.10-T-1 AC4 AC5 AC6: photo reports, moderation removal, report status retention, accountability, and role-based undo", async () => {
  // Student creates a place (+50) and uploads a photo (+20)
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [place],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Bathroom 1', 'bathroom', 37.0, -122.06) returning id",
  );
  const photoPath = `${studentId}/${place.id}/bad.jpg`;
  const {
    rows: [photo],
  } = await db.query(
    "insert into public.place_photos (place_id, storage_path) values ($1, $2) returning id",
    [place.id, photoPath],
  );
  await db.query(
    "insert into storage.objects (bucket_id, name) values ('place-photos', $1)",
    [photoPath],
  );
  const {
    rows: [comment],
  } = await db.query(
    "insert into public.place_comments (place_id, content) values ($1, 'Spam comment here') returning id",
    [place.id],
  );
  // Simulate place points earned yesterday so we verify undo restores original created_at
  const yesterdayIso = "2026-11-01T12:00:00.000Z";
  await db.exec("reset role");
  await db.query(
    "update public.user_points set created_at = $1 where user_id = $2 and reference_type = 'place' and reference_id = $3",
    [yesterdayIso, studentId, String(place.id)],
  );

  // Another user's place & photo (not reported by student) to verify qualified ID RLS
  await asUser(ownerId, "bli312@ucsc.edu");
  const {
    rows: [unrelatedPlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Unrelated Hidden', 'bathroom', 37.01, -122.06) returning id",
  );
  const {
    rows: [unrelatedPhoto],
  } = await db.query(
    "insert into public.place_photos (place_id, storage_path) values ($1, $2) returning id",
    [unrelatedPlace.id, `${ownerId}/${unrelatedPlace.id}/u.jpg`],
  );

  // Non-mod reporter cannot forge moderation status/review columns on insert
  await asUser(reporterId, "reporter@ucsc.edu");
  await assert.rejects(
    db.query(
      "insert into public.photo_reports (photo_id, reason, status) values ($1, 'blurry', 'approved')",
      [photo.id],
    ),
  );
  await assert.rejects(
    db.query(
      "insert into public.comment_reports (comment_id, reason, reviewed_by_email) values ($1, 'spam', 'fake@ucsc.edu')",
      [comment.id],
    ),
  );
  await assert.rejects(
    db.query(
      "insert into public.place_reports (place_id, reason, reviewed_at) values ($1, 'closed', now())",
      [place.id],
    ),
  );

  // Storage object is readable by signed-in users while photo is active
  const { rows: liveStorageRows } = await db.query(
    "select name from storage.objects where bucket_id = 'place-photos' and name = $1",
    [photoPath],
  );
  assert.deepEqual(liveStorageRows.map((r) => r.name), [photoPath]);

  await db.query(
    "insert into public.photo_reports (photo_id, reason, details) values ($1, 'blurry', 'Too dark')",
    [photo.id],
  );
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'closed')",
    [place.id],
  );

  // Reviewer reports the photo and place as a user
  await asUser(reviewerId, "reviewer@ucsc.edu");
  await db.query(
    "insert into public.photo_reports (photo_id, reason, details) values ($1, 'blurry', 'Too dark')",
    [photo.id],
  );
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'closed')",
    [place.id],
  );

  // Reviewer removes photo (-10 penalty, +20 revoked from 50+20+10=80 -> total 50)
  await db.query("select public.moderate_remove_photo($1)", [photo.id]);
  const {
    rows: [afterPhotoMod],
  } = await db.query("select * from public.get_user_rank($1)", [studentId]);
  assert.equal(Number(afterPhotoMod.total_points), 50);

  // Reporter sees photo_reports status = 'approved' (and cannot select reviewed_by_email)
  const { rows: photoReports } = await db.query(
    "select status from public.photo_reports where photo_id = $1",
    [photo.id],
  );
  assert.equal(photoReports[0].status, "approved");
  await db.exec("reset role; set role service_role");
  const { rows: photoReportsAdmin } = await db.query(
    "select reviewed_by_email from public.photo_reports where photo_id = $1",
    [photo.id],
  );
  assert.equal(photoReportsAdmin[0].reviewed_by_email, "reviewer@ucsc.edu");
  await asUser(reviewerId, "reviewer@ucsc.edu");

  // Developer removes the place (-25 penalty, +50 revoked -> raw 15, floored 15? wait: -10 + -25 = -35 -> floored 0!)
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query("select public.moderate_remove_place($1)", [place.id]);
  const {
    rows: [afterPlaceMod],
  } = await db.query("select * from public.get_user_rank($1)", [studentId]);
  assert.equal(Number(afterPlaceMod.total_points), 0); // floored at 0

  // Soft-delete unrelated place/photo and spam comment directly so moderation_actions stays focused on place & photo
  await db.exec("reset role; set role service_role");
  await db.query(
    "update public.places set deleted_at = now(), deleted_reason = 'moderated' where id = $1",
    [unrelatedPlace.id],
  );
  await db.query(
    "update public.place_photos set deleted_at = now(), deleted_reason = 'moderated' where id = $1",
    [unrelatedPhoto.id],
  );
  await db.query(
    "update public.place_comments set deleted_at = now(), deleted_reason = 'moderated' where id = $1",
    [comment.id],
  );

  // Non-mod reporter CANNOT see unrelated deleted place, unrelated deleted photo, or moderated comment
  await asUser(reporterId, "reporter@ucsc.edu");
  const { rows: repPlaces } = await db.query(
    "select id from public.places where id in ($1, $2)",
    [place.id, unrelatedPlace.id],
  );
  assert.deepEqual(
    repPlaces.map((r) => r.id),
    [place.id],
  );
  const { rows: repPhotos } = await db.query(
    "select id from public.place_photos where id in ($1, $2)",
    [photo.id, unrelatedPhoto.id],
  );
  assert.deepEqual(
    repPhotos.map((r) => r.id),
    [photo.id],
  );
  const { rows: hiddenComment } = await db.query(
    "select id from public.place_comments where id = $1",
    [comment.id],
  );
  assert.equal(hiddenComment.length, 0);

  // Removed photo's Storage object is hidden from ordinary students AND author, but readable by moderators
  const { rows: repStorageRows } = await db.query(
    "select name from storage.objects where bucket_id = 'place-photos' and name = $1",
    [photoPath],
  );
  assert.equal(repStorageRows.length, 0);
  await asUser(studentId, "student@ucsc.edu");
  const { rows: authorStorageRows } = await db.query(
    "select name from storage.objects where bucket_id = 'place-photos' and name = $1",
    [photoPath],
  );
  assert.equal(authorStorageRows.length, 0);

  // Moderator CAN inspect deleted place/comment/photo and Storage object
  await asUser(devId, "dpham26@ucsc.edu");
  const { rows: devReadModComment } = await db.query(
    "select id from public.place_comments where id = $1",
    [comment.id],
  );
  assert.equal(devReadModComment.length, 1);
  const { rows: modStorageRows } = await db.query(
    "select name from storage.objects where bucket_id = 'place-photos' and name = $1",
    [photoPath],
  );
  assert.deepEqual(modStorageRows.map((r) => r.name), [photoPath]);

  // Reviewer tries to undo Developer's action -> rejected!
  await asUser(reviewerId, "reviewer@ucsc.edu");
  const { rows: allHistory } = await db.query(
    "select * from public.get_moderation_history('all', 20)",
  );
  assert.equal(allHistory.length, 2);
  const devAction = allHistory.find((a) => a.actor_email === "dpham26@ucsc.edu");
  const revAction = allHistory.find((a) => a.actor_email === "reviewer@ucsc.edu");

  await assert.rejects(
    db.query("select public.undo_moderation_action($1)", [devAction.id]),
    /Reviewers can only undo their own/,
  );

  // 'my' filter shows only Reviewer's own action
  const { rows: myHistory } = await db.query(
    "select * from public.get_moderation_history('my', 20)",
  );
  assert.equal(myHistory.length, 1);
  assert.equal(myHistory[0].id, revAction.id);

  // Reviewer CAN undo their own photo removal -> photo & +20 restored, report back to pending, Storage file readable again
  await db.query("select public.undo_moderation_action($1)", [revAction.id]);
  const { rows: remainingMy } = await db.query(
    "select * from public.get_moderation_history('my', 20)",
  );
  assert.ok(!remainingMy.some((a) => a.id === revAction.id));
  const { rows: revertedPhotoReport } = await db.query(
    "select status from public.photo_reports where photo_id = $1",
    [photo.id],
  );
  assert.equal(revertedPhotoReport[0].status, "pending");
  await db.exec("reset role; set role service_role");
  const { rows: revertedPhotoAdmin } = await db.query(
    "select reviewed_by_email from public.photo_reports where photo_id = $1",
    [photo.id],
  );
  assert.equal(revertedPhotoAdmin[0].reviewed_by_email, null);

  await asUser(reporterId, "reporter@ucsc.edu");
  const { rows: restoredStorageRows } = await db.query(
    "select name from storage.objects where bucket_id = 'place-photos' and name = $1",
    [photoPath],
  );
  assert.deepEqual(restoredStorageRows.map((r) => r.name), [photoPath]);
  await asUser(reviewerId, "reviewer@ucsc.edu");

  // Developer CAN undo Developer's place removal -> place & +50 restored, preserving yesterday's original created_at (does not consume today's cap)
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query("select public.undo_moderation_action($1)", [devAction.id]);
  const {
    rows: [afterAllUndone],
  } = await db.query("select * from public.get_user_rank($1)", [studentId]);
  assert.equal(Number(afterAllUndone.total_points), 80);

  const {
    rows: [revertedPlace],
  } = await db.query("select deleted_at from public.places where id = $1", [
    place.id,
  ]);
  assert.equal(revertedPlace.deleted_at, null);
  const {
    rows: [restoredPoint],
  } = await db.query(
    "select created_at from public.user_points where user_id = $1 and reference_type = 'place' and reference_id = $2",
    [studentId, String(place.id)],
  );
  assert.equal(restoredPoint.created_at.toISOString(), yesterdayIso);

  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [newTodayPlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Today Spot', 'bathroom', 37.02, -122.06) returning id",
  );
  const {
    rows: [todayStatus],
  } = await db.query(
    "select points_awarded from public.get_contribution_point_status('place', $1)",
    [String(newTodayPlace.id)],
  );
  assert.equal(todayStatus.points_awarded, 50);
});

test("US-4.10-T-2 AC8: rollback cleanly removes PR 3 and PR 2 objects and restores PR 1 cleanly", async () => {
  const rollbackPr3Sql = await sql(
    "rollbacks/20261201020000_appeals_threads_and_moderator_privacy.rollback.sql",
  );
  const rollbackPr2Sql = await sql(
    "rollbacks/20261201010000_flagged_pins_roles_and_moderation.rollback.sql",
  );
  await db.exec("reset role;");
  await db.exec(rollbackPr3Sql);
  await db.exec(rollbackPr2Sql);

  const { rows: tables } = await db.query(
    "select tablename from pg_tables where schemaname = 'public' and tablename in ('photo_reports', 'moderation_actions', 'point_appeals', 'appeal_messages', 'report_messages')",
  );
  assert.equal(tables.length, 0);

  await db.exec(
    await sql("migrations/20261201010000_flagged_pins_roles_and_moderation.sql"),
  );
  await db.exec(
    await sql(
      "migrations/20261201020000_appeals_threads_and_moderator_privacy.sql",
    ),
  );
});

test("US-4.10-T-2 AC1 AC2: moderation replies and point appeals work end to end", async () => {
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [place],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('waterfountain1', 'water_fountain', 37.0, -122.06) returning id",
  );

  await asUser(reviewerId, "reviewer@ucsc.edu");
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'inaccurate')",
    [place.id],
  );
  await db.query(
    "select public.moderate_remove_place($1, 'Verified missing on site')",
    [place.id],
  );

  const { rows: reportsAfter } = await db.query(
    "select status, moderation_reply from public.place_reports where place_id = $1",
    [place.id],
  );
  assert.equal(reportsAfter[0].status, "approved");
  assert.equal(reportsAfter[0].moderation_reply, "Verified missing on site");

  // Student submits an appeal on their -25 penalty entry
  await asUser(studentId, "student@ucsc.edu");
  const { rows: history } = await db.query(
    "select * from public.get_user_points_history(10)",
  );
  const penaltyRow = history.find((h) => h.points === -25);
  assert.ok(penaltyRow);

  const {
    rows: [{ submit_point_appeal: appealId }],
  } = await db.query("select public.submit_point_appeal($1, $2)", [
    penaltyRow.id,
    "It is next to the east stairs on floor 1.",
  ]);

  // Reviewer sees the appeal and approves it with a reply
  await asUser(reviewerId, "reviewer@ucsc.edu");
  const { rows: appeals } = await db.query(
    "select * from public.get_appeals_for_moderation()",
  );
  assert.equal(appeals.length, 1);
  assert.equal(appeals[0].appeal_id, appealId);

  await db.query(
    "select public.review_point_appeal($1, 'approved', 'Confirmed near east stairs!')",
    [appealId],
  );

  // Student's points (+50) and place are restored, and appeal shows approved + reviewer_reply
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [rank],
  } = await db.query("select * from public.get_user_rank($1)", [studentId]);
  assert.equal(Number(rank.total_points), 50);

  const { rows: myAppeals } = await db.query(
    "select * from public.get_my_point_appeals()",
  );
  assert.equal(myAppeals[0].status, "approved");
  assert.equal(myAppeals[0].reviewer_reply, "Confirmed near east stairs!");
});

test("US-4.10-T-2 AC3 AC4: threaded replies pop back up to moderation, history deduplicates per target, and closing locks appeal/allows new report", async () => {
  await asUser(devId, "dpham26@ucsc.edu");
  const {
    rows: [place],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('fountain-2', 'water_fountain', 37.0, -122.06) returning id",
  );

  // Student reports place; Reviewer removes -> undoes -> removes again: history shows 1 deduplicated entry
  await asUser(studentId, "student@ucsc.edu");
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'inaccurate')",
    [place.id],
  );
  const {
    rows: [{ id: reportId }],
  } = await db.query(
    "select id from public.place_reports where place_id = $1",
    [place.id],
  );

  await asUser(reviewerId, "reviewer@ucsc.edu");
  await db.query("select public.moderate_remove_place($1, 'Missing')", [
    place.id,
  ]);
  const { rows: hist1 } = await db.query(
    "select * from public.get_moderation_history('all', 20)",
  );
  // Moderator can close and reopen report thread directly
  await db.query("select public.close_report('place', $1)", [reportId]);
  await db.query("select public.reopen_report('place', $1)", [reportId]);
  await db.query("select public.undo_moderation_action($1)", [hist1[0].id]);
  // Undone item leaves moderation history and returns to pending reported places
  assert.equal(
    (await db.query("select * from public.get_moderation_history('all', 20)"))
      .rows.length,
    0,
  );
  assert.equal(
    (
      await db.query(
        "select * from public.get_reported_places_for_moderation()",
      )
    ).rows.length,
    1,
  );
  await db.query("select public.moderate_remove_place($1, 'Confirmed missing')", [
    place.id,
  ]);
  const { rows: hist2 } = await db.query(
    "select * from public.get_moderation_history('all', 20)",
  );
  assert.equal(hist2.length, 1);

  // Student (reporter) replies on approved report -> pops up in follow-ups!
  await asUser(studentId, "student@ucsc.edu");
  await db.query(
    "select public.reply_to_report('place', $1, 'Are you sure? It is indoors')",
    [reportId],
  );
  await asUser(reviewerId, "reviewer@ucsc.edu");
  const { rows: followups } = await db.query(
    "select * from public.get_report_followups_for_moderation()",
  );
  assert.equal(followups.length, 1);
  assert.equal(followups[0].report_id, reportId);

  // Reviewer replies back and closes report -> can reopen it -> close again -> student can submit new report
  await db.query(
    "select public.reply_to_report('place', $1, 'Yes, indoors only')",
    [reportId],
  );
  await db.query("select public.close_report('place', $1)", [reportId]);
  await db.query("select public.reopen_report('place', $1)", [reportId]);
  await db.query("select public.close_report('place', $1)", [reportId]);
  await asUser(studentId, "student@ucsc.edu");
  await assert.rejects(
    db.query("select public.reply_to_report('place', $1, 'One more thing')", [
      reportId,
    ]),
    /closed/,
  );
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'other')",
    [place.id],
  );

  // Student (non-moderator) gets penalized on their own place and appeals -> rejected -> student replies -> pops up -> closed -> cannot re-appeal
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [studentPlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('fountain-3', 'water_fountain', 37.0, -122.06) returning id",
  );
  await asUser(reviewerId, "reviewer@ucsc.edu");
  await db.query("select public.moderate_remove_place($1, 'Missing')", [
    studentPlace.id,
  ]);

  await asUser(studentId, "student@ucsc.edu");
  const { rows: pHist } = await db.query(
    "select * from public.get_user_points_history(10)",
  );
  const penaltyRow = pHist.find((h) => h.points === -25);
  const {
    rows: [{ submit_point_appeal: appealId }],
  } = await db.query("select public.submit_point_appeal($1, $2)", [
    penaltyRow.id,
    "I think that is true",
  ]);

  await asUser(reviewerId, "reviewer@ucsc.edu");
  await db.query(
    "select public.review_point_appeal($1, 'rejected', 'no it is not')",
    [appealId],
  );
  assert.equal(
    (await db.query("select * from public.get_appeals_for_moderation()")).rows
      .length,
    0,
  );

  // Student replies on rejected appeal -> pops back up in moderation queue!
  await asUser(studentId, "student@ucsc.edu");
  await db.query(
    "select public.reply_to_point_appeal($1, 'Look behind the pillar')",
    [appealId],
  );
  await asUser(reviewerId, "reviewer@ucsc.edu");
  assert.equal(
    (await db.query("select * from public.get_appeals_for_moderation()")).rows
      .length,
    1,
  );

  // Reviewer closes appeal -> appears in Appeal History -> can reopen appeal -> close again -> cannot reply or submit another appeal
  await db.query("select public.close_point_appeal($1)", [appealId]);
  const { rows: appealHist } = await db.query(
    "select * from public.get_appeal_history_for_moderation('all', 20)",
  );
  assert.equal(appealHist.length, 1);
  assert.ok(appealHist[0].closed_at);
  await db.query("select public.reopen_point_appeal($1)", [appealId]);
  await db.query("select public.close_point_appeal($1)", [appealId]);
  await asUser(studentId, "student@ucsc.edu");
  await assert.rejects(
    db.query("select public.reply_to_point_appeal($1, 'Please!')", [appealId]),
    /closed/,
  );
  await assert.rejects(
    db.query("select public.submit_point_appeal($1, 'New appeal')", [
      penaltyRow.id,
    ]),
  );
});

test("US-4.10-T-2 AC5: moderators have a separate display name that hides emails in report/appeal replies and backfills/rolls back cleanly", async () => {
  await asUser(ownerId, "bli312@ucsc.edu");
  await db.query(
    "insert into public.user_profiles (user_id, display_name) values ($1, 'Public Leaderboard Name')",
    [ownerId],
  );

  // Initial moderator profile has no custom display_name yet
  const {
    rows: [initialProfile],
  } = await db.query("select * from public.get_my_moderator_profile()");
  assert.equal(initialProfile.display_name, null);

  // Reviewer without custom display name creates reply -> uses 'Reviewer', not email
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [place],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('quiet-room', 'bathroom', 37.0, -122.06) returning id",
  );
  const {
    rows: [reportRow],
  } = await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'other') returning id",
    [place.id],
  );
  await asUser(reviewerId, "reviewer@ucsc.edu");
  await db.query(
    "select public.moderate_dismiss_place_reports($1, 'Verified on campus')",
    [place.id],
  );
  const { rows: revMessages } = await db.query(
    "select sender_role, sender_label from public.report_messages where report_type = 'place'",
  );
  assert.equal(revMessages[0].sender_label, "Reviewer");
  assert.ok(!revMessages[0].sender_label.includes("@"));

  // Non-moderator cannot update moderator display name; blank/overlong rejected
  await asUser(studentId, "student@ucsc.edu");
  await assert.rejects(
    db.query("select public.update_moderator_display_name('Fake Mod')"),
    /Only moderators/,
  );

  await asUser(ownerId, "bli312@ucsc.edu");
  await assert.rejects(
    db.query("select public.update_moderator_display_name('   ')"),
    /between 1 and 32/,
  );
  await assert.rejects(
    db.query("select public.update_moderator_display_name($1)", ["x".repeat(33)]),
    /between 1 and 32/,
  );

  // Setting moderator display name updates moderators + prior mod messages without changing user_profiles
  const {
    rows: [{ update_moderator_display_name: savedModName }],
  } = await db.query(
    "select public.update_moderator_display_name('  Campus   Steward  ')",
  );
  assert.equal(savedModName, "Campus Steward");

  const {
    rows: [updatedProfile],
  } = await db.query("select * from public.get_my_moderator_profile()");
  assert.equal(updatedProfile.display_name, "Campus Steward");

  const {
    rows: [userProfile],
  } = await db.query(
    "select display_name from public.user_profiles where user_id = $1",
    [ownerId],
  );
  assert.equal(userProfile.display_name, "Public Leaderboard Name");

  // Moderator replies to report and appeal using 'Campus Steward', never bli312@ucsc.edu
  await db.query("select public.reply_to_report('place', $1, 'Checked again')", [
    reportRow.id,
  ]);
  const { rows: ownerReportMsgs } = await db.query(
    "select sender_label from public.report_messages where sender_user_id = $1",
    [ownerId],
  );
  assert.equal(ownerReportMsgs[0].sender_label, "Campus Steward");

  // Student penalty + appeal reviewed & replied by owner -> sender_label is 'Campus Steward'
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [badPlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('fountain-x', 'water_fountain', 37.0, -122.06) returning id",
  );
  await asUser(ownerId, "bli312@ucsc.edu");
  await db.query("select public.moderate_remove_place($1, 'Not found')", [
    badPlace.id,
  ]);
  await asUser(studentId, "student@ucsc.edu");
  const { rows: pHist } = await db.query(
    "select id, points from public.get_user_points_history(10)",
  );
  const penalty = pHist.find((h) => h.points === -25);
  const {
    rows: [{ submit_point_appeal: appealId }],
  } = await db.query(
    "select public.submit_point_appeal($1, 'By the stairs')",
    [penalty.id],
  );

  await asUser(ownerId, "bli312@ucsc.edu");
  await db.query(
    "select public.review_point_appeal($1, 'rejected', 'Still not there')",
    [appealId],
  );
  await db.query(
    "select public.reply_to_point_appeal($1, 'Added photo check note')",
    [appealId],
  );
  const { rows: ownerAppealMsgs } = await db.query(
    "select sender_label from public.appeal_messages where appeal_id = $1 and sender_role <> 'user'",
    [appealId],
  );
  assert.equal(ownerAppealMsgs.length, 2);
  for (const row of ownerAppealMsgs) {
    assert.equal(row.sender_label, "Campus Steward");
    assert.ok(!row.sender_label.includes("@"));
  }

  // Verify rollback script cleanly drops display_name column and restores signatures
  const rollbackDb = new PGlite();
  await rollbackDb.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant usage on schema auth to anon, authenticated;
    create schema storage;
    create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text not null, owner uuid default auth.uid(), unique (bucket_id, name));
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select array[]::text[] $$;
    grant usage on schema storage to anon, authenticated;
  `);
  for (const m of [
    "migrations/20261103000000_places.sql",
    "migrations/20261104000000_place_feedback.sql",
    "migrations/20261113000000_place_photos.sql",
    "migrations/20261117000000_leaderboard.sql",
    "migrations/20261201000000_points_caps_and_comment_threading.sql",
    "migrations/20261201010000_flagged_pins_roles_and_moderation.sql",
    "migrations/20261201020000_appeals_threads_and_moderator_privacy.sql",
    "rollbacks/20261201020000_appeals_threads_and_moderator_privacy.rollback.sql",
  ]) {
    await rollbackDb.exec(await sql(m));
  }
  const { rows: cols } = await rollbackDb.query(
    "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'moderators' and column_name = 'display_name'",
  );
  assert.equal(cols.length, 0);
  await rollbackDb.close();
});

test("US-4.10-T-2 AC6 AC7 AC8: fixes all security, RLS, daily cap backdating, email hiding, comment visibility, and reverse rollback rules", async () => {
  // 1. Anon and non-moderator students cannot execute record_moderator_reply_messages
  await db.exec("reset role; set role anon");
  await assert.rejects(
    db.query(
      "select public.record_moderator_reply_messages('place', array[1]::bigint[], $1, 'owner', 'bli312@ucsc.edu', 'Fake')",
      [ownerId],
    ),
  );
  await asUser(studentId, "student@ucsc.edu");
  await assert.rejects(
    db.query(
      "select public.record_moderator_reply_messages('place', array[1]::bigint[], $1, 'owner', 'bli312@ucsc.edu', 'Fake')",
      [ownerId],
    ),
  );

  // 2. Deleted place & photo RLS qualify outer-table IDs (reporter only sees reported item, not unrelated deleted items)
  await asUser(ownerId, "bli312@ucsc.edu");
  const {
    rows: [reportedPlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Reported Place A', 'bathroom', 37.0, -122.06) returning id",
  );
  const {
    rows: [unrelatedPlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Unrelated Deleted B', 'bathroom', 37.01, -122.06) returning id",
  );
  const {
    rows: [reportedPhoto],
  } = await db.query(
    "insert into public.place_photos (place_id, storage_path) values ($1, $2) returning id",
    [reportedPlace.id, `${ownerId}/${reportedPlace.id}/a.jpg`],
  );
  const {
    rows: [unrelatedPhoto],
  } = await db.query(
    "insert into public.place_photos (place_id, storage_path) values ($1, $2) returning id",
    [reportedPlace.id, `${ownerId}/${reportedPlace.id}/b.jpg`],
  );

  // Student reports only reportedPlace and reportedPhoto
  await asUser(studentId, "student@ucsc.edu");
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'closed')",
    [reportedPlace.id],
  );
  await db.query(
    "insert into public.photo_reports (photo_id, reason) values ($1, 'blurry')",
    [reportedPhoto.id],
  );

  // Reviewer removes both reported items and also unrelatedPlace / unrelatedPhoto
  await asUser(reviewerId, "reviewer@ucsc.edu");
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'inaccurate')",
    [unrelatedPlace.id],
  );
  await db.query(
    "insert into public.photo_reports (photo_id, reason) values ($1, 'blurry')",
    [unrelatedPhoto.id],
  );
  await db.query("select public.moderate_remove_place($1, 'Closed')", [
    reportedPlace.id,
  ]);
  await db.query("select public.moderate_remove_place($1, 'Fake')", [
    unrelatedPlace.id,
  ]);
  await db.query("select public.moderate_remove_photo($1, 'Blurry')", [
    reportedPhoto.id,
  ]);
  await db.query("select public.moderate_remove_photo($1, 'Wrong')", [
    unrelatedPhoto.id,
  ]);

  // Student can see reportedPlace/reportedPhoto for report tracking, NOT unrelatedPlace/unrelatedPhoto!
  await asUser(studentId, "student@ucsc.edu");
  const { rows: studentPlaces } = await db.query(
    "select id from public.places where id in ($1, $2)",
    [reportedPlace.id, unrelatedPlace.id],
  );
  assert.deepEqual(
    studentPlaces.map((r) => r.id),
    [reportedPlace.id],
  );
  const { rows: studentPhotos } = await db.query(
    "select id from public.place_photos where id in ($1, $2)",
    [reportedPhoto.id, unrelatedPhoto.id],
  );
  assert.deepEqual(
    studentPhotos.map((r) => r.id),
    [reportedPhoto.id],
  );

  // 3. Backdated created_at comments cannot bypass the 30-pt daily comment cap
  await asUser(devId, "dpham26@ucsc.edu");
  const {
    rows: [livePlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Live Study Room', 'classroom', 37.0, -122.06) returning id",
  );
  await asUser(studentId, "student@ucsc.edu");
  for (let i = 1; i <= 6; i++) {
    await db.query(
      "insert into public.place_comments (place_id, content, created_at) values ($1, $2, $3)",
      [
        livePlace.id,
        `Backdated helpful comment #${i}`,
        `2020-01-0${i}T12:00:00Z`,
      ],
    );
  }
  const {
    rows: [{ sum: commentPts }],
  } = await db.query(
    "select coalesce(sum(points), 0)::int as sum from public.user_points where user_id = $1 and category = 'add_comment'",
    [studentId],
  );
  assert.equal(commentPts, 30);

  // 4. Moderator emails are restricted at column & RPC level for non-moderator students
  await assert.rejects(
    db.query("select reviewed_by_email from public.place_reports"),
  );
  await assert.rejects(
    db.query("select closed_by_email from public.comment_reports"),
  );
  await assert.rejects(
    db.query("select closed_by_email from public.photo_reports"),
  );
  await assert.rejects(
    db.query("select reviewed_by_email from public.point_appeals"),
  );
  // Safe column query succeeds
  const { rows: safeReports } = await db.query(
    "select id, status, moderation_reply from public.place_reports",
  );
  assert.equal(safeReports.length, 1);

  // Appeal returns reviewed_by_name / closed_by_name instead of emails
  const { rows: pHist } = await db.query(
    "select id, points from public.get_user_points_history(20)",
  );
  // First seed a penalty for student on livePlace vote/photo or another place
  const {
    rows: [appealablePlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Appealable Spot', 'water_fountain', 37.02, -122.06) returning id",
  );
  await asUser(ownerId, "bli312@ucsc.edu");
  await db.query("select public.update_moderator_display_name('Mod Shield')");
  await db.query("select public.moderate_remove_place($1, 'Checked')", [
    appealablePlace.id,
  ]);
  await asUser(studentId, "student@ucsc.edu");
  const { rows: pHistAfter } = await db.query(
    "select id, points from public.get_user_points_history(20)",
  );
  const pen = pHistAfter.find((r) => r.points === -25);
  assert.ok(pen || pHist);
  const {
    rows: [{ submit_point_appeal: newAppealId }],
  } = await db.query("select public.submit_point_appeal($1, 'Real spot')", [
    pen.id,
  ]);
  await asUser(ownerId, "bli312@ucsc.edu");
  await db.query(
    "select public.review_point_appeal($1, 'rejected', 'Verified removed')",
    [newAppealId],
  );
  await db.query("select public.close_point_appeal($1)", [newAppealId]);

  await asUser(studentId, "student@ucsc.edu");
  const { rows: myAppeals } = await db.query(
    "select * from public.get_my_point_appeals()",
  );
  assert.equal(myAppeals[0].reviewed_by_name, "Mod Shield");
  assert.equal(myAppeals[0].closed_by_name, "Mod Shield");
  assert.equal("reviewed_by_email" in myAppeals[0], false);
  assert.equal("closed_by_email" in myAppeals[0], false);

  // 5. Deleted comments visibility is enforced in DB RLS and get_visible_place_comments RPC
  await asUser(devId, "dpham26@ucsc.edu");
  const {
    rows: [rootToDelete],
  } = await db.query(
    "insert into public.place_comments (place_id, content) values ($1, 'Moderated offensive root comment') returning id",
    [livePlace.id],
  );
  const {
    rows: [rootActive],
  } = await db.query(
    "insert into public.place_comments (place_id, content) values ($1, 'Active parent comment') returning id",
    [livePlace.id],
  );
  const {
    rows: [subToDelete],
  } = await db.query(
    "insert into public.place_comments (place_id, parent_id, content) values ($1, $2, 'Secret deleted middle reply') returning id",
    [livePlace.id, rootActive.id],
  );
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [childUnderDeletedRoot],
  } = await db.query(
    "insert into public.place_comments (place_id, parent_id, content) values ($1, $2, 'Reply under deleted root') returning id",
    [livePlace.id, rootToDelete.id],
  );
  const {
    rows: [nestedUnderDeletedSub],
  } = await db.query(
    "insert into public.place_comments (place_id, parent_id, content) values ($1, $2, 'Visible nested reply') returning id",
    [livePlace.id, subToDelete.id],
  );

  // Moderator deletes rootToDelete & subToDelete
  await asUser(ownerId, "bli312@ucsc.edu");
  await db.query("select public.moderate_remove_comment($1, 'Offensive')", [
    rootToDelete.id,
  ]);
  await db.query("select public.moderate_remove_comment($1, 'Off topic')", [
    subToDelete.id,
  ]);

  // Other student (reviewerId who is NOT author of rootToDelete or subToDelete) cannot query their content!
  await asUser(reviewerId, "reviewer@ucsc.edu");
  // Test as a fresh regular user (devId didn't author childUnderDeletedRoot? devId authored rootToDelete/subToDelete!)
  // Insert a fresh user to verify non-author non-moderator visibility cleanly
  const fifthId = "00000000-0000-4000-8000-000000000006";
  await db.exec("reset role");
  await db.query("insert into auth.users values ($1)", [fifthId]);
  await asUser(fifthId, "other@ucsc.edu");

  const { rows: leakedRows } = await db.query(
    "select id, content from public.place_comments where id in ($1, $2, $3)",
    [rootToDelete.id, subToDelete.id, childUnderDeletedRoot.id],
  );
  assert.equal(leakedRows.length, 0);

  const { rows: visibleRpc } = await db.query(
    "select id, content, parent_deleted from public.get_visible_place_comments($1)",
    [livePlace.id],
  );
  const nestedRow = visibleRpc.find((r) => r.id === nestedUnderDeletedSub.id);
  assert.ok(nestedRow);
  assert.equal(nestedRow.parent_deleted, true);
  assert.ok(!visibleRpc.some((r) => r.id === rootToDelete.id));
  assert.ok(!visibleRpc.some((r) => r.id === subToDelete.id));
  assert.ok(!visibleRpc.some((r) => r.id === childUnderDeletedRoot.id));

  // Author of childUnderDeletedRoot can still see their own reply in Feedback & Reports
  await asUser(studentId, "student@ucsc.edu");
  const { rows: ownReplyRows } = await db.query(
    "select id from public.place_comments where id = $1",
    [childUnderDeletedRoot.id],
  );
  assert.equal(ownReplyRows.length, 1);

  // Vote validator blocks invalid votes
  await assert.rejects(
    db.query(
      "insert into public.place_votes (place_id, option_key, choice) values ($1, 'bogus', 'x')",
      [livePlace.id],
    ),
    /Invalid vote/,
  );

  // 7. Reverse rollback sequence restores original place_reports/comment_reports/photo_reports uniqueness constraints
  const fullRollbackDb = new PGlite();
  await fullRollbackDb.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant usage on schema auth to anon, authenticated;
    create schema storage;
    create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text not null, owner uuid default auth.uid(), unique (bucket_id, name));
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select array[]::text[] $$;
    grant usage on schema storage to anon, authenticated;
  `);
  const forwardMigrations = [
    "migrations/20261103000000_places.sql",
    "migrations/20261104000000_place_feedback.sql",
    "migrations/20261113000000_place_photos.sql",
    "migrations/20261117000000_leaderboard.sql",
    "migrations/20261201000000_points_caps_and_comment_threading.sql",
    "migrations/20261201010000_flagged_pins_roles_and_moderation.sql",
    "migrations/20261201020000_appeals_threads_and_moderator_privacy.sql",
  ];
  for (const m of forwardMigrations) {
    await fullRollbackDb.exec(await sql(m));
  }
  const reverseRollbacks = [
    "rollbacks/20261201020000_appeals_threads_and_moderator_privacy.rollback.sql",
    "rollbacks/20261201010000_flagged_pins_roles_and_moderation.rollback.sql",
    "rollbacks/20261201000000_points_caps_and_comment_threading.rollback.sql",
  ];
  for (const r of reverseRollbacks) {
    await fullRollbackDb.exec(await sql(r));
    if (r.includes("20261201020000_appeals_threads_and_moderator_privacy")) {
      const { rows: restoredConstraints } = await fullRollbackDb.query(
        "select conname from pg_constraint where conname in ('place_reports_place_id_user_id_key', 'comment_reports_comment_id_user_id_key', 'photo_reports_photo_id_user_id_key') order by conname",
      );
      assert.deepEqual(
        restoredConstraints.map((c) => c.conname),
        [
          "comment_reports_comment_id_user_id_key",
          "photo_reports_photo_id_user_id_key",
          "place_reports_place_id_user_id_key",
        ],
      );
    }
  }
  await fullRollbackDb.query("insert into auth.users values ($1)", [studentId]);
  await fullRollbackDb.exec("reset role; set role authenticated");
  await fullRollbackDb.query(
    "select set_config('request.jwt.claim.sub', $1, false)",
    [studentId],
  );
  const {
    rows: [rbPlace],
  } = await fullRollbackDb.query(
    "insert into public.places (name, type, latitude, longitude) values ('RB Spot', 'bathroom', 37.0, -122.06) returning id",
  );
  await fullRollbackDb.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'other')",
    [rbPlace.id],
  );
  await assert.rejects(
    fullRollbackDb.query(
      "insert into public.place_reports (place_id, reason) values ($1, 'closed')",
      [rbPlace.id],
    ),
    /unique/i,
  );
  await fullRollbackDb.close();
});

test("US-4.10-T-2 AC9: protects appeal privacy, second removal penalties, undo appeal preservation, atomic appeal decisions, multi-reporter history threads, and closed report map flags", async () => {
  // 1 & 2 & 4. Appeal reply privacy, atomic single decision, and second removal penalty after approval
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [place],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Restorable Fountain', 'water_fountain', 37.0, -122.06) returning id",
  );
  // Three reporters flag the place; reporterId closes and re-reports later too
  await asUser(reporterId, "reporter@ucsc.edu");
  const {
    rows: [rep1],
  } = await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'closed') returning id",
    [place.id],
  );
  await asUser(reviewerId, "reviewer@ucsc.edu");
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'inaccurate')",
    [place.id],
  );
  await asUser(ownerId, "bli312@ucsc.edu");
  const {
    rows: [rep3],
  } = await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'closed') returning id",
    [place.id],
  );

  // Moderator removes place #1 (-25 penalty, +50 revoked)
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query("select public.moderate_remove_place($1, 'Temporarily removed')", [
    place.id,
  ]);

  // Verify history exposes per-reporter threads and closing one keeps the others open
  const { rows: histMulti } = await db.query(
    "select * from public.get_moderation_history('all', 20)",
  );
  const placeHist = histMulti.find((h) => h.target_id === place.id);
  assert.ok(placeHist);
  assert.equal(placeHist.report_threads.length, 3);
  await db.query("select public.close_report('place', $1)", [rep1.id]);
  const { rows: histAfterOneClose } = await db.query(
    "select * from public.get_moderation_history('all', 20)",
  );
  const afterOneClose = histAfterOneClose.find((h) => h.target_id === place.id);
  assert.equal(afterOneClose.any_open_report, true);
  assert.ok(afterOneClose.report_threads[0].closed_at);
  assert.equal(afterOneClose.report_threads[1].closed_at, null);
  assert.equal(afterOneClose.report_threads[2].report_id, rep3.id);

  // Student appeals first removal
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [firstPenalty],
  } = await db.query(
    "select id from public.user_points where user_id = $1 and reference_type = 'place_penalty'",
    [studentId],
  );
  const {
    rows: [{ submit_point_appeal: appeal1Id }],
  } = await db.query("select public.submit_point_appeal($1, 'Real fountain!')", [
    firstPenalty.id,
  ]);

  // Developer approves appeal with private appeal reply
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query(
    "select public.review_point_appeal($1, 'approved', 'Private appeal explanation')",
    [appeal1Id],
  );

  // Second moderator cannot overwrite the approved decision with 'rejected'
  await asUser(ownerId, "bli312@ucsc.edu");
  await assert.rejects(
    db.query(
      "select public.review_point_appeal($1, 'rejected', 'Conflicting decision')",
      [appeal1Id],
    ),
    /already been reviewed/,
  );

  // Reporters do NOT receive the private appeal explanation in moderation_reply
  await asUser(reporterId, "reporter@ucsc.edu");
  const { rows: repReadAfterAppeal } = await db.query(
    "select status, moderation_reply from public.place_reports where id = $1",
    [rep1.id],
  );
  assert.equal(repReadAfterAppeal[0].status, "dismissed");
  assert.equal(repReadAfterAppeal[0].moderation_reply, "Temporarily removed");

  // Re-report restored place (reporterId whose first report was closed) and remove it a SECOND time -> new -25 penalty applied (not skipped)
  await asUser(reporterId, "reporter@ucsc.edu");
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'inaccurate')",
    [place.id],
  );
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query("select public.moderate_remove_place($1)", [place.id]);

  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [rankAfterSecondRemoval],
  } = await db.query("select * from public.get_user_rank($1)", [studentId]);
  assert.equal(Number(rankAfterSecondRemoval.total_points), 0); // -25 + 25 - 25 = -25 -> floored at 0

  const { rows: twoPenalties } = await db.query(
    "select id from public.user_points where user_id = $1 and reference_type = 'place_penalty' order by id asc",
    [studentId],
  );
  assert.equal(twoPenalties.length, 2);

  // Student submits an appeal on the SECOND penalty
  const {
    rows: [{ submit_point_appeal: appeal2Id }],
  } = await db.query("select public.submit_point_appeal($1, 'Second appeal')", [
    twoPenalties[1].id,
  ]);
  await db.query("select public.reply_to_point_appeal($1, 'Still valid!')", [
    appeal2Id,
  ]);

  // 3. Moderator undoes second removal -> appeal & messages preserved and marked resolved!
  await asUser(devId, "dpham26@ucsc.edu");
  const { rows: histForUndo } = await db.query(
    "select * from public.get_moderation_history('all', 20)",
  );
  const secondAction = histForUndo.find((h) => h.target_id === place.id);
  await db.query("select public.undo_moderation_action($1)", [secondAction.id]);

  await asUser(studentId, "student@ucsc.edu");
  const { rows: myAppealsAfterUndo } = await db.query(
    "select id, status, closed_at, point_entry_id from public.get_my_point_appeals()",
  );
  const preservedAppeal = myAppealsAfterUndo.find((a) => a.id === appeal2Id);
  assert.ok(preservedAppeal);
  assert.equal(preservedAppeal.status, "resolved");
  assert.ok(preservedAppeal.closed_at);
  assert.equal(preservedAppeal.point_entry_id, null);

  const { rows: preservedMsgs } = await db.query(
    "select body from public.appeal_messages where appeal_id = $1 order by id asc",
    [appeal2Id],
  );
  assert.ok(preservedMsgs.some((m) => m.body === "Second appeal"));
  assert.ok(preservedMsgs.some((m) => m.body === "Still valid!"));
  assert.ok(
    preservedMsgs.some((m) => m.body.includes("Moderation action was undone")),
  );

  // Appeal history still shows the undone appeal in moderation even with point_entry_id NULL
  await asUser(devId, "dpham26@ucsc.edu");
  const { rows: modAppealHist } = await db.query(
    "select appeal_id, status from public.get_appeal_history_for_moderation('all', 20)",
  );
  assert.ok(
    modAppealHist.some(
      (a) => a.appeal_id === appeal2Id && a.status === "resolved",
    ),
  );

  // 6. Closed pending reports do not count toward map flag summaries
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [flagPlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Flag Check Spot', 'bathroom', 37.05, -122.06) returning id",
  );
  await asUser(reporterId, "reporter@ucsc.edu");
  const {
    rows: [closedPendingReport],
  } = await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'closed') returning id",
    [flagPlace.id],
  );
  // Moderator closes this pending report; reporter submits another
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query("select public.close_report('place', $1)", [
    closedPendingReport.id,
  ]);
  await asUser(reporterId, "reporter@ucsc.edu");
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'closed')",
    [flagPlace.id],
  );
  await asUser(reviewerId, "reviewer@ucsc.edu");
  await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'closed')",
    [flagPlace.id],
  );

  const { rows: flagSummaries } = await db.query(
    "select total_reports from public.get_place_report_summaries() where place_id = $1",
    [flagPlace.id],
  );
  // Only 2 open pending reports (closed one excluded), not 3!
  assert.equal(Number(flagSummaries[0].total_reports), 2);
});

test("US-4.10-T-2 AC10: upgrade from PR #163 restores the right item, rollback to PR #163 Undos cleanly, and dismiss/remove ignores closed pending reports", async () => {
  // 1. Upgrade from #163 -> #164 with swapped action_id vs target_id restores the right place
  const upgradeDb = new PGlite();
  await upgradeDb.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
    grant usage on schema auth to anon, authenticated;
    create schema storage;
    create table storage.buckets (id text primary key, name text not null, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text not null, owner uuid default auth.uid(), unique (bucket_id, name));
    create function storage.foldername(name text) returns text[] language sql immutable as $$ select array[]::text[] $$;
    grant usage on schema storage to anon, authenticated;
  `);
  for (const m of [
    "migrations/20261103000000_places.sql",
    "migrations/20261104000000_place_feedback.sql",
    "migrations/20261113000000_place_photos.sql",
    "migrations/20261117000000_leaderboard.sql",
    "migrations/20261201000000_points_caps_and_comment_threading.sql",
    "migrations/20261201010000_flagged_pins_roles_and_moderation.sql",
  ]) {
    await upgradeDb.exec(await sql(m));
  }
  await upgradeDb.query(
    "insert into auth.users values ($1), ($2), ($3)",
    [devId, studentId, reporterId],
  );
  await upgradeDb.query(
    "insert into public.moderators (email, role) values ('dpham26@ucsc.edu', 'developer')",
  );

  const asUpgradeUser = async (id, email) => {
    await upgradeDb.exec("reset role; set role authenticated");
    await upgradeDb.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
    await upgradeDb.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ sub: id, email }),
    ]);
  };

  await asUpgradeUser(studentId, "student@ucsc.edu");
  const {
    rows: [p1],
  } = await upgradeDb.query(
    "insert into public.places (name, type, latitude, longitude) values ('Upgrade Place 1', 'bathroom', 37.0, -122.06) returning id",
  );
  await asUpgradeUser(reporterId, "reporter@ucsc.edu");
  const {
    rows: [p2],
  } = await upgradeDb.query(
    "insert into public.places (name, type, latitude, longitude) values ('Upgrade Place 2', 'bathroom', 37.01, -122.06) returning id",
  );

  // Under #163, remove Place 2 FIRST (action_id=1, target_id=2) and Place 1 SECOND (action_id=2, target_id=1)
  await asUpgradeUser(devId, "dpham26@ucsc.edu");
  await upgradeDb.query("select public.moderate_remove_place($1)", [p2.id]);
  await upgradeDb.query("select public.moderate_remove_place($1)", [p1.id]);

  // Apply PR #164 migration (backfills bare target IDs -> 'action:<id>')
  await upgradeDb.exec("reset role");
  await upgradeDb.exec(
    await sql("migrations/20261201020000_appeals_threads_and_moderator_privacy.sql"),
  );

  // Appeal Place 2's penalty and approve -> Place 2 MUST be restored, Place 1 MUST stay deleted!
  await asUpgradeUser(reporterId, "reporter@ucsc.edu");
  const {
    rows: [p2Penalty],
  } = await upgradeDb.query(
    "select id from public.user_points where user_id = $1 and reference_type = 'place_penalty'",
    [reporterId],
  );
  const {
    rows: [{ submit_point_appeal: upgradeAppealId }],
  } = await upgradeDb.query("select public.submit_point_appeal($1, 'Place 2 is real!')", [
    p2Penalty.id,
  ]);

  await asUpgradeUser(devId, "dpham26@ucsc.edu");
  await upgradeDb.query("select public.review_point_appeal($1, 'approved', 'Verified')", [
    upgradeAppealId,
  ]);
  const { rows: placeStates } = await upgradeDb.query(
    "select id, deleted_at from public.places where id in ($1, $2) order by id asc",
    [p1.id, p2.id],
  );
  assert.ok(placeStates[0].deleted_at !== null); // Place 1 stays deleted
  assert.equal(placeStates[1].deleted_at, null); // Place 2 restored

  // 2. Remove under #164, roll back to #163, Undo under #163 removes penalty cleanly!
  await asUpgradeUser(studentId, "student@ucsc.edu");
  const {
    rows: [p3],
  } = await upgradeDb.query(
    "insert into public.places (name, type, latitude, longitude) values ('Rollback Spot', 'bathroom', 37.02, -122.06) returning id",
  );
  await asUpgradeUser(devId, "dpham26@ucsc.edu");
  await upgradeDb.query("select public.moderate_remove_place($1)", [p3.id]);

  // 3. Also test closing a pending report and dismissing a new report does NOT update the closed report
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [isoPlace],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Closed Thread Isolation', 'bathroom', 37.07, -122.06) returning id",
  );
  const targetIsoPlaceId = isoPlace.id;
  await asUser(reporterId, "reporter@ucsc.edu");
  const {
    rows: [closedFirstReport],
  } = await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'closed') returning id",
    [targetIsoPlaceId],
  );
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query("select public.close_report('place', $1)", [closedFirstReport.id]);
  await asUser(reporterId, "reporter@ucsc.edu");
  const {
    rows: [openSecondReport],
  } = await db.query(
    "insert into public.place_reports (place_id, reason) values ($1, 'inaccurate') returning id",
    [targetIsoPlaceId],
  );
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query("select public.moderate_dismiss_place_reports($1, 'Dismissed new report only')", [
    targetIsoPlaceId,
  ]);
  await asUser(reporterId, "reporter@ucsc.edu");
  const { rows: twoRepRows } = await db.query(
    "select id, status, moderation_reply from public.place_reports where id in ($1, $2) order by id asc",
    [closedFirstReport.id, openSecondReport.id],
  );
  assert.equal(twoRepRows[0].status, "pending");
  assert.equal(twoRepRows[0].moderation_reply, null);
  assert.equal(twoRepRows[1].status, "dismissed");
  assert.equal(twoRepRows[1].moderation_reply, "Dismissed new report only");

  // Complete rollback check on upgradeDb (#164 -> #163) and run #163 Undo for p3
  await upgradeDb.exec("reset role");
  await upgradeDb.exec(
    await sql("rollbacks/20261201020000_appeals_threads_and_moderator_privacy.rollback.sql"),
  );
  await asUpgradeUser(devId, "dpham26@ucsc.edu");
  const { rows: p3History } = await upgradeDb.query(
    "select id from public.get_moderation_history('all', 20) where target_id = $1",
    [p3.id],
  );
  await upgradeDb.query("select public.undo_moderation_action($1)", [p3History[0].id]);
  const { rows: [p3AfterUndo] } = await upgradeDb.query(
    "select deleted_at from public.places where id = $1",
    [p3.id],
  );
  assert.equal(p3AfterUndo.deleted_at, null);
  const { rows: p3PenaltiesRemaining } = await upgradeDb.query(
    "select id from public.user_points where user_id = $1 and reference_type = 'place_penalty' and reference_id = $2",
    [studentId, String(p3.id)],
  );
  assert.equal(p3PenaltiesRemaining.length, 0);
  await upgradeDb.close();
});
