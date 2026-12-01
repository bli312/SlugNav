import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, beforeEach, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const ownerId = "00000000-0000-4000-8000-000000000001";
const devId = "00000000-0000-4000-8000-000000000002";
const reviewerId = "00000000-0000-4000-8000-000000000003";
const studentId = "00000000-0000-4000-8000-000000000004";

const sql = (path) =>
  readFile(new URL(`../../supabase/${path}`, import.meta.url), "utf8");

const asUser = async (id, email) => {
  await db.exec("reset role; set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [id]);
  await db.query("select set_config('request.jwt.claim.email', $1, false)", [
    email,
  ]);
};

before(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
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
    await sql("migrations/20261201000000_improve_points_and_moderation.sql"),
  );
  await db.exec(
    await sql(
      "migrations/20261201010000_moderation_roles_undo_photo_reports.sql",
    ),
  );
  await db.exec(
    await sql("migrations/20261201020000_appeals_and_moderation_replies.sql"),
  );
  await db.exec(
    await sql("migrations/20261201030000_threaded_replies_and_close.sql"),
  );
  await db.exec(
    await sql(
      "migrations/20261201040000_appeal_history_reopen_and_close_rules.sql",
    ),
  );
  await db.exec(
    await sql(
      "migrations/20261201050000_allow_direct_close_and_reopen_report.sql",
    ),
  );
  await db.exec(await sql("migrations/20261201060000_moderator_display_name.sql"));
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
      ('${ownerId}'), ('${devId}'), ('${reviewerId}'), ('${studentId}');
    insert into public.moderators (email, role) values
      ('bli312@ucsc.edu', 'owner'),
      ('dpham26@ucsc.edu', 'developer'),
      ('reviewer@ucsc.edu', 'reviewer');
  `);
});

after(() => db.close());

test("owner, developer, and reviewer permissions enforce role hierarchy", async () => {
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

test("photo reports, moderation removal, report status retention, accountability, and role-based undo", async () => {
  // Student creates a place (+50) and uploads a photo (+20)
  await asUser(studentId, "student@ucsc.edu");
  const {
    rows: [place],
  } = await db.query(
    "insert into public.places (name, type, latitude, longitude) values ('Bathroom 1', 'bathroom', 37.0, -122.06) returning id",
  );
  const {
    rows: [photo],
  } = await db.query(
    "insert into public.place_photos (place_id, storage_path) values ($1, $2) returning id",
    [place.id, `${studentId}/${place.id}/bad.jpg`],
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

  // Reviewer removes photo (-10 penalty, +20 revoked -> total 40)
  await db.query("select public.moderate_remove_photo($1)", [photo.id]);
  const {
    rows: [afterPhotoMod],
  } = await db.query("select * from public.get_user_rank($1)", [studentId]);
  assert.equal(Number(afterPhotoMod.total_points), 40);

  // Reporter sees photo_reports status = 'approved'
  const { rows: photoReports } = await db.query(
    "select status, reviewed_by_email from public.photo_reports where photo_id = $1",
    [photo.id],
  );
  assert.equal(photoReports[0].status, "approved");
  assert.equal(photoReports[0].reviewed_by_email, "reviewer@ucsc.edu");

  // Developer removes the place (-25 penalty, +50 revoked -> raw 15, floored 15? wait: -10 + -25 = -35 -> floored 0!)
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query("select public.moderate_remove_place($1)", [place.id]);
  const {
    rows: [afterPlaceMod],
  } = await db.query("select * from public.get_user_rank($1)", [studentId]);
  assert.equal(Number(afterPlaceMod.total_points), 0);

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

  // Reviewer CAN undo their own photo removal -> photo & +20 restored, report back to pending
  await db.query("select public.undo_moderation_action($1)", [revAction.id]);
  const { rows: revertedPhotoReport } = await db.query(
    "select status, reviewed_by_email from public.photo_reports where photo_id = $1",
    [photo.id],
  );
  assert.equal(revertedPhotoReport[0].status, "pending");
  assert.equal(revertedPhotoReport[0].reviewed_by_email, null);

  // Developer CAN undo Developer's place removal (or any action) -> place & +50 restored!
  await asUser(devId, "dpham26@ucsc.edu");
  await db.query("select public.undo_moderation_action($1)", [devAction.id]);
  const {
    rows: [afterAllUndone],
  } = await db.query("select * from public.get_user_rank($1)", [studentId]);
  assert.equal(Number(afterAllUndone.total_points), 70);
});

test("rollback cleanly removes migrations 20261201040000, 20261201030000, 20261201020000 and 20261201010000 objects", async () => {
  const rollback5Sql = await sql(
    "rollbacks/20261201050000_allow_direct_close_and_reopen_report.rollback.sql",
  );
  const rollback4Sql = await sql(
    "rollbacks/20261201040000_appeal_history_reopen_and_close_rules.rollback.sql",
  );
  const rollback3Sql = await sql(
    "rollbacks/20261201030000_threaded_replies_and_close.rollback.sql",
  );
  const rollback2Sql = await sql(
    "rollbacks/20261201020000_appeals_and_moderation_replies.rollback.sql",
  );
  const rollbackSql = await sql(
    "rollbacks/20261201010000_moderation_roles_undo_photo_reports.rollback.sql",
  );
  await db.exec("reset role;");
  await db.exec(rollback5Sql);
  await db.exec(rollback4Sql);
  await db.exec(rollback3Sql);
  await db.exec(rollback2Sql);
  await db.exec(rollbackSql);

  const { rows: tables } = await db.query(
    "select tablename from pg_tables where schemaname = 'public' and tablename in ('photo_reports', 'moderation_actions', 'point_appeals', 'appeal_messages', 'report_messages')",
  );
  assert.equal(tables.length, 0);

  await db.exec(
    await sql(
      "migrations/20261201010000_moderation_roles_undo_photo_reports.sql",
    ),
  );
  await db.exec(
    await sql("migrations/20261201020000_appeals_and_moderation_replies.sql"),
  );
  await db.exec(
    await sql("migrations/20261201030000_threaded_replies_and_close.sql"),
  );
  await db.exec(
    await sql(
      "migrations/20261201040000_appeal_history_reopen_and_close_rules.sql",
    ),
  );
  await db.exec(
    await sql(
      "migrations/20261201050000_allow_direct_close_and_reopen_report.sql",
    ),
  );
  await db.exec(
    await sql(
      "migrations/20261201050000_allow_direct_close_and_reopen_report.sql",
    ),
  );
  await db.exec(await sql("migrations/20261201060000_moderator_display_name.sql"));
});

test("moderation replies and point appeals work end to end", async () => {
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

test("threaded replies pop back up to moderation, history deduplicates per target, and closing locks appeal/allows new report", async () => {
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

test("moderators have a separate display name that hides emails in report/appeal replies and backfills/rolls back cleanly", async () => {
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
    "migrations/20261201000000_improve_points_and_moderation.sql",
    "migrations/20261201010000_moderation_roles_undo_photo_reports.sql",
    "migrations/20261201020000_appeals_and_moderation_replies.sql",
    "migrations/20261201030000_threaded_replies_and_close.sql",
    "migrations/20261201040000_appeal_history_reopen_and_close_rules.sql",
    "migrations/20261201050000_allow_direct_close_and_reopen_report.sql",
    "migrations/20261201060000_moderator_display_name.sql",
    "rollbacks/20261201060000_moderator_display_name.rollback.sql",
  ]) {
    await rollbackDb.exec(await sql(m));
  }
  const { rows: cols } = await rollbackDb.query(
    "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'moderators' and column_name = 'display_name'",
  );
  assert.equal(cols.length, 0);
  await rollbackDb.close();
});
